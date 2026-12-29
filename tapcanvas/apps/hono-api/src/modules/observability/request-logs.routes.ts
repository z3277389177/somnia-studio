import { Hono } from "hono";
import type { AppContext, AppEnv } from "../../types";
import { authMiddleware } from "../../middleware/auth";
import { getApiRequestLogById } from "./request-logs.repo";

// ---------------------------------------------------------------------------
// EXP-84 P0-2 / OBS-01：按 requestId 检索落库请求记录（只读）。
// 鉴权语义与 GET /stats/requests 完全等效：authMiddleware + 路由内 isAdmin
// （非 admin 一律 403 { error: "Forbidden" }，契约精化 R-3）。
// 404 形态（契约精化 R-1）：未命中 / 路径参数 trim 后为空或超 128 一律
// { error: "not_found", message: "该 requestId 无落库记录（仅慢/中止请求落库）" }。
// 覆盖面语义（诚实空态）：api_request_logs 仅落库慢（默认 ≥30s，
// REQUEST_TRACE_SLOW_MS 可配）或客户端中止的请求——普通请求还原走
// 服务端 stdout JSON 日志按 ID grep。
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
