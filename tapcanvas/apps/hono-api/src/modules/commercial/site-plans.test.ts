import { beforeEach, describe, expect, it, vi } from "vitest";

const dbState = vi.hoisted(() => ({
	products: [] as Array<Record<string, unknown>>,
	baseCosts: [] as Array<Record<string, unknown>>,
	specCosts: [] as Array<Record<string, unknown>>,
	alipayEnabled: true,
	wxpayEnabled: false,
	channelEnabled: true,
}));

vi.mock("../../db/db", () => ({
	execute: vi.fn(async () => undefined),
	queryOne: vi.fn(async (_db: unknown, sql: string, bindings: unknown[] = []) => {
		if (sql.includes("FROM system_settings")) {
			const scope = String(bindings[0] ?? "");
			if (scope === "payment-global-stop" || scope === "payment-zpay-stop") {
				return { scope, revision: 0, active_version: null, suspended: false, reason: null };
			}
			if (scope === "payment-zpay") {
				return { scope, revision: 1, active_version: 1, suspended: false, reason: null };
			}
			return { scope, revision: 0, active_version: null, suspended: false, reason: null };
		}
		if (sql.includes("FROM setting_versions")) {
			return {
				scope: "payment-zpay",
				version: 1,
				base_revision: 0,
				values_json: { enabled: dbState.channelEnabled, pid: "1001", alipayEnabled: dbState.alipayEnabled, wxpayEnabled: dbState.wxpayEnabled },
				secret_refs: { key: "secret-1" },
				status: "PUBLISHED",
			};
		}
		if (sql.includes("FROM users")) return { n: 1 };
		return null;
	}),
	queryAll: vi.fn(async (_db: unknown, sql: string) => {
		if (sql.includes("FROM billing_products")) return dbState.products;
		if (sql.includes("FROM model_credit_costs")) return dbState.baseCosts.filter(row => Number(row.enabled) === 1 && Number(row.cost) > 0);
		if (sql.includes("FROM model_credit_cost_specs")) return dbState.specCosts.filter(row => Number(row.enabled) === 1 && Number(row.cost) > 0);
		return [];
	}),
}));

import { buildCreditExamples } from "./catalog.service";
import { siteRouter } from "./settings.routes";

const env = { DB: {} } as never;

function productRow(overrides: Record<string, unknown> = {}) {
	return {
		id: "p1",
		sku: "pack_basic",
		version: 1,
		kind: "PACK",
		name: "基础积分包",
		price_fen: 1000,
		base_credits: 1000,
		bonus_credits: 0,
		benefits: { validDays: 365 },
		terms: "积分自到账起 365 天内有效；已消耗积分不支持退款。",
		sort_weight: 10,
		state: "LIVE",
		...overrides,
	};
}

describe("GET /site/plans", () => {
	beforeEach(() => {
		dbState.products = [productRow()];
		dbState.baseCosts = [
			{ model_key: "muse-spark", cost: 12, enabled: 1 },
			{ model_key: "muse-spark-lite", cost: 8, enabled: 1 },
			{ model_key: "muse-spark-disabled", cost: 1, enabled: 0 },
			{ model_key: "muse-spark-zero", cost: 0, enabled: 1 },
			{ model_key: "muse-image-2.0", cost: 30, enabled: 1 },
			{ model_key: "muse-video", cost: 100, enabled: 1 },
		];
		dbState.specCosts = [
			{ model_key: "muse-video", spec_key: "video:720p:15s", cost: 150, enabled: 1 },
			{ model_key: "muse-video", spec_key: "video:720p:15s", cost: 120, enabled: 1 },
			{ model_key: "muse-video", spec_key: "video:720p:10s", cost: 80, enabled: 1 },
			{ model_key: "muse-video", spec_key: "video:720p:15s", cost: 1, enabled: 0 },
		];
		dbState.alipayEnabled = true;
		dbState.wxpayEnabled = false;
		dbState.channelEnabled = true;
	});

	it("serves live products, payment channels and credit examples without authentication", async () => {
		const response = await siteRouter.request("/plans", { method: "GET" }, env);
		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		const body = await response.json() as Record<string, unknown>;

		expect(body).toMatchObject({
			methods: ["alipay"],
			channels: { alipay: true, wxpay: false },
			enabled: true,
			disabledReason: null,
			products: [
				{
					id: "p1",
					sku: "pack_basic",
					version: 1,
					name: "基础积分包",
					kind: "PACK",
					priceFen: 1000,
					baseCredits: 1000,
					bonusCredits: 0,
					validDays: 365,
					state: "LIVE",
				},
			],
			examples: [
				{ key: "chat", label: "1 次文本对话", credits: 8 },
				{ key: "image", label: "1 张图", credits: 30 },
				{ key: "video_15s", label: "15s 视频", credits: 120 },
			],
		});
		const serialized = JSON.stringify(body);
		expect(serialized).not.toContain("secret");
		expect(serialized).not.toContain("pid");
		expect(serialized).not.toContain("model_key");
		expect(serialized).not.toContain("muse-spark");
	});

	it("reports channel switches and the blocking reason when payment is closed", async () => {
		dbState.channelEnabled = false;
		dbState.alipayEnabled = true;
		dbState.wxpayEnabled = true;

		const response = await siteRouter.request("/plans", { method: "GET" }, env);
		const body = await response.json() as Record<string, unknown>;

		expect(body).toMatchObject({
			methods: ["alipay", "wxpay"],
			channels: { alipay: true, wxpay: true },
			enabled: false,
			disabledReason: "CHANNEL_DISABLED",
		});
	});

	it("falls back to the video base price when no positive 15s spec price is enabled", async () => {
		dbState.specCosts = [
			{ model_key: "muse-video", spec_key: "video:720p:15s", cost: 1, enabled: 0 },
			{ model_key: "muse-video", spec_key: "video:1080p:15s", cost: 0, enabled: 1 },
			{ model_key: "muse-video", spec_key: "video:720p:10s", cost: 80, enabled: 1 },
		];

		const examples = await buildCreditExamples({} as never);
		expect(examples).toEqual([
			{ key: "chat", label: "1 次文本对话", credits: 8 },
			{ key: "image", label: "1 张图", credits: 30 },
			{ key: "video_15s", label: "15s 视频", credits: 100 },
		]);
	});
});
