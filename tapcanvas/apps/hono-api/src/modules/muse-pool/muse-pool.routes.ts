import { Hono } from "hono";
import type { z } from "zod";
import { resolveAuth, tryGetUserDbAuthState } from "../../middleware/auth";
import { AppError } from "../../middleware/error";
import type { AppContext, AppEnv } from "../../types";
import {
	clearTasks, entityId, importAccounts, keepaliveForce, patchAccount, proxyTest,
	queueSettings, taskLimit, updateCookies,
} from "./muse-pool.schemas";
import { fetchMusePoolApiKey, getMusePoolNode, requestMusePool, rotateMusePoolApiKey } from "./muse-pool.service";
import { getOrCreateRequestId } from "../../httpDebugLog"; // EXP-84 H-01 / N-1

export const MUSE_POOL_PROXY_PATH = "/admin/muse-pool";
export const musePoolRouter = new Hono<AppEnv>();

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
