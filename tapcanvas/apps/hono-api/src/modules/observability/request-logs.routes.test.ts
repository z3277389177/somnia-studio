import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../../types";

// ---------------------------------------------------------------------------
// EXP-84 P0-2 / OBS-01：GET /admin/request-logs/:requestId 单元测试。
// 覆盖：admin 200 整行 snake_case + trace 解析 / 非 admin 403 / 未认证 401 /
// 未命中 404 固定文案 / R-1 参数防御（超 128、全空格段 → 404 不查库）/
// R-2 trace 截断包装对象原样返回 / trace_json 非法 JSON → trace=null。
// ---------------------------------------------------------------------------

const authState = vi.hoisted(() => ({ role: "admin" as string | null }));

vi.mock("../../middleware/auth", () => ({
	authMiddleware: async (c: {
		json: (body: unknown, status?: number) => Response;
		set: (key: string, value: unknown) => void;
	}, next: () => Promise<void>) => {
		if (!authState.role) {
			return c.json({ error: "Unauthorized" }, 401);
		}
		c.set("auth", { sub: "usr_x", login: "usr_x", role: authState.role, hasPassword: true });
		await next();
	},
}));

const findUnique = vi.hoisted(() => vi.fn());

vi.mock("../../platform/node/prisma", () => ({
	getPrismaClient: () => ({
		api_request_logs: { findUnique },
	}),
}));

import { requestLogsAdminRouter } from "./request-logs.routes";

function makeApp() {
	const app = new Hono<AppEnv>();
	app.route("/admin/request-logs", requestLogsAdminRouter);
	return app;
}

// 生产调用方传 c.env.DB（惯例同 requestTrace.ts / stats.routes.ts）；单测经
// fetch 第二参注入最小 env，避免裸 request() 下 c.env 为 undefined。
async function req(path: string): Promise<Response> {
	return await makeApp().fetch(new Request(`http://localhost${path}`), { DB: {} } as unknown as AppEnv["Bindings"]);
}

const VALID_ROW = {
	id: "fe_0d3f",
	user_id: "usr_1",
	api_key_id: null,
	method: "POST",
	path: "/v1/images/generations",
	status: 200,
	stage: "task:submit",
	aborted: 0,
	started_at: "2026-12-27T08:00:00.000Z",
	finished_at: "2026-12-27T08:00:31.200Z",
	duration_ms: 31200,
	trace_json: JSON.stringify({
		stage: "task:submit",
		events: [{ atMs: 0, stage: "request:start" }],
	}),
	created_at: "2026-12-27T08:00:31.201Z",
	updated_at: "2026-12-27T08:00:31.201Z",
};

describe("GET /admin/request-logs/:requestId（OBS-01）", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		authState.role = "admin";
	});

	it("admin 命中 → 200：整行 snake_case 原始字段 + trace 解析对象，trace_json 不外露", async () => {
		findUnique.mockResolvedValue(VALID_ROW);
		const res = await req("/admin/request-logs/fe_0d3f");
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(findUnique).toHaveBeenCalledWith({ where: { id: "fe_0d3f" } });

		const log = body.requestLog;
		expect(log.id).toBe("fe_0d3f");
		// snake_case 原始字段逐一在场（契约字段表）
		for (const key of [
			"id", "user_id", "api_key_id", "method", "path", "status", "stage",
			"aborted", "started_at", "finished_at", "duration_ms", "created_at", "updated_at",
		]) {
			expect(log).toHaveProperty(key);
		}
		// camelCase 不出现（与 /stats/requests 的 camelCase 映射形态为有意差异）
		expect(log).not.toHaveProperty("userId");
		expect(log).not.toHaveProperty("startedAt");
		expect(log).not.toHaveProperty("traceJson");
		expect(log.aborted).toBe(0); // 0|1 整型，非布尔
		expect(log.trace).toEqual({
			stage: "task:submit",
			events: [{ atMs: 0, stage: "request:start" }],
		});
	});

	it("非 admin → 403 { error: Forbidden }，且不触达数据面（不泄露存在性）", async () => {
		authState.role = "user";
		const res = await req("/admin/request-logs/fe_0d3f");
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ error: "Forbidden" });
		expect(findUnique).not.toHaveBeenCalled();
	});

	it("未认证 → 401 { error: Unauthorized }", async () => {
		authState.role = null;
		const res = await req("/admin/request-logs/fe_0d3f");
		expect(res.status).toBe(401);
		expect(await res.json()).toEqual({ error: "Unauthorized" });
		expect(findUnique).not.toHaveBeenCalled();
	});

	it("主键未命中 → 404 固定文案（恰 error + message 两键）", async () => {
		findUnique.mockResolvedValue(null);
		const res = await req("/admin/request-logs/fe_missing");
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({
			error: "not_found",
			message: "该 requestId 无落库记录（仅慢/中止请求落库）",
		});
	});

	it("R-1：路径段超 128 → 直接 404，不静默截断查询（不触达数据面）", async () => {
		const res = await req(`/admin/request-logs/${"a".repeat(129)}`);
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({
			error: "not_found",
			message: "该 requestId 无落库记录（仅慢/中止请求落库）",
		});
		expect(findUnique).not.toHaveBeenCalled();
	});

	it("R-1：恰 128 字符边界 → 正常查询（对照用例）", async () => {
		findUnique.mockResolvedValue(null);
		const id = "a".repeat(128);
		const res = await req(`/admin/request-logs/${id}`);
		expect(res.status).toBe(404);
		expect(findUnique).toHaveBeenCalledWith({ where: { id } });
	});

	it("R-1：全空格路径段（解码后 trim 为空）→ 404 不查库", async () => {
		const res = await req("/admin/request-logs/%20%20");
		expect(res.status).toBe(404);
		expect(findUnique).not.toHaveBeenCalled();
	});

	it("R-2：trace_json 为截断包装对象 → 原样解析返回，truncated 判据可用", async () => {
		const truncated = { truncated: true, originalLength: 20000, preview: "x".repeat(18000) };
		findUnique.mockResolvedValue({ ...VALID_ROW, trace_json: JSON.stringify(truncated) });
		const res = await req("/admin/request-logs/fe_0d3f");
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.requestLog.trace).toEqual(truncated);
		expect(body.requestLog.trace.truncated).toBe(true);
	});

	it("trace_json 非法 JSON → trace=null（不 500，与既有容错口径一致）", async () => {
		findUnique.mockResolvedValue({ ...VALID_ROW, trace_json: "{not-valid-json" });
		const res = await req("/admin/request-logs/fe_0d3f");
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.requestLog.trace).toBeNull();
	});

	it("trace_json 为空 → trace=null", async () => {
		findUnique.mockResolvedValue({ ...VALID_ROW, trace_json: null });
		const res = await req("/admin/request-logs/fe_0d3f");
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.requestLog.trace).toBeNull();
	});
});
