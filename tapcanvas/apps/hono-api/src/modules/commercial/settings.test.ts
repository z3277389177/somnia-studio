import { beforeEach, describe, expect, it, vi } from "vitest";
import { seal, unseal } from "./secrets";
import { cidList, fixedCallback, validateValues, defaults } from "./settings-schema";

const dbState = vi.hoisted(() => ({
	adminCount: 1,
	globalSuspended: false,
	channelSuspended: false,
	state: { scope: "payment-zpay", revision: 1, active_version: 1 as number | null, suspended: false, reason: null as string | null },
	version: { scope: "payment-zpay", version: 1, base_revision: 0, values_json: { enabled: true, pid: "1001" } as Record<string, unknown>, secret_refs: { key: "secret-1" } as Record<string, string>, status: "PUBLISHED" },
}));

vi.mock("../../db/db", () => ({
	execute: vi.fn(async () => undefined),
	queryAll: vi.fn(async () => []),
	queryOne: vi.fn(async (_db: unknown, sql: string, bindings: unknown[] = []) => {
		if (sql.includes("FROM system_settings")) {
			const scope = String(bindings[0] ?? "");
			if (scope === "payment-global-stop") return { scope, revision: 0, active_version: null, suspended: dbState.globalSuspended, reason: null };
			if (scope === "payment-zpay-stop") return { scope, revision: 0, active_version: null, suspended: dbState.channelSuspended, reason: null };
			return dbState.state;
		}
		if (sql.includes("FROM setting_versions")) return dbState.version;
		if (sql.includes("FROM users")) return { n: dbState.adminCount };
		return null;
	}),
}));

import { paymentStatus } from "./settings.service";

const env = { SETTINGS_ENCRYPTION_KEY: "01".repeat(32), COMMERCIAL_ENVIRONMENT: "test" };
describe("配置加密与校验", () => {
	it("密文绑定环境、字段及版本，标签篡改拒绝", () => {
		const sealed = seal(env, "TEST_ONLY_SECRET", "mail:resend.apiKey:id:1");
		expect(unseal(env, sealed, "mail:resend.apiKey:id:1")).toBe("TEST_ONLY_SECRET");
		expect(() => unseal(env, sealed, "mail:smtp.password:id:1")).toThrow();
		expect(() => unseal({ ...env, COMMERCIAL_ENVIRONMENT: "production" }, sealed, "mail:resend.apiKey:id:1")).toThrow();
		expect(() => unseal(env, { ...sealed, tag: Buffer.alloc(16).toString("base64") }, "mail:resend.apiKey:id:1")).toThrow();
	});
	it("主密钥缺失拒绝加密，轮换后可用保留密钥解密历史", () => {
		expect(() => seal({}, "test", "id")).toThrow();
		const sealed = seal(env, "TEST_ONLY", "id");
		expect(unseal({ ...env, SETTINGS_ENCRYPTION_KEY_ID: "v2", SETTINGS_ENCRYPTION_KEY: "02".repeat(32), SETTINGS_DECRYPTION_KEYS: JSON.stringify({ v1: env.SETTINGS_ENCRYPTION_KEY }) }, sealed, "id")).toBe("TEST_ONLY");
	});
	it("无参固定地址拒绝裸问号、片段、编码和用户信息", () => {
		const good = "https://pay.example.org/api/payments/zpay/notify";
		expect(fixedCallback(good, good)).toBe(good);
		for (const bad of [good + "?", good + "?x=1", good + "#x", good.replace("/api/", "/%61pi/"), good.replace("pay.", "user@pay."), "https://evil.example/notify"]) expect(() => fixedCallback(bad, good)).toThrow();
	});
	it("渠道 ID 按字符串分离、去重并拒绝空段", () => {
		expect(cidList("12, 34,12")).toBe("12,34");
		expect(() => cidList("12,,34")).toThrow();
	});
	it("默认关闭公众支付、注册和邀请，未知字段拒收", () => {
		expect(defaults("payment-zpay").enabled).toBe(false);
		expect(defaults("auth").welcomeCredits).toBe(50);
		expect(defaults("rewards").checkInCredits).toBe(20);
		expect(() => validateValues("site", { arbitraryCommand: "bad" }, {})).toThrow();
	});
});

describe("支付渠道状态与防误扣", () => {
	beforeEach(() => {
		dbState.adminCount = 1;
		dbState.globalSuspended = false;
		dbState.channelSuspended = false;
		dbState.state = { scope: "payment-zpay", revision: 1, active_version: 1, suspended: false, reason: null };
		dbState.version = { scope: "payment-zpay", version: 1, base_revision: 0, values_json: { enabled: true, pid: "1001" }, secret_refs: { key: "secret-1" }, status: "PUBLISHED" };
	});

	it("无需部署侧受控联验环境变量，由渠道开关与停收开关决定是否可收款", async () => {
		const env = { COMMERCIAL_ENVIRONMENT: "test" };
		const open = await paymentStatus({} as never, env);
		expect(open.effectiveEnabled).toBe(true);
		expect(open.blockingReasons).toEqual([]);

		dbState.globalSuspended = true;
		expect((await paymentStatus({} as never, env)).blockingReasons).toEqual(["GLOBAL_SUSPENDED"]);
		dbState.globalSuspended = false;

		dbState.channelSuspended = true;
		expect((await paymentStatus({} as never, env)).blockingReasons).toEqual(["CHANNEL_SUSPENDED"]);
		dbState.channelSuspended = false;

		dbState.version.values_json = { enabled: false, pid: "1001" };
		expect((await paymentStatus({} as never, env)).blockingReasons).toEqual(["CHANNEL_DISABLED"]);
	});

	it("未配置商户号或密钥时保持关闭，避免向外部发无效请求", async () => {
		const env = { COMMERCIAL_ENVIRONMENT: "test" };
		dbState.version.values_json = { enabled: true, pid: "" };
		const noPid = await paymentStatus({} as never, env);
		expect(noPid.effectiveEnabled).toBe(false);
		expect(noPid.blockingReasons).toContain("CHANNEL_CREDENTIALS_MISSING");

		dbState.version.values_json = { enabled: true, pid: "1001" };
		dbState.version.secret_refs = {};
		const noKey = await paymentStatus({} as never, env);
		expect(noKey.effectiveEnabled).toBe(false);
		expect(noKey.blockingReasons).toContain("CHANNEL_CREDENTIALS_MISSING");
	});
});
