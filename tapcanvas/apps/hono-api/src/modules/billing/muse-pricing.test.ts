import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerEnv } from "../../types";

const { listModelCreditCosts, fetchMusePoolModels } = vi.hoisted(() => ({
	listModelCreditCosts: vi.fn(),
	fetchMusePoolModels: vi.fn(),
}));

vi.mock("./billing.repo", () => ({ listModelCreditCosts }));
vi.mock("../muse-pool/muse-pool.service", () => ({ fetchMusePoolModels }));

import { DEFAULT_POOL_MODEL_CREDITS, getMusePricingSnapshot, resolveCreditsPerCny } from "./muse-pricing";

const env = {
	DB: {},
	JWT_SECRET: "test-secret",
	MUSE2API_BASE_URL: "http://muse-pool.test",
	MUSE2API_API_KEY: "test-key",
} as unknown as WorkerEnv;

const POOL_MODELS = [
	{ id: "muse-spark" },
	{ id: "muse-image" },
	{ id: "muse-video" },
];

const costRow = (modelKey: string, cost: number, enabled = 1, specKey = "") => ({
	model_key: modelKey,
	spec_key: specKey,
	cost,
	enabled,
	created_at: "2026-01-01T00:00:00.000Z",
	updated_at: "2026-01-01T00:00:00.000Z",
});

describe("muse pricing snapshot", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		fetchMusePoolModels.mockResolvedValue(POOL_MODELS);
	});

	it("prices pool models at the default when the credit table has no row", async () => {
		listModelCreditCosts.mockResolvedValue([]);

		const snapshot = await getMusePricingSnapshot(env);

		expect(snapshot.creditsByModelKey.get("muse-spark")).toBe(DEFAULT_POOL_MODEL_CREDITS);
		expect(snapshot.creditsByModelKey.get("muse-image")).toBe(DEFAULT_POOL_MODEL_CREDITS);
		expect(snapshot.creditsByModelKey.get("muse-video")).toBe(DEFAULT_POOL_MODEL_CREDITS);
		expect(snapshot.specCreditsByModelSpecKey.size).toBe(0);
		expect(snapshot.disabledModelKeys.size).toBe(0);
	});

	it("lets configured rows override the default and exposes spec prices", async () => {
		listModelCreditCosts.mockResolvedValue([
			costRow("muse-video", 30),
			costRow("muse-video", 90, 1, "video:720p:30s"),
			costRow("muse-video", 999, 0, "video:1080p"),
			costRow("muse-image", 12),
		]);

		const snapshot = await getMusePricingSnapshot(env);

		expect(snapshot.creditsByModelKey.get("muse-video")).toBe(30);
		expect(snapshot.creditsByModelKey.get("muse-image")).toBe(12);
		expect(snapshot.specCreditsByModelSpecKey.get("muse-video:video:720p:30s")).toBe(90);
		expect(snapshot.specCreditsByModelSpecKey.has("muse-video:video:1080p")).toBe(false);
		expect(snapshot.creditsByModelKey.get("muse-spark")).toBe(DEFAULT_POOL_MODEL_CREDITS);
	});

	it("marks a disabled model and never falls back to the default price for it", async () => {
		listModelCreditCosts.mockResolvedValue([costRow("muse-image", 12, 0)]);

		const snapshot = await getMusePricingSnapshot(env);

		expect(snapshot.disabledModelKeys.has("muse-image")).toBe(true);
		expect(snapshot.creditsByModelKey.has("muse-image")).toBe(false);
		expect(snapshot.creditsByModelKey.get("muse-video")).toBe(DEFAULT_POOL_MODEL_CREDITS);
	});

	it("does not price models the pool does not publish", async () => {
		listModelCreditCosts.mockResolvedValue([costRow("legacy-model", 5)]);

		const snapshot = await getMusePricingSnapshot(env);

		expect(snapshot.creditsByModelKey.get("legacy-model")).toBe(5);
		expect(snapshot.creditsByModelKey.has("unknown-model")).toBe(false);
	});

	it("fails explicitly when the pool model list cannot be read", async () => {
		listModelCreditCosts.mockResolvedValue([]);
		fetchMusePoolModels.mockRejectedValue(new Error("pool unreachable"));

		await expect(getMusePricingSnapshot(env)).rejects.toThrow("pool unreachable");
	});
});

describe("resolveCreditsPerCny", () => {
	it("defaults to 100 credits per CNY", () => {
		expect(resolveCreditsPerCny({} as WorkerEnv)).toBe(100);
		expect(resolveCreditsPerCny({ TAP_CREDITS_PER_CNY: "abc" } as unknown as WorkerEnv)).toBe(100);
	});

	it("honours a positive environment override", () => {
		expect(resolveCreditsPerCny({ TAP_CREDITS_PER_CNY: " 50 " } as unknown as WorkerEnv)).toBe(50);
	});
});
