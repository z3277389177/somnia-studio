import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { inflateRawSync } from "node:zlib";
import { crc32 } from "node:zlib";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createTapCanvasApp } from "../../app";
import { signJwtHS256 } from "../../jwt";
import type { PrismaClient, WorkerEnv } from "../../types";
import { MUSE_POOL_PROXY_PATH } from "./muse-pool.routes";
import { buildMuseExtensionZip, buildZip } from "./muse-extension-zip";
import {
	buildMuseExtensionConnectCode, MUSE_EXTENSION_TOKEN_TTL_SECONDS, signMuseExtensionToken,
	verifyMuseExtensionToken,
} from "./muse-extension-token";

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
const adminKey = "fixture-muse-admin-key";
const secret = "fixture-cookie-value";
const env: WorkerEnv = {
	JWT_SECRET: "fixture-session-signing-secret",
	DB: db as unknown as PrismaClient,
	CORS_ALLOWED_ORIGINS: "http://localhost:5176",
	MUSE2API_API_KEY: key,
	MUSE2API_ADMIN_KEY: adminKey,
	MUSE2API_BASE_URL: "http://127.0.0.1:18610",
	TAPCANVAS_ADMIN_USER_ID: "operator",
};

// Chrome 扩展 ID 固定为 32 位 a–p 字符。
const EXTENSION_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const IMPORT_PATH = `${MUSE_POOL_PROXY_PATH}/extension/import`;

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
	vi.restoreAllMocks();
});

function adminCall(path: string, init: RequestInit = {}, bindings: WorkerEnv = env) {
	const headers = new Headers(init.headers);
	headers.set("Authorization", `Bearer ${sessionToken}`);
	return app.request(MUSE_POOL_PROXY_PATH + path, { ...init, headers }, bindings);
}

function importCall(init: RequestInit & { token?: string } = {}) {
	const headers = new Headers(init.headers);
	if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
	return app.request(IMPORT_PATH, { ...init, headers }, env);
}

async function issueToken(): Promise<{ token: string; expiresAt: string; importUrl: string; connectCode: string }> {
	const response = await adminCall("/extension/token", { method: "POST", body: JSON.stringify({ origin: "https://admin.example.com" }) });
	expect(response.status).toBe(200);
	return response.json();
}

/** 最小 ZIP 读取器：按 EOCD → 中央目录 → 本地头逐项解压并校验 CRC。 */
function readZip(zip: Buffer): Record<string, Buffer> {
	const eocd = zip.length - 22;
	if (zip.readUInt32LE(eocd) !== 0x06054b50) throw new Error("missing EOCD");
	const count = zip.readUInt16LE(eocd + 10);
	let ptr = zip.readUInt32LE(eocd + 16);
	const files: Record<string, Buffer> = {};
	for (let i = 0; i < count; i += 1) {
		if (zip.readUInt32LE(ptr) !== 0x02014b50) throw new Error("bad central directory header");
		const flags = zip.readUInt16LE(ptr + 8);
		expect(flags & 0x0800).toBe(0x0800);
		const method = zip.readUInt16LE(ptr + 10);
		const crc = zip.readUInt32LE(ptr + 16);
		const csize = zip.readUInt32LE(ptr + 20);
		const usize = zip.readUInt32LE(ptr + 24);
		const nameLen = zip.readUInt16LE(ptr + 28);
		const extraLen = zip.readUInt16LE(ptr + 30);
		const commentLen = zip.readUInt16LE(ptr + 32);
		const local = zip.readUInt32LE(ptr + 42);
		const name = zip.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
		if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error("bad local header");
		const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
		const raw = zip.subarray(start, start + csize);
		const data = method === 8 ? inflateRawSync(raw) : Buffer.from(raw);
		expect(data.length).toBe(usize);
		expect(crc32(data)).toBe(crc);
		files[name] = data;
		ptr += 46 + nameLen + extraLen + commentLen;
	}
	return files;
}

describe("浏览器扩展 ZIP 打包", () => {
	it("buildZip 产出标准 ZIP：UTF-8 文件名、deflate/store 自动择优、CRC 正确", () => {
		const random = Buffer.alloc(50_000);
		for (let i = 0; i < random.length; i += 1) random[i] = (i * 2654435761) >>> 24;
		const entries = [
			{ name: "manifest.json", data: Buffer.from('{"manifest_version":3}'), mtime: new Date("2026-12-30T10:00:00Z") },
			{ name: "安装说明.txt", data: Buffer.from("解压后加载", "utf8"), mtime: new Date("2026-12-30T10:00:00Z") },
			{ name: "repeats.txt", data: Buffer.alloc(4096, 0x41), mtime: new Date("2026-12-30T10:00:00Z") },
			{ name: "random.bin", data: random, mtime: new Date("2026-12-30T10:00:00Z") },
			{ name: "empty.txt", data: Buffer.alloc(0), mtime: new Date("2026-12-30T10:00:00Z") },
		];
		const files = readZip(buildZip(entries));
		expect(Object.keys(files).sort()).toEqual(entries.map((e) => e.name).sort());
		for (const entry of entries) expect(files[entry.name].equals(entry.data), entry.name).toBe(true);
	});

	it("GET /extension.zip 返回可直接加载的扩展包，需管理员登录态", async () => {
		const response = await adminCall("/extension.zip");
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe("application/zip");
		expect(response.headers.get("content-disposition")).toBe('attachment; filename="somnia-muse-cookie-extension.zip"');
		expect(response.headers.get("cache-control")).toBe("no-store");

		const zip = Buffer.from(await response.arrayBuffer());
		const files = readZip(zip);
		expect(Object.keys(files).sort()).toEqual(["manifest.json", "popup.html", "popup.js", "安装说明.txt"]);
		expect(JSON.parse(files["manifest.json"].toString("utf8"))).toMatchObject({ manifest_version: 3, version: "1.0.0" });
		const dir = path.resolve(process.cwd(), "assets/muse-cookie-extension");
		for (const [name, data] of Object.entries(files)) {
			expect(data.equals(readFileSync(path.join(dir, name))), name).toBe(true);
		}
		expect(files["popup.js"].toString("utf8")).not.toMatch(/muse2api|github\.com|18610/);

		db.users.findUnique.mockResolvedValue({ role: "member", disabled: 0, deleted_at: null });
		expect((await adminCall("/extension.zip")).status).toBe(403);
		expect((await app.request(`${MUSE_POOL_PROXY_PATH}/extension.zip`, {}, env)).status).toBe(401);
	});

	it("assets 目录缺失时返回 503 而不是 500", async () => {
		const spy = vi.spyOn(process, "cwd").mockReturnValue(path.resolve(process.cwd(), "coverage", "nowhere"));
		try {
			const response = await adminCall("/extension.zip");
			expect(response.status).toBe(503);
			expect((await response.json()).code).toBe("muse_pool_extension_assets_missing");
		} finally {
			spy.mockRestore();
		}
	});
});

describe("扩展导入令牌", () => {
	it("签发/验签往返，拒绝过期、篡改、错密钥、错用途与三段式 JWT", () => {
		const now = Date.parse("2026-12-30T10:00:00Z");
		const { token, expiresAt } = signMuseExtensionToken("operator", env.JWT_SECRET, now);
		expect(expiresAt).toBe(new Date(now + MUSE_EXTENSION_TOKEN_TTL_SECONDS * 1000).toISOString());
		expect(token.split(".")).toHaveLength(2);
		expect(verifyMuseExtensionToken(token, env.JWT_SECRET, now + 1000)).toMatchObject({ purpose: "muse_pool_extension_import", sub: "operator" });
		expect(verifyMuseExtensionToken(token, env.JWT_SECRET, now + MUSE_EXTENSION_TOKEN_TTL_SECONDS * 1000)).toBeNull();
		expect(verifyMuseExtensionToken(token, "other-secret", now)).toBeNull();

		const [payload, signature] = token.split(".") as [string, string];
		const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString("utf8")), sub: "someone-else" })).toString("base64url");
		expect(verifyMuseExtensionToken(`${forged}.${signature}`, env.JWT_SECRET, now)).toBeNull();
		expect(verifyMuseExtensionToken(`${payload}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`, env.JWT_SECRET, now)).toBeNull();
		const wrongPurpose = Buffer.from(JSON.stringify({ purpose: "access", sub: "operator", iat: 1, exp: now / 1000 + 600, jti: "x" })).toString("base64url");
		expect(verifyMuseExtensionToken(`${wrongPurpose}.${signature}`, env.JWT_SECRET, now)).toBeNull();
		expect(verifyMuseExtensionToken(sessionToken, env.JWT_SECRET, now)).toBeNull();
		expect(verifyMuseExtensionToken("", env.JWT_SECRET, now)).toBeNull();
		expect(verifyMuseExtensionToken(`${payload}.${signature}.extra`, env.JWT_SECRET, now)).toBeNull();
	});

	it("POST /extension/token 需管理员登录态，返回令牌、过期时间、导入地址与连接码", async () => {
		const response = await adminCall("/extension/token", { method: "POST", body: JSON.stringify({ origin: "https://admin.example.com" }) });
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		const data = await response.json();
		expect(data.importUrl).toBe("https://admin.example.com/api/admin/muse-pool/extension/import");
		expect(Date.parse(data.expiresAt) - Date.now()).toBeGreaterThan(14 * 60_000);
		expect(Date.parse(data.expiresAt) - Date.now()).toBeLessThanOrEqual(15 * 60_000);
		const decoded = JSON.parse(Buffer.from(data.connectCode.replace(/^somnia-ext:/, ""), "base64url").toString("utf8"));
		expect(decoded).toEqual({ importUrl: data.importUrl, token: data.token, expiresAt: data.expiresAt });
		expect(verifyMuseExtensionToken(data.token, env.JWT_SECRET)).toMatchObject({ sub: "operator" });

		db.users.findUnique.mockResolvedValue({ role: "member", disabled: 0, deleted_at: null });
		expect((await adminCall("/extension/token", { method: "POST", body: "{}" })).status).toBe(403);
		expect((await app.request(`${MUSE_POOL_PROXY_PATH}/extension/token`, { method: "POST", body: "{}" }, env)).status).toBe(401);
	});

	it("导入地址默认取请求来源，兼容反代头与本地端口；非法 origin 拒绝", async () => {
		const proxied = await app.request(
			`http://127.0.0.1:8788${MUSE_POOL_PROXY_PATH}/extension/token`,
			{ method: "POST", headers: { Authorization: `Bearer ${sessionToken}`, "X-Forwarded-Host": "admin.example.com", "X-Forwarded-Proto": "https" }, body: "{}" },
			env,
		);
		expect((await proxied.json()).importUrl).toBe("https://admin.example.com/api/admin/muse-pool/extension/import");
		for (const origin of ["http://localhost:5176", "http://127.0.0.1:41004", "https://admin.example.com"]) {
			const response = await adminCall("/extension/token", { method: "POST", body: JSON.stringify({ origin }) });
			expect((await response.json()).importUrl).toBe(`${origin}/api/admin/muse-pool/extension/import`);
		}
		const invalid = await adminCall("/extension/token", { method: "POST", body: JSON.stringify({ origin: "ftp://admin.example.com" }) });
		expect(invalid.status).toBe(400);
		expect((await invalid.json()).code).toBe("muse_pool_extension_origin_invalid");
		expect((await adminCall("/extension/token", { method: "POST", body: JSON.stringify({ extra: 1 }) })).status).toBe(400);
	});

	it("空请求体也能签发，反代误留 /api 前缀时 404 且不签发", async () => {
		const response = await adminCall("/extension/token", { method: "POST" });
		expect(response.status).toBe(200);
		expect((await response.json()).importUrl).toMatch(/\/api\/admin\/muse-pool\/extension\/import$/);
		expect((await app.request(`/api${MUSE_POOL_PROXY_PATH}/extension/token`, { method: "POST", body: "{}", headers: { Authorization: `Bearer ${sessionToken}` } }, env)).status).toBe(404);
	});
});

describe("扩展导入接口", () => {
	it("CORS 预检仅放行 chrome-extension:// 与 loopback 来源", async () => {
		const preflight = { method: "OPTIONS", headers: {
			Origin: EXTENSION_ORIGIN, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization, content-type",
		} };
		const response = await importCall(preflight);
		expect(response.status).toBe(204);
		expect(response.headers.get("access-control-allow-origin")).toBe(EXTENSION_ORIGIN);
		expect(response.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
		expect(response.headers.get("access-control-allow-headers")).toBe("Authorization, Content-Type");
		for (const origin of ["http://localhost:5176", "http://127.0.0.1:41004", "http://[::1]:41014"]) {
			expect((await importCall({ ...preflight, headers: { ...preflight.headers, Origin: origin } }))
				.headers.get("access-control-allow-origin")).toBe(origin);
		}
		for (const origin of [
			"https://evil.invalid", "http://localhost.evil.invalid", "http://127.0.0.1.evil.invalid",
			"chrome-extension://abcdefghijklmnopabcdefghijklmnopabcde", "chrome-extension://qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
			`${EXTENSION_ORIGIN}/`, "moz-extension://abcdefghijklmnopabcdefghijklmnop", "null",
		]) {
			const rejected = await importCall({ ...preflight, headers: { ...preflight.headers, Origin: origin } });
			expect(rejected.status, origin).toBe(403);
			expect(rejected.headers.has("access-control-allow-origin")).toBe(false);
		}
	});

	it("强制 Bearer 短时令牌：缺失、登录 JWT、篡改、过期与游客签发一律 401", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({ ok: true }));
		vi.stubGlobal("fetch", upstream);
		const body = JSON.stringify({ cookies: { hatch_sess: secret } });
		const responses = [
			await importCall({ method: "POST", headers: { Origin: EXTENSION_ORIGIN }, body }),
			await importCall({ method: "POST", token: sessionToken, body }),
			await importCall({ method: "POST", token: guestToken, body }),
			await importCall({ method: "POST", token: `${(await issueToken()).token}x`, body }),
			await importCall({ method: "POST", token: signMuseExtensionToken("operator", env.JWT_SECRET, Date.now() - 16 * 60_000).token, body }),
			await importCall({ method: "POST", token: signMuseExtensionToken("operator", "wrong-secret").token, body }),
			await importCall({ method: "POST", headers: { Authorization: `Basic ${secret}`, Origin: EXTENSION_ORIGIN }, body }),
		];
		for (const response of responses) {
			expect(response.status).toBe(401);
			expect((await response.json()).code).toBe("muse_pool_extension_token_invalid");
		}
		// 错误响应同样带 CORS 头，扩展才能读到 401 的中文原因。
		expect(responses[0].headers.get("access-control-allow-origin")).toBe(EXTENSION_ORIGIN);
		expect(upstream).not.toHaveBeenCalled();
	});

	it("签发管理员被禁用、降权或删除后拒绝导入，不触达节点", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({ ok: true }));
		vi.stubGlobal("fetch", upstream);
		const { token } = await issueToken();
		for (const row of [
			{ role: "admin", disabled: 1, deleted_at: null },
			{ role: "member", disabled: 0, deleted_at: null },
			{ role: "admin", disabled: 0, deleted_at: "2026-12-30T00:00:00Z" },
		]) {
			userDbRow = row;
			const response = await importCall({ method: "POST", token, body: JSON.stringify({ cookies: { hatch_sess: secret } }) });
			expect(response.status).toBe(403);
			expect((await response.json()).code).toBe("muse_pool_extension_admin_invalid");
		}
		db.users.findUnique.mockResolvedValue(null);
		expect((await importCall({ method: "POST", token, body: "{}" })).status).toBe(403);
		expect(upstream).not.toHaveBeenCalled();
	});

	it("合法令牌转发到节点 /admin/accounts，管理 Key 不出 hono-api，响应原样返回", async () => {
		const added = { added: [{ id: "abc123", label: "muse-main", cookie_count: 2, expires_at: 1_800_000_000 }], count: 1, essential_missing: [] };
		const upstream = vi.fn().mockResolvedValue(Response.json(added));
		vi.stubGlobal("fetch", upstream);
		const { token } = await issueToken();
		const body = { label: "muse-main", cookies: { hatch_sess: secret, hatch_vml: "v" }, expires: { hatch_sess: 1_800_000_000 } };
		const response = await importCall({ method: "POST", token, headers: { Origin: EXTENSION_ORIGIN }, body: JSON.stringify(body) });
		expect(response.status).toBe(200);
		expect(response.headers.get("access-control-allow-origin")).toBe(EXTENSION_ORIGIN);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(await response.json()).toEqual(added);
		expect(upstream).toHaveBeenCalledTimes(1);
		const [url, options] = upstream.mock.calls[0];
		expect(String(url)).toBe("http://127.0.0.1:18610/admin/accounts");
		expect(options).toMatchObject({ method: "POST", redirect: "manual" });
		expect(JSON.parse(options.body)).toEqual(body);
		expect(new Headers(options.headers).get("X-API-Key")).toBe(adminKey);
		expect(new Headers(options.headers).has("Authorization")).toBe(false);
		expect(new Headers(options.headers).has("Cookie")).toBe(false);
	});

	it("非法来源与非法请求体在入口拒绝，节点鉴权失败按真实状态码透传", async () => {
		const upstream = vi.fn().mockResolvedValueOnce(Response.json({ detail: "nope" }, { status: 401 }));
		vi.stubGlobal("fetch", upstream);
		const { token } = await issueToken();
		const evil = await importCall({ method: "POST", token, headers: { Origin: "https://evil.invalid" }, body: "{}" });
		expect(evil.status).toBe(403);
		expect(evil.headers.has("access-control-allow-origin")).toBe(false);
		for (const body of ["", '{"label":"only-label"}', '{"cookies":{"hatch_sess":123}}', '{"cookies":{"hatch_sess":"x"},"admin":true}']) {
			const response = await importCall({ method: "POST", token, body });
			expect(response.status).toBe(400);
			expect(await response.text()).not.toContain("fixture");
		}
		expect(upstream).not.toHaveBeenCalled();
		const unauthorized = await importCall({ method: "POST", token, body: JSON.stringify({ cookies: { hatch_sess: secret } }) });
		expect(unauthorized.status).toBe(401);
		expect(JSON.stringify(await unauthorized.json())).not.toContain(secret);
		expect(upstream).toHaveBeenCalledTimes(1);
	});

	it("扩展令牌不能当登录态访问其他号池接口，登录态也不能替代扩展令牌", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({ ok: true }));
		vi.stubGlobal("fetch", upstream);
		const { token } = await issueToken();
		const asSession = await app.request(`${MUSE_POOL_PROXY_PATH}/status`, { headers: { Authorization: `Bearer ${token}` } }, env);
		expect(asSession.status).toBe(401);
		expect((await importCall({ method: "POST", token: sessionToken, body: "{}" })).status).toBe(401);
	});

	it("连接码解析与令牌隔离：connectCode 可被扩展还原且不含管理 Key", () => {
		const { token, expiresAt } = signMuseExtensionToken("operator", env.JWT_SECRET);
		const connectCode = buildMuseExtensionConnectCode({ importUrl: "https://admin.example.com/api/admin/muse-pool/extension/import", token, expiresAt });
		expect(connectCode.startsWith("somnia-ext:")).toBe(true);
		expect(connectCode).not.toContain(adminKey);
		const decoded = JSON.parse(Buffer.from(connectCode.slice("somnia-ext:".length), "base64url").toString("utf8"));
		expect(decoded).toEqual({ importUrl: "https://admin.example.com/api/admin/muse-pool/extension/import", token, expiresAt });
	});

	it("DEBUG_HTTP_LOG 全开时，控制台与追踪日志不含 Cookie、令牌、连接码", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({ added: [{ id: "abc123", cookie_count: 1 }], count: 1 }));
		vi.stubGlobal("fetch", upstream);
		const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
		const loud = { ...env, DEBUG_HTTP_LOG: "1", DEBUG_HTTP_LOG_UNSAFE: "1" };
		try {
			const issued = await adminCall("/extension/token", { method: "POST", body: JSON.stringify({ origin: "https://admin.example.com" }) }, loud);
			const { token, connectCode } = await issued.json();
			const imported = await importCall({ method: "POST", token, headers: { Origin: EXTENSION_ORIGIN }, body: JSON.stringify({ cookies: { hatch_sess: secret } }) });
			expect(imported.status).toBe(200);
			await adminCall("/extension.zip", {}, loud);
			expect(log.mock.calls.length).toBe(0);
			const audit = JSON.stringify([warn.mock.calls, error.mock.calls]);
			for (const sensitive of [secret, adminKey, key, token, connectCode, "somnia-ext:"]) {
				expect(audit, sensitive).not.toContain(sensitive);
			}
			expect(warn.mock.calls.map(([line]) => JSON.parse(line))).toContainEqual(
				expect.objectContaining({ event: "request_finished", status: 200, path: IMPORT_PATH, requestId: imported.headers.get("X-Trace-ID") }),
			);
		} finally {
			log.mockRestore();
			warn.mockRestore();
			error.mockRestore();
		}
	});
});

describe("成品扩展包", () => {
	it("buildMuseExtensionZip 与接口下载内容逐字节一致（打包确定性）", async () => {
		const direct = buildMuseExtensionZip();
		const response = await adminCall("/extension.zip");
		expect(Buffer.from(await response.arrayBuffer()).equals(direct)).toBe(true);
		expect(Object.keys(readZip(direct))).toContain("manifest.json");
	});
});
