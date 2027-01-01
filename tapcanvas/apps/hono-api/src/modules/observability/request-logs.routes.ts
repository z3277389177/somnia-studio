import { Hono } from "hono";
import type { AppContext, AppEnv } from "../../types";
import { authMiddleware } from "../../middleware/auth";
import { getApiRequestLogById, lookupTraceAggregate } from "./request-logs.repo";

// ---------------------------------------------------------------------------
// EXP-84 P0-2 / OBS-01：按 requestId 检索落库请求记录（只读）。
// 鉴权语义与 GET /stats/requests 完全等效：authMiddleware + 路由内 isAdmin
// （非 admin 一律 403 { error: "Forbidden" }，契约精化 R-3）。
// 404 形态（契约精化 R-1）：未命中 / 路径参数 trim 后为空或超 128 一律
// { error: "not_found", message: "该 requestId 无落库记录（仅慢/中止请求落库）" }。
// 覆盖面语义（CESH-143 起）：api_request_logs 落库慢（默认 ≥30s，
// REQUEST_TRACE_SLOW_MS 可配）/ 客户端中止 / 4xx / 5xx / 关键业务写请求；
// 普通 200 读仍还原走服务端 stdout JSON 日志按 ID grep。
// 多维聚合反查见本文件 /lookup：GET /admin/request-logs/lookup?q=<id>。
// ---------------------------------------------------------------------------

export const requestLogsAdminRouter = new Hono<AppEnv>();

requestLogsAdminRouter.use("*", authMiddleware);

function isAdmin(c: AppContext): boolean {
	const auth = c.get("auth");
	return Boolean(auth && typeof auth === "object" && "role" in auth && auth.role === "admin");
}

const NOT_FOUND_BODY = {
	error: "not_found",
	message: "该 requestId 无落库记录（仅慢/中止请求落库）",
};

const LOOKUP_NOT_FOUND_BODY = {
	error: "not_found",
	message: "未找到与该 ID 关联的任何追踪记录（支持 requestId / public-chat-turn:* / taskId）",
};

// 多维全景还原：?q=<requestId | public-chat-turn:<hash> | taskId>
// 返回 { matchedBy, query, request, executionTraces: { traces, turnRuns }, tasks }。
// 必须注册在 /:requestId 之前，避免 "lookup" 被当作 requestId。
requestLogsAdminRouter.get("/lookup", async (c) => {
	if (!isAdmin(c)) return c.json({ error: "Forbidden" }, 403);

	const query = (
		c.req.query("q") ||
		c.req.query("requestId") ||
		c.req.query("turnId") ||
		c.req.query("taskId") ||
		c.req.query("id") ||
		""
	).trim();
	if (!query) {
		return c.json(
			{ error: "bad_request", message: "缺少查询参数 q（支持 requestId / public-chat-turn:* / taskId）" },
			400,
		);
	}
	if (query.length > 256) {
		return c.json({ error: "invalid_query", message: "查询 ID 过长（上限 256）" }, 400);
	}

	const aggregate = await lookupTraceAggregate(c.env.DB, query);
	if (!aggregate) return c.json(LOOKUP_NOT_FOUND_BODY, 404);
	return c.json(aggregate);
});

requestLogsAdminRouter.get("/:requestId", async (c) => {
	if (!isAdmin(c)) return c.json({ error: "Forbidden" }, 403);

	// R-1：取路由解码后的路径段 → trim；trim 后为空或 >128 → 直接按未命中处理
	// （不静默截断查询——库内 ID 均 ≤128，超长入参必然无记录，截断反而可能
	// 误命中前缀相同的另一条记录）。
	const raw = c.req.param("requestId") ?? "";
	const requestId = raw.trim();
	if (!requestId || requestId.length > 128) {
		return c.json(NOT_FOUND_BODY, 404);
	}

	const row = await getApiRequestLogById(c.env.DB, requestId);
	if (!row) return c.json(NOT_FOUND_BODY, 404);

	let trace: unknown = null;
	if (typeof row.trace_json === "string" && row.trace_json.trim()) {
		try {
			trace = JSON.parse(row.trace_json);
		} catch {
			// trace_json 非法 JSON → trace=null（与 /stats/requests 既有容错口径一致）
			trace = null;
		}
	}

	const { trace_json: _traceJson, ...rowFields } = row;
	return c.json({ requestLog: { ...rowFields, trace } });
});
