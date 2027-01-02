import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppContext } from "../../types";

const hoisted = vi.hoisted(() => ({
	queryAll: vi.fn(),
	effective: vi.fn(),
	runPoolProbe: vi.fn(),
	sendAuthEmail: vi.fn(),
	requestMusePool: vi.fn(),
}));

vi.mock("../../db/db", async () => ({
	...await vi.importActual<typeof import("../../db/db")>("../../db/db"),
	queryAll: hoisted.queryAll,
}));

vi.mock("./settings.service", () => ({ effective: hoisted.effective }));
vi.mock("./pool-health.service", () => ({ runPoolProbe: hoisted.runPoolProbe }));
vi.mock("../auth/email-channel", () => ({ sendAuthEmail: hoisted.sendAuthEmail }));
vi.mock("../muse-pool/muse-pool.service", () => ({
	getMusePoolNode: () => ({ baseUrl: new URL("http://127.0.0.1:18610"), apiKey: "k", adminApiKey: "a" }),
	requestMusePool: hoisted.requestMusePool,
}));

import {
	COOKIE_EXPIRY_ALERT_THRESHOLD_MS,
	createPoolMonitorContext,
	filterAlertsByCooldown,
	findCookieExpiringAccounts,
	parseAlertChannels,
	resolvePoolAlertRecipients,
	runPoolMonitorTick,
	type PoolMonitorAlert,
} from "./pool-health.monitor";

const NOW = Date.parse("2027-01-02T00:00:00.000Z");

function museSettings(overrides: Record<string, unknown> = {}) {
	return {
		baseUrl: "", requestTimeoutSeconds: 30, browserTimeoutSeconds: 180, batchTimeoutSeconds: 900,
		modelCacheSeconds: 300, queueSeconds: 3600, probeIntervalSeconds: 60, failureThreshold: 3,
		recoveryThreshold: 2, minAvailableAccounts: 1, failureRateWindowSeconds: 600, minSamples: 20,
		failureRateThresholdPercent: 20, p95ThresholdMs: 60000, alertChannels: "log", quietWindowSeconds: 900,
		dailyProbeBudget: 10, ...overrides,
	};
}

describe("号池 Cookie 临期识别", () => {
	it("挑出剩余有效期 <12h 的启用账号，跳过已禁用/无过期信息/未临期的账号", () => {
		const accounts = [
			{ id: "a1", label: "即将到期", enabled: true, expires_at: (NOW + 6 * 3_600_000) / 1000, expires_estimated: false },
			{ id: "a2", label: "毫秒时间戳", enabled: true, expires_at: NOW + 11 * 3_600_000 },
			{ id: "a3", label: "还早", enabled: true, expires_at: (NOW + 48 * 3_600_000) / 1000 },
			{ id: "a4", label: "已禁用", enabled: false, expires_at: (NOW + 1 * 3_600_000) / 1000 },
			{ id: "a5", label: "无过期信息", enabled: true },
			{ id: "a6", label: "估算", enabled: true, expires_at: (NOW + 2 * 3_600_000) / 1000, expires_estimated: true },
		];
		const expiring = findCookieExpiringAccounts(accounts, NOW);
		expect(expiring.map((a) => a.id)).toEqual(["a6", "a1", "a2"]);
		expect(expiring[0]).toMatchObject({ remainingHours: 2, estimated: true });
		expect(expiring[1]!.remainingHours).toBe(6);
		expect(COOKIE_EXPIRY_ALERT_THRESHOLD_MS).toBe(12 * 3_600_000);
	});

	it("阈值可覆盖，且接受 vml_expires_at 兜底", () => {
		const expiring = findCookieExpiringAccounts(
			[{ id: "a1", enabled: true, vml_expires_at: (NOW + 20 * 3_600_000) / 1000 }],
			NOW,
			24 * 3_600_000,
		);
		expect(expiring).toHaveLength(1);
	});
});

describe("号池告警防抖与渠道", () => {
	const alert = (fingerprint: string): PoolMonitorAlert => ({
		kind: "incident", fingerprint, subject: "s", message: "m",
	});

	it("同一指纹在冷却窗口内不重复推送，窗口过后恢复", () => {
		const lastSentAt = new Map([["incident:1:OPEN", NOW - 60_000], ["incident:2:OPEN", NOW - 3_600_000]]);
		const pending = filterAlertsByCooldown(
			[alert("incident:1:OPEN"), alert("incident:2:OPEN"), alert("cookie_expiry:a1")],
			lastSentAt,
			NOW,
			900_000,
		);
		expect(pending.map((a) => a.fingerprint)).toEqual(["incident:2:OPEN", "cookie_expiry:a1"]);
	});

	it("alertChannels 缺省/log 只走日志，含 email 时才发信；管理员邮箱支持逗号/空格分隔并过滤非法项", () => {
		expect(parseAlertChannels("log")).toEqual({ log: true, email: false });
		expect(parseAlertChannels("")).toEqual({ log: true, email: false });
		expect(parseAlertChannels("log, Email")).toEqual({ log: true, email: true });
		expect(parseAlertChannels("email")).toEqual({ log: true, email: true });
		expect(resolvePoolAlertRecipients({ ADMIN_ALERT_EMAIL: "a@x.com, b@y.com bad" } as never)).toEqual(["a@x.com", "b@y.com"]);
		expect(resolvePoolAlertRecipients({} as never)).toEqual([]);
	});
});

describe("runPoolMonitorTick 巡检", () => {
	let errorSpy: ReturnType<typeof vi.spyOn>;
	let warnSpy: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		vi.clearAllMocks();
		process.env.ADMIN_ALERT_EMAIL = "";
		errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	afterEach(() => {
		errorSpy.mockRestore();
		warnSpy.mockRestore();
		delete process.env.ADMIN_ALERT_EMAIL;
	});

	it("探活 + 未静默的 OPEN/ISOLATED 事件 + Cookie 临期账号合并为告警，按日志推送且不发信", async () => {
		hoisted.effective.mockResolvedValue({ values: museSettings() });
		hoisted.runPoolProbe.mockResolvedValue({ status: "CONNECTED" });
		hoisted.queryAll.mockResolvedValue([
			{ id: "inc-1", fingerprint: "node:image:muse-image:HTTP_500", state: "OPEN", muted_until: null, last_seen_at: "2027-01-01T23:00:00.000Z" },
			{ id: "inc-2", fingerprint: "node:video:muse-video:TIMEOUT", state: "ISOLATED", muted_until: "2099-01-01T00:00:00.000Z", last_seen_at: "2027-01-01T23:00:00.000Z" },
		]);
		hoisted.requestMusePool.mockResolvedValue({
			accounts: [{ id: "a1", label: "甲", enabled: true, expires_at: (NOW + 3 * 3_600_000) / 1000 }],
		});

		const result = await runPoolMonitorTick({ c: createPoolMonitorContext({} as never, "req-1"), nowMs: NOW });

		expect(hoisted.runPoolProbe).toHaveBeenCalledWith(expect.anything(), { kind: "CONNECTION" });
		expect(result.probeStatus).toBe("CONNECTED");
		expect(result.alerts.map((a) => [a.kind, a.fingerprint])).toEqual([
			["incident", "incident:inc-1:OPEN"],
			["cookie_expiry", "cookie_expiry:a1"],
		]);
		expect(result.alerts[0]!.subject).toContain("HTTP_500");
		expect(result.sentEmails).toBe(0);
		expect(hoisted.sendAuthEmail).not.toHaveBeenCalled();
		const logged = errorSpy.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('"type":"pool_alert"'));
		expect(logged).toHaveLength(2);
	});

	it("号池不可达产生 pool_unreachable 告警；alertChannels=email 且配置管理员邮箱时按冷却窗口只发一次", async () => {
		hoisted.effective.mockResolvedValue({ values: museSettings({ alertChannels: "email", quietWindowSeconds: 900 }) });
		hoisted.runPoolProbe.mockResolvedValue({ status: "UNREACHABLE" });
		hoisted.queryAll.mockResolvedValue([]);
		hoisted.requestMusePool.mockRejectedValue(new Error("pool down"));
		process.env.ADMIN_ALERT_EMAIL = "ops@example.com";
		hoisted.sendAuthEmail.mockResolvedValue(undefined);
		const lastSentAt = new Map<string, number>();
		const c = createPoolMonitorContext({} as never, "req-2");

		const first = await runPoolMonitorTick({ c, nowMs: NOW, lastSentAt });
		const second = await runPoolMonitorTick({ c, nowMs: NOW + 60_000, lastSentAt });

		expect(first.alerts.map((a) => a.fingerprint)).toEqual(["pool_unreachable:UNREACHABLE"]);
		expect(first.sentEmails).toBe(1);
		expect(hoisted.sendAuthEmail).toHaveBeenCalledTimes(1);
		expect(hoisted.sendAuthEmail.mock.calls[0]![1]).toMatchObject({ to: "ops@example.com" });
		// 冷却窗口内第二次巡检：同一告警被防抖，不再发信也不再刷日志
		expect(second.alerts).toEqual([]);
		expect(hoisted.sendAuthEmail).toHaveBeenCalledTimes(1);
	});

	it("探活本身抛错不中断巡检，转为 PROBE_FAILED 告警", async () => {
		hoisted.effective.mockResolvedValue({ values: museSettings() });
		hoisted.runPoolProbe.mockRejectedValue(new Error("db down"));
		hoisted.queryAll.mockResolvedValue([]);
		hoisted.requestMusePool.mockResolvedValue({ accounts: [] });

		const result = await runPoolMonitorTick({ c: createPoolMonitorContext({} as never, "req-3"), nowMs: NOW });

		expect(result.probeStatus).toBe("PROBE_FAILED");
		expect(result.alerts.map((a) => a.kind)).toEqual(["pool_unreachable"]);
	});
});
