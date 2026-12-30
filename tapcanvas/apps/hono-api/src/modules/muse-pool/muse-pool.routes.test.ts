import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTapCanvasApp } from "../../app";
import { signJwtHS256 } from "../../jwt";
import type { PrismaClient, WorkerEnv } from "../../types";
import { MUSE_POOL_PROXY_PATH } from "./muse-pool.routes";

const db = vi.hoisted(() => ({
	users: { findUnique: vi.fn(), findMany: vi.fn(async () => [{ id: "operator" }]), update: vi.fn() },
	auth_sessions: { findUnique: vi.fn(), updateMany: vi.fn() },
	api_keys: { findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
	$queryRawUnsafe: vi.fn(async () => []),
	$executeRawUnsafe: vi.fn(async () => 0),
}));
vi.mock("../../platform/node/prisma", async (importOriginal) => ({
	...await importOriginal<typeof import("../../platform/node/prisma")>(),
	getPrismaClient: () => db,
}));

const key = "fixture-muse-node-key";
const secret = "fixture-cookie-value";
const baseEnv: WorkerEnv = {
	JWT_SECRET: "fixture-session-signing-secret",
	DB: db as unknown as PrismaClient,
	CORS_ALLOWED_ORIGINS: "http://localhost:5176",
	MUSE2API_API_KEY: key,
	TAPCANVAS_ADMIN_USER_ID: "operator",
};
// 单测固定节点和管理 Key 缺省场景，避免从本机环境取值并在断言失败时打印。
const env: WorkerEnv = { ...baseEnv, MUSE2API_BASE_URL: "http://127.0.0.1:18610", MUSE2API_ADMIN_KEY: "" };

let app: Awaited<ReturnType<typeof createTapCanvasApp>>;
let sessionToken: string;
let guestToken: string;
beforeAll(async () => {
	app = await createTapCanvasApp();
	const claims = { sub: "operator", sid: "session", login: "operator", tokenUse: "access", role: "admin" };
	sessionToken = await signJwtHS256(claims, env.JWT_SECRET, 300);
	guestToken = await signJwtHS256({ ...claims, guest: true }, env.JWT_SECRET, 300);
});

let userDbRow: { role: string | null; disabled: number; deleted_at: string | null } = { role: "admin", disabled: 0, deleted_at: null };
beforeEach(() => {
	userDbRow = { role: "admin", disabled: 0, deleted_at: null };
	db.users.findUnique.mockImplementation(async (args: { select?: Record<string, unknown> } = {}) => {
		if (args.select && Object.keys(args.select).length === 1 && args.select.id) return { id: "operator" };
		return userDbRow;
	});
	db.auth_sessions.findUnique.mockResolvedValue({
		id: "session", user_id: "operator", revoked_at: null,
		expires_at: new Date(Date.now() + 60_000).toISOString(),
		last_seen_at: new Date().toISOString(),
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
});

function call(path: string, init: RequestInit = {}, bindings = env) {
	const headers = new Headers(init.headers);
	headers.set("Authorization", `Bearer ${sessionToken}`);
	return app.request(MUSE_POOL_PROXY_PATH + path, { ...init, headers }, bindings);
}

const routes: Array<[method: string, path: string, body?: unknown]> = [
	["GET", "/status"], ["GET", "/keepalive/status"], ["GET", "/generation-queue"],
	["PUT", "/generation-queue", { queue_timeout: 60 }],
	["GET", "/accounts"], ["POST", "/accounts", { batch: `fixture | hatch_sess=${secret}` }],
	["PATCH", "/accounts/abc123", { proxy: null, enabled: false }], ["DELETE", "/accounts/abc123"],
	["POST", "/accounts/abc123/cookies", { cookies: { hatch_sess: secret } }],
	["POST", "/accounts/abc123/test"], ["POST", "/accounts/abc123/quota"],
	["POST", "/accounts/abc123/proxy/test", { proxy: { server: "http://proxy.invalid:80", password: "fixture" } }],
	["POST", "/accounts/abc123/clear-cooldown"], ["POST", "/accounts/abc123/keepalive"],
	["POST", "/accounts/abc123/relogin"], ["POST", "/accounts/keepalive?force=false"],
	["POST", "/quota"], ["GET", "/tasks?limit=20"], ["DELETE", "/tasks/task_example"],
	["POST", "/tasks/clear", { keep: 3 }],
	["GET", "/apikey"], ["POST", "/apikey/rotate"],
];

describe("Muse 号池管理员接口", () => {
	it("普通用户访问同源管理统计时返回 403", async () => {
		db.users.findUnique.mockResolvedValue({ role: "member", disabled: 0, deleted_at: null });
		const response = await app.request("http://localhost:8788/stats", {
			headers: { Cookie: `tap_token=${sessionToken}` },
		}, env);
		expect(response.status).toBe(403);
	});

	it.each(routes)("%s %s 精确转发到配置的节点", async (method, path, body) => {
		const upstream = vi.fn().mockResolvedValue(Response.json({ ok: true }));
		vi.stubGlobal("fetch", upstream);
		const response = await call(path, { method, body: JSON.stringify(body) });
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(upstream).toHaveBeenCalledTimes(1);
		const [url, options] = upstream.mock.calls[0];
		expect(String(url)).toBe(`http://127.0.0.1:18610/admin${path}`);
		expect(options).toMatchObject({ method, redirect: "manual" });
		expect(options.body === undefined ? undefined : JSON.parse(options.body)).toEqual(body);
		expect(new Headers(options.headers).get("X-API-Key")).toBe(key);
		expect(new Headers(options.headers).has("Authorization")).toBe(false);
		expect(new Headers(options.headers).has("Cookie")).toBe(false);
	});

	it("配置 MUSE2API_ADMIN_KEY 后管理转发改用管理 Key，生成面不受影响", async () => {
		const adminKey = "fixture-muse-admin-key";
		const upstream = vi.fn().mockResolvedValue(Response.json({ ok: true }));
		vi.stubGlobal("fetch", upstream);
		const response = await call("/status", {}, { ...env, MUSE2API_ADMIN_KEY: adminKey });
		expect(response.status).toBe(200);
		const [url, options] = upstream.mock.calls[0];
		expect(String(url)).toBe("http://127.0.0.1:18610/admin/status");
		expect(new Headers(options.headers).get("X-API-Key")).toBe(adminKey);
	});

	it("支持反代剥离 /api 后的 Cookie 会话", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({ accounts: [] }));
		vi.stubGlobal("fetch", upstream);
		const response = await app.request(
			"http://localhost:8788" + MUSE_POOL_PROXY_PATH + "/accounts",
			{ headers: { Cookie: `tap_token=${sessionToken}`, Origin: "http://localhost:5176" } },
			env,
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:5176");
		expect(response.headers.get("access-control-allow-credentials")).toBe("true");
		expect(new Headers(upstream.mock.calls[0][1].headers).has("Cookie")).toBe(false);
	});

	it("管理员角色取自当前数据库，拒绝无会话、游客、非管理员和禁用账号", async () => {
		const upstream = vi.fn();
		vi.stubGlobal("fetch", upstream);
		const path = MUSE_POOL_PROXY_PATH + "/status";
		expect((await app.request(path, { headers: { "X-API-Key": key } }, env)).status).toBe(401);
		expect((await app.request(path, { headers: { Authorization: `Bearer ${guestToken}` } }, env)).status).toBe(403);
		userDbRow = { role: null, disabled: 0, deleted_at: null };
		expect((await call("/status")).status).toBe(403);
		userDbRow = { role: "admin", disabled: 1, deleted_at: null };
		expect((await call("/status")).status).toBe(403);
		db.auth_sessions.findUnique.mockResolvedValueOnce(null);
		expect((await call("/status")).status).toBe(401);
		expect(upstream).not.toHaveBeenCalled();
	});

	it("允许已配置的管理端进行预检并拒绝其他来源", async () => {
		const headers = {
			Origin: "http://localhost:5176",
			"Access-Control-Request-Method": "PATCH",
			"Access-Control-Request-Headers": "Content-Type, Authorization",
		};
		const response = await call("/accounts/abc123", { method: "OPTIONS", headers });
		expect(response.status).toBe(204);
		expect(response.headers.get("access-control-allow-origin")).toBe(headers.Origin);
		expect(response.headers.get("access-control-allow-methods")).toContain("PATCH");
		expect((await call("/status", { headers: { Origin: "https://unconfigured.invalid" } })).status).toBe(403);
	});

	it("入口拒绝无效 ID、查询和请求体", async () => {
		const upstream = vi.fn();
		vi.stubGlobal("fetch", upstream);
		const responses = await Promise.all([
			call("/accounts/%2e%2e%2fapikey", { method: "DELETE" }),
			call("/tasks?limit=-1"),
			call("/accounts/keepalive?force=no", { method: "POST" }),
			call("/generation-queue", { method: "PUT", body: '{"queue_timeout":86401}' }),
			call("/accounts/abc123/cookies", { method: "POST", body: `{"cookie_header":${secret}` }),
		]);
		for (const response of responses) {
			expect(response.status).toBe(400);
			expect(await response.text()).not.toContain(secret);
		}
		expect(upstream).not.toHaveBeenCalled();
	});

	it("反代误留 /api 前缀时仍返回 404，调试日志不记录请求，追踪保留状态", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
		try {
			const path = "/api" + MUSE_POOL_PROXY_PATH + "/accounts";
			const response = await app.request(path, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: "Bearer fixture-auth" },
				body: JSON.stringify({ cookie_header: secret }),
			}, { ...env, DEBUG_HTTP_LOG: "1", DEBUG_HTTP_LOG_UNSAFE: "1" });
			expect(response.status).toBe(404);
			expect(log.mock.calls.length).toBe(0);
			const audit = JSON.stringify([warn.mock.calls, error.mock.calls]);
			expect(audit).not.toContain(secret);
			expect(audit).not.toContain("fixture-auth");
			expect(warn.mock.calls.map(([line]) => JSON.parse(line))).toContainEqual(
				expect.objectContaining({ event: "request_finished", status: 404, path, requestId: response.headers.get("X-Trace-ID") }),
			);
		} finally {
			log.mockRestore();
			warn.mockRestore();
			error.mockRestore();
		}
	});

	it("名单与诊断字段脱敏，并在 DEBUG_HTTP_LOG_UNSAFE 开启时跳过请求日志", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({
			accounts: [{
				id: "abc123", cookie_count: 1, cookies: { hatch_sess: secret },
				cookies_exp: { hatch_sess: 1 }, note: secret,
				proxy: { server: "http://user:fixture-password@proxy.invalid:80", has_password: true, password: "fixture-password" },
				proxy_status: { headers: { "x-api-key": key } }, api_key: key,
			}],
			stats: { error: 2 },
			message: "fixture-password",
		}, { headers: { "set-cookie": `hatch_sess=${secret}` } }));
		vi.stubGlobal("fetch", upstream);
		const sink = vi.spyOn(console, "log").mockImplementation(() => undefined);
		try {
			const response = await call("/accounts", {
				method: "POST", body: JSON.stringify({ cookies: { hatch_sess: secret } }),
			}, { ...env, DEBUG_HTTP_LOG: "1", DEBUG_HTTP_LOG_UNSAFE: "1" });
			expect(response.status).toBe(200);
			expect(response.headers.has("set-cookie")).toBe(false);
			const data = await response.json();
			expect(data.accounts[0]).toMatchObject({
				cookie_count: 1, proxy: { server: "http://proxy.invalid:80", has_password: true },
			});
			expect(data.accounts[0]).not.toHaveProperty("cookies_exp");
			expect(data.stats.error).toBe(2);
			for (const sensitive of [secret, key, "fixture-password"]) {
				expect(JSON.stringify(data)).not.toContain(sensitive);
			}
			expect(sink).not.toHaveBeenCalled();
		} finally {
			sink.mockRestore();
		}
	});

	it("处理未配置、节点认证失败、重定向、无效响应和网络错误", async () => {
		const upstream = vi.fn()
			.mockResolvedValueOnce(Response.json({ detail: `bad key ${key}` }, { status: 401 }))
			.mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: "https://other.invalid" } }))
			.mockResolvedValueOnce(new Response("<html>"))
			.mockRejectedValueOnce(new Error(secret));
		vi.stubGlobal("fetch", upstream);
		const missing = await call("/status", {}, { ...env, MUSE2API_API_KEY: "" });
		expect(missing.status).toBe(503);
		expect(upstream).not.toHaveBeenCalled();
		// EXP-67（AC-1/RISK-3）：上游 401 按真实状态码透传，凭证字面值脱敏后随
		// details.upstreamDetail 返回（rotate 后未同步的场景靠它识别根因）。
		const auth = await call("/status");
		expect(auth.status).toBe(401);
		const authData = await auth.json();
		expect(authData.code).toBe("muse_pool_upstream_auth");
		expect(authData.details).toMatchObject({ upstreamStatus: 401, upstreamDetail: "bad key [已隐藏]" });
		expect(JSON.stringify(authData)).not.toContain(key);
		for (const code of ["muse_pool_upstream_error", "muse_pool_upstream_response", "muse_pool_upstream_unavailable"]) {
			const response = await call("/status");
			expect(response.status).toBe(502);
			const data = await response.json();
			expect(data.code).toBe(code);
			expect(JSON.stringify(data)).not.toContain(secret);
		}
		expect(upstream).toHaveBeenCalledTimes(4);
	});

	it("Key 管理面：GET /apikey 输出掩码 Key，原始 Key 不出转发层", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({
			api_key: key, base_url: `http://node.test/v1?key=${key}`, models_url: "", media_url: "/v1/media/{name}",
		}));
		vi.stubGlobal("fetch", upstream);
		const response = await call("/apikey");
		expect(response.status).toBe(200);
		const data = await response.json();
		expect(data).toMatchObject({ api_key_masked: "fixt****-key" });
		expect(data.api_key).toBeUndefined();
		expect(JSON.stringify(data)).not.toContain(key);
		expect(String(upstream.mock.calls[0][0])).toBe("http://127.0.0.1:18610/admin/apikey");
	});

	it("Key 管理面：rotate 在上游 409（env 管理）时返回可操作口径", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json(
			{ detail: "密钥由部署环境 .env 统一管理" }, { status: 409 }));
		vi.stubGlobal("fetch", upstream);
		const response = await call("/apikey/rotate", { method: "POST" });
		expect(response.status).toBe(409);
		const data = await response.json();
		expect(data.code).toBe("muse_pool_rotate_env_managed");
		expect(data.message).toContain("六容器一次重建");
		expect(data.details).toMatchObject({ upstreamStatus: 409, upstreamDetail: "密钥由部署环境 .env 统一管理" });
		expect(String(upstream.mock.calls[0][0])).toBe("http://127.0.0.1:18610/admin/apikey/rotate");
	});

	it("Key 管理面：上游 401 时 rotate 透传真实状态码", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({ detail: "nope" }, { status: 401 }));
		vi.stubGlobal("fetch", upstream);
		const response = await call("/apikey/rotate", { method: "POST" }, { ...env, MUSE2API_ADMIN_KEY: "wrong-key" });
		expect(response.status).toBe(401);
		expect((await response.json()).code).toBe("muse_pool_upstream_auth");
	});

	it.skipIf(process.env.MUSE_POOL_LIVE_TEST !== "1")("只读联调本机 Muse 概览和账号列表", async () => {
		const liveEnv = { ...baseEnv, MUSE2API_API_KEY: process.env.MUSE2API_API_KEY };
		for (const path of ["/status", "/accounts"]) {
			const response = await call(path, {}, liveEnv);
			expect(response.status, path).toBe(200);
			const data = await response.json();
			expect(Array.isArray(data.accounts), path).toBe(true);
			expect(typeof data.stats?.total, path).toBe("number");
			expect(typeof data.stats?.error, path).toBe("number");
			expect(data.accounts.every((item: Record<string, unknown>) => !("cookies" in item)), path).toBe(true);
		}
	});
});
