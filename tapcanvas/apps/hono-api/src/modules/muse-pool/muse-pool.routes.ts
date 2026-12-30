import { Hono } from "hono";
import { z } from "zod";
import { resolveAuth, tryGetUserDbAuthState } from "../../middleware/auth";
import { AppError } from "../../middleware/error";
import { getConfig } from "../../config";
import type { AppContext, AppEnv } from "../../types";
import {
	clearTasks, entityId, importAccounts, keepaliveForce, patchAccount, proxyTest,
	queueSettings, taskLimit, updateCookies,
} from "./muse-pool.schemas";
import { fetchMusePoolApiKey, getMusePoolNode, requestMusePool, rotateMusePoolApiKey } from "./muse-pool.service";
import { getOrCreateRequestId } from "../../httpDebugLog"; // EXP-84 H-01 / N-1
import { buildMuseExtensionZip, MUSE_EXTENSION_ZIP_FILENAME } from "./muse-extension-zip";
import {
	buildMuseExtensionConnectCode, resolveMuseExtensionImportUrl, signMuseExtensionToken,
	verifyMuseExtensionToken,
} from "./muse-extension-token";

export const MUSE_POOL_PROXY_PATH = "/admin/muse-pool";
export const musePoolRouter = new Hono<AppEnv>();

// ---------------- 浏览器扩展导入（CESH-110） ----------------
// 扩展没有登录态，改用管理端签发的 15 分钟短时令牌。该路由必须先于
// `app.route("/admin", commercialAdminRouter)` 挂载：那条子应用的 `use("*", authMiddleware)`
// 通配 `/admin/*`，后挂载的路径会被它先拦成 401。CORS 由这里单独放行
// （chrome-extension:// 与 loopback），app.ts 对该路径跳过全局 Origin 守卫与 CORS。
const EXTENSION_IMPORT_PATH = "/extension/import";
export const MUSE_EXTENSION_IMPORT_PATH = MUSE_POOL_PROXY_PATH + EXTENSION_IMPORT_PATH;
export function isMuseExtensionImportPath(path: string): boolean {
	return path.replace(/^\/api\//, "/") === MUSE_EXTENSION_IMPORT_PATH;
}
export const museExtensionImportRouter = new Hono<AppEnv>();

const extensionOriginPattern = /^chrome-extension:\/\/[a-p]{32}$/;
const loopbackOriginPattern = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

/** 放行来源写入 CORS 头并返回 null；非空表示应直接返回的 403 响应。 */
function applyExtensionCors(c: AppContext): Response | null {
	const origin = c.req.header("origin");
	if (origin && !extensionOriginPattern.test(origin) && !loopbackOriginPattern.test(origin)) {
		return c.json({ error: "Origin not allowed", code: "origin_not_allowed" }, 403);
	}
	if (origin) {
		c.header("Access-Control-Allow-Origin", origin);
		c.header("Vary", "Origin");
	}
	c.header("Access-Control-Allow-Methods", "POST, OPTIONS");
	c.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
	c.header("Access-Control-Max-Age", "600");
	return null;
}

museExtensionImportRouter.options(EXTENSION_IMPORT_PATH, (c) => applyExtensionCors(c) ?? c.body(null, 204));

museExtensionImportRouter.post(EXTENSION_IMPORT_PATH, async (c) => {
	const rejected = applyExtensionCors(c);
	if (rejected) return rejected;
	c.header("Cache-Control", "no-store");

	const authHeader = c.req.header("Authorization") || "";
	const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
	const claims = bearer ? verifyMuseExtensionToken(bearer, getConfig(c.env).jwtSecret) : null;
	if (!claims) {
		throw new AppError("扩展导入令牌无效或已过期，请在管理端重新生成一键连接码", {
			status: 401, code: "muse_pool_extension_token_invalid",
		});
	}
	// 令牌只证明「签发时是管理员」，使用时仍以数据库当前状态为准。
	const user = await tryGetUserDbAuthState(c.env.DB, claims.sub);
	if (!user || user.role !== "admin" || user.disabled || user.deletedAt) {
		throw new AppError("签发该连接码的管理员已失效，请重新登录管理端后生成", {
			status: 403, code: "muse_pool_extension_admin_invalid",
		});
	}
	c.set("userId", claims.sub);
	const body = await readBody(c, importAccounts);
	const payload = await requestMusePool(getMusePoolNode(c.env), {
		method: "POST", path: "/accounts", body, signal: c.req.raw.signal,
	}, { requestId: getOrCreateRequestId(c) });
	return c.json(payload);
});

musePoolRouter.use("*", async (c, next) => {
	c.header("Cache-Control", "no-store");
	const auth = await resolveAuth(c);
	if (!auth) {
		return c.json({ error: "请先登录", code: "unauthorized" }, 401);
	}
	const user = await tryGetUserDbAuthState(c.env.DB, auth.payload.sub);
	if (!user || user.role !== "admin" || user.disabled || user.deletedAt || auth.payload.guest) {
		return c.json({ error: "需要管理员权限", code: "forbidden" }, 403);
	}
	c.set("userId", auth.payload.sub);
	return next();
});

function validate<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, input: unknown, source: "body" | "query" | "path"): T {
	const result = schema.safeParse(input);
	if (!result.success) {
		const description = { body: "请求体", query: "查询参数", path: "资源 ID" };
		// 输入可能携带凭证，错误仅说明来源。
		throw new AppError(`${description[source]}不合法`, { status: 400, code: `muse_pool_invalid_${source}` });
	}
	return result.data;
}

async function readBody<T>(c: AppContext, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
	let input: unknown;
	try {
		const raw = await c.req.text();
		input = raw.length ? JSON.parse(raw) as unknown : undefined;
	} catch {
		throw new AppError("请求体需要有效 JSON", { status: 400, code: "muse_pool_invalid_body" });
	}
	return validate(schema, input, "body");
}

function accountPath(id: string): string {
	return `/accounts/${validate(entityId, id, "path")}`;
}

type ForwardOptions = { body?: unknown; query?: URLSearchParams; timeoutMs?: number };

async function forward(c: AppContext, path: string, options?: ForwardOptions) {
	const payload = await requestMusePool(getMusePoolNode(c.env), {
		method: c.req.method, path, signal: c.req.raw.signal, ...options,
	}, {
		// EXP-84 H-01 / N-1：管理面转发携带请求 ID
		requestId: getOrCreateRequestId(c),
	});
	return c.json(payload);
}

const browserTimeoutMs = 180_000;
const batchKeepaliveTimeoutMs = 900_000;

musePoolRouter.get("/status", (c) => forward(c, "/status"));
musePoolRouter.get("/keepalive/status", (c) => forward(c, "/keepalive/status"));
musePoolRouter.get("/generation-queue", (c) => forward(c, "/generation-queue"));
musePoolRouter.put("/generation-queue", async (c) =>
	forward(c, "/generation-queue", { body: await readBody(c, queueSettings) }));

musePoolRouter.get("/accounts", (c) => forward(c, "/accounts"));
musePoolRouter.post("/accounts", async (c) =>
	forward(c, "/accounts", { body: await readBody(c, importAccounts) }));
musePoolRouter.patch("/accounts/:aid", async (c) =>
	forward(c, accountPath(c.req.param("aid")), { body: await readBody(c, patchAccount) }));
musePoolRouter.delete("/accounts/:aid", (c) => forward(c, accountPath(c.req.param("aid"))));
musePoolRouter.post("/accounts/:aid/cookies", async (c) =>
	forward(c, `${accountPath(c.req.param("aid"))}/cookies`, { body: await readBody(c, updateCookies) }));

for (const operation of ["test", "quota", "keepalive", "relogin"] as const) {
	musePoolRouter.post(`/accounts/:aid/${operation}`, (c) =>
		forward(c, `${accountPath(c.req.param("aid"))}/${operation}`, { timeoutMs: browserTimeoutMs }));
}
musePoolRouter.post("/accounts/:aid/proxy/test", async (c) =>
	forward(c, `${accountPath(c.req.param("aid"))}/proxy/test`, {
		body: await readBody(c, proxyTest), timeoutMs: browserTimeoutMs,
	}));
musePoolRouter.post("/accounts/:aid/clear-cooldown", (c) =>
	forward(c, `${accountPath(c.req.param("aid"))}/clear-cooldown`));
musePoolRouter.post("/quota", (c) => forward(c, "/quota", { timeoutMs: browserTimeoutMs }));
musePoolRouter.post("/accounts/keepalive", (c) => {
	const force = validate(keepaliveForce, c.req.query("force"), "query");
	const query = new URLSearchParams(force === undefined ? {} : { force });
	return forward(c, "/accounts/keepalive", { query, timeoutMs: batchKeepaliveTimeoutMs });
});

musePoolRouter.get("/tasks", (c) => {
	const limit = validate(taskLimit, c.req.query("limit"), "query");
	const query = new URLSearchParams(limit === undefined ? {} : { limit: String(limit) });
	return forward(c, "/tasks", { query });
});
musePoolRouter.delete("/tasks/:tid", (c) =>
	forward(c, `/tasks/${validate(entityId, c.req.param("tid"), "path")}`));
musePoolRouter.post("/tasks/clear", async (c) =>
	forward(c, "/tasks/clear", { body: await readBody(c, clearTasks) }));

// ---------------- Key 管理面（EXP-67，上游 /admin/apikey*） ----------------
// 响应凭证一律掩码形态（api_key_masked，前 4 + **** + 后 4）；原始 Key 不出 muse2api。

musePoolRouter.get("/apikey", async (c) => {
	const payload = await fetchMusePoolApiKey(getMusePoolNode(c.env), { requestId: getOrCreateRequestId(c) }); // EXP-84 H-01 / N-1
	return c.json(payload);
});

// env 管理模式（生产形态）下上游固定 409 → muse_pool_rotate_env_managed（含 .env
// + 六容器一次重建口径）；成功路径仅存在于非 env 部署，响应同样只含掩码凭证。
musePoolRouter.post("/apikey/rotate", async (c) => {
	const payload = await rotateMusePoolApiKey(getMusePoolNode(c.env), { requestId: getOrCreateRequestId(c) }); // EXP-84 H-01 / N-1
	return c.json(payload);
});

// ---------------- 浏览器扩展分发（CESH-110） ----------------
// 需管理员 Cookie 登录态。扩展只拿到 15 分钟短时令牌，MUSE2API_ADMIN_KEY 始终留在 hono-api。

const extensionTokenRequest = z.object({
	origin: z.string().trim().min(1).max(2048).optional(),
}).strict().optional();

musePoolRouter.get("/extension.zip", (c) => {
	let zip: Buffer;
	try {
		zip = buildMuseExtensionZip();
	} catch {
		throw new AppError("扩展安装包缺失，请检查 hono-api assets/muse-cookie-extension 目录", {
			status: 503, code: "muse_pool_extension_assets_missing",
		});
	}
	return new Response(new Uint8Array(zip), {
		status: 200,
		headers: {
			"Content-Type": "application/zip",
			"Content-Disposition": `attachment; filename="${MUSE_EXTENSION_ZIP_FILENAME}"`,
		},
	});
});

musePoolRouter.post("/extension/token", async (c) => {
	const { origin } = (await readBody(c, extensionTokenRequest)) ?? {};
	const { token, expiresAt } = signMuseExtensionToken(c.get("userId") || "", getConfig(c.env).jwtSecret);
	const importUrl = resolveMuseExtensionImportUrl(c, origin);
	return c.json({ token, expiresAt, importUrl, connectCode: buildMuseExtensionConnectCode({ importUrl, token, expiresAt }) });
});
