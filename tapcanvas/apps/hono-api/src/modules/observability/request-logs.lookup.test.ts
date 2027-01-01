import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../../types";

// ---------------------------------------------------------------------------
// CESH-143：GET /admin/request-logs/lookup 多维全景聚合查询单测。
// 覆盖：按 requestId / turnId / taskId 命中并聚合 request + executionTraces
// （execution_traces / public_chat_turn_runs）+ tasks；关联 ID 由 trace 事件展开；
// 未命中 404 / 缺参数 400 / 超长 400 / 非 admin 403。
// ---------------------------------------------------------------------------

const authState = vi.hoisted(() => ({ role: "admin" as string | null }));
const prisma = vi.hoisted(() => ({
	api_request_logs: { findUnique: vi.fn(), findMany: vi.fn() },
	execution_traces: { findMany: vi.fn() },
	task_statuses: { findMany: vi.fn() },
	task_results: { findMany: vi.fn() },
}));
const rawQuery = vi.hoisted(() => vi.fn());

vi.mock("../../middleware/auth", () => ({
	authMiddleware: async (
		c: { json: (body: unknown, status?: number) => Response; set: (key: string, value: unknown) => void },
		next: () => Promise<void>,
	) => {
		if (!authState.role) return c.json({ error: "Unauthorized" }, 401);
		c.set("auth", { sub: "adm_1", login: "adm_1", role: authState.role, hasPassword: true });
		await next();
	},
}));

vi.mock("../../platform/node/prisma", () => ({
	getPrismaClient: () => prisma,
}));

import { requestLogsAdminRouter } from "./request-logs.routes";

function makeApp() {
	const app = new Hono<AppEnv>();
	app.route("/admin/request-logs", requestLogsAdminRouter);
	return app;
}

async function req(path: string): Promise<Response> {
	return await makeApp().fetch(new Request(`http://localhost${path}`), {
		DB: { $queryRawUnsafe: rawQuery },
	} as unknown as AppEnv["Bindings"]);
}

const REQUEST_ROW = {
	id: "fe_req_1",
	user_id: "usr_1",
	api_key_id: null,
	method: "POST",
	path: "/public/agents/chat",
	status: 500,
	stage: "task:run:error",
	aborted: 0,
	started_at: "2027-01-01T08:00:00.000Z",
	finished_at: "2027-01-01T08:00:12.000Z",
	duration_ms: 12000,
	trace_json: JSON.stringify({
		stage: "task:run:error",
		events: [
			{ atMs: 0, stage: "request:start" },
			{
				atMs: 400,
				stage: "outbound:call",
				meta: { service: "muse2api", taskId: "task_abc", turnId: "public-chat-turn:turn1" },
			},
			{
				atMs: 12000,
				stage: "request:error",
				meta: { code: "internal_error", message: "boom", status: 500 },
			},
		],
		error: { code: "internal_error", message: "boom", status: 500 },
	}),
	created_at: "2027-01-01T08:00:12.001Z",
	updated_at: "2027-01-01T08:00:12.001Z",
};

const EXECUTION_TRACE_ROW = {
	id: "public-chat-turn:turn1",
	user_id: "usr_1",
	scope_type: "project",
	scope_id: "proj_1",
	task_id: "task_abc",
	request_kind: "chat",
	input_summary: "画一张图",
	decision_log_json: JSON.stringify([{ action: "tool" }]),
	tool_calls_json: JSON.stringify([{ name: "tapcanvas_flow_patch", status: "succeeded" }]),
	meta_json: JSON.stringify({ modelKey: "muse-spark" }),
	result_summary: null,
	error_code: null,
	error_detail: null,
	created_at: "2027-01-01T08:00:01.000Z",
	status: "succeeded",
	session_key: "sess_1",
	workflow_key: "canvas",
	started_at: "2027-01-01T08:00:01.000Z",
	updated_at: "2027-01-01T08:00:10.000Z",
	finished_at: "2027-01-01T08:00:10.000Z",
	next_event_seq: 5n,
	logical_task_id: "public-chat-turn:turn1",
	root_trace_id: "public-chat-turn:turn1",
	parent_trace_id: null,
	physical_run_id: null,
	workflow_run_id: null,
};

const TURN_RUN_ROW = {
	id: "public-chat-turn-run:hash1",
	user_id: "usr_1",
	session_id: "sess_uuid_1",
	request_id: "public-chat-turn:turn1",
	session_key: "sess_1",
	project_id: "proj_1",
	book_id: null,
	chapter_id: null,
	label: null,
	workflow_key: "canvas",
	request_kind: "chat",
	user_message_id: "m1",
	assistant_message_id: "m2",
	output_mode: "canvas",
	turn_verdict: "partial",
	turn_verdict_reasons_json: JSON.stringify(["tool_failed"]),
	run_outcome: "hold",
	agent_decision_json: null,
	tool_status_summary_json: JSON.stringify({ runMs: 9000 }),
	diagnostic_flags_json: JSON.stringify(["canvas_write"]),
	canvas_plan_json: null,
	asset_count: 1,
	canvas_write: 1,
	run_ms: 9000,
	created_at: "2027-01-01T08:00:11.000Z",
};

const TASK_STATUS_ROW = {
	id: "ts_1",
	task_id: "task_abc",
	provider: "muse_pool",
	user_id: "usr_1",
	status: "failed",
	data: JSON.stringify({ job: { kind: "text_to_image" } }),
	created_at: "2027-01-01T08:00:02.000Z",
	updated_at: "2027-01-01T08:00:09.000Z",
	completed_at: "2027-01-01T08:00:09.000Z",
};

const TASK_RESULT_ROW = {
	user_id: "usr_1",
	task_id: "task_abc",
	vendor: "muse_pool",
	kind: "text_to_image",
	status: "failed",
	result: JSON.stringify({ raw: { error: "upstream 502" } }),
	created_at: "2027-01-01T08:00:02.000Z",
	updated_at: "2027-01-01T08:00:09.000Z",
	completed_at: "2027-01-01T08:00:09.000Z",
	chapter_id: null,
	node_id: null,
};

describe("GET /admin/request-logs/lookup（CESH-143）", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		authState.role = "admin";
		prisma.api_request_logs.findUnique.mockResolvedValue(null);
		prisma.api_request_logs.findMany.mockResolvedValue([]);
		prisma.execution_traces.findMany.mockResolvedValue([]);
		prisma.task_statuses.findMany.mockResolvedValue([]);
		prisma.task_results.findMany.mockResolvedValue([]);
		rawQuery.mockResolvedValue([]);
	});

	it("按 requestId 命中：trace 内 taskId/turnId 继续展开执行 trace、turn run 与任务", async () => {
		prisma.api_request_logs.findUnique.mockResolvedValue(REQUEST_ROW);
		prisma.execution_traces.findMany.mockResolvedValue([EXECUTION_TRACE_ROW]);
		prisma.task_statuses.findMany.mockResolvedValue([TASK_STATUS_ROW]);
		prisma.task_results.findMany.mockResolvedValue([TASK_RESULT_ROW]);
		rawQuery.mockResolvedValue([TURN_RUN_ROW]);

		const res = await req("/admin/request-logs/lookup?q=fe_req_1");
		expect(res.status).toBe(200);
		const body = await res.json();

		expect(body.matchedBy).toBe("requestId");
		expect(body.query).toBe("fe_req_1");
		expect(body.request.id).toBe("fe_req_1");
		expect(body.request.status).toBe(500);
		expect(body.request.trace.error.message).toBe("boom");
		expect(Array.isArray(body.request.timeline)).toBe(true);
		expect(body.request.timeline).toHaveLength(3);
		expect(body.request.trace_json).toBeUndefined();

		// 聚合 keys 由 trace 事件里的 taskId / turnId 展开而来
		const traceWhere = prisma.execution_traces.findMany.mock.calls[0][0].where.OR;
		const ids = traceWhere.flatMap((clause: Record<string, { in: string[] }>) => Object.values(clause)[0].in);
		expect(ids).toEqual(expect.arrayContaining(["fe_req_1", "task_abc", "public-chat-turn:turn1"]));

		const sql = rawQuery.mock.calls[0][0] as string;
		expect(sql).toContain("public_chat_turn_runs");
		const bindings = rawQuery.mock.calls[0].slice(1);
		expect(bindings).toEqual(expect.arrayContaining(["public-chat-turn:turn1", "task_abc"]));

		const trace = body.executionTraces.traces[0];
		expect(trace.id).toBe("public-chat-turn:turn1");
		expect(trace.next_event_seq).toBe(5);
		expect(trace.toolCalls).toEqual([{ name: "tapcanvas_flow_patch", status: "succeeded" }]);
		expect(trace.meta).toEqual({ modelKey: "muse-spark" });

		const turnRun = body.executionTraces.turnRuns[0];
		expect(turnRun.turn_verdict).toBe("partial");
		expect(turnRun.run_outcome).toBe("hold");
		expect(turnRun.turnVerdictReasons).toEqual(["tool_failed"]);
		expect(turnRun.toolStatusSummary).toEqual({ runMs: 9000 });

		expect(body.tasks).toHaveLength(2);
		expect(body.tasks).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ source: "task_statuses", task_id: "task_abc", status: "failed" }),
				expect.objectContaining({ source: "task_results", task_id: "task_abc", kind: "text_to_image" }),
			]),
		);
		const statusTask = body.tasks.find((t: any) => t.source === "task_statuses");
		expect(statusTask.data).toEqual({ job: { kind: "text_to_image" } });
	});

	it("按 turnId（public-chat-turn:*）命中：通过 trace_json 反查请求并聚合 turn run", async () => {
		prisma.api_request_logs.findMany.mockResolvedValue([REQUEST_ROW]);
		prisma.execution_traces.findMany.mockResolvedValue([EXECUTION_TRACE_ROW]);
		rawQuery.mockResolvedValue([TURN_RUN_ROW]);

		const res = await req(`/admin/request-logs/lookup?q=${encodeURIComponent("public-chat-turn:turn1")}`);
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.matchedBy).toBe("turnId");
		expect(body.request.id).toBe("fe_req_1");
		expect(prisma.api_request_logs.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { trace_json: { contains: "public-chat-turn:turn1" } },
			}),
		);
		expect(body.executionTraces.turnRuns[0].request_id).toBe("public-chat-turn:turn1");
	});

	it("按 taskId 命中：返回任务与关联执行 trace", async () => {
		prisma.execution_traces.findMany.mockResolvedValue([EXECUTION_TRACE_ROW]);
		prisma.task_statuses.findMany.mockResolvedValue([TASK_STATUS_ROW]);

		const res = await req("/admin/request-logs/lookup?q=task_abc");
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.matchedBy).toBe("taskId");
		expect(body.request).toBeNull();
		expect(body.executionTraces.traces[0].task_id).toBe("task_abc");
		expect(body.tasks).toEqual([
			expect.objectContaining({ source: "task_statuses", task_id: "task_abc" }),
		]);
	});

	it("全部未命中 → 404 固定文案", async () => {
		const res = await req("/admin/request-logs/lookup?q=nothing_here");
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({
			error: "not_found",
			message: "未找到与该 ID 关联的任何追踪记录（支持 requestId / public-chat-turn:* / taskId）",
		});
	});

	it("缺查询参数 → 400；超长查询 → 400", async () => {
		const missing = await req("/admin/request-logs/lookup");
		expect(missing.status).toBe(400);
		const tooLong = await req(`/admin/request-logs/lookup?q=${"a".repeat(257)}`);
		expect(tooLong.status).toBe(400);
		expect(prisma.api_request_logs.findUnique).not.toHaveBeenCalled();
	});

	it("支持 requestId / turnId / taskId 独立查询参数", async () => {
		prisma.task_statuses.findMany.mockResolvedValue([TASK_STATUS_ROW]);
		const res = await req("/admin/request-logs/lookup?taskId=task_abc");
		expect(res.status).toBe(200);
		expect((await res.json()).matchedBy).toBe("taskId");
	});

	it("非 admin → 403，不触达数据面", async () => {
		authState.role = "user";
		const res = await req("/admin/request-logs/lookup?q=fe_req_1");
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ error: "Forbidden" });
		expect(prisma.api_request_logs.findUnique).not.toHaveBeenCalled();
	});

	it("兼容旧路由：GET /admin/request-logs/:requestId 行为不变", async () => {
		prisma.api_request_logs.findUnique.mockResolvedValue(REQUEST_ROW);
		const res = await req("/admin/request-logs/fe_req_1");
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.requestLog.id).toBe("fe_req_1");
		expect(body.requestLog.trace.error.message).toBe("boom");
	});
});
