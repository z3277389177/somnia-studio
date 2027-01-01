import type { PrismaClient } from "../../types";
import { getPrismaClient } from "../../platform/node/prisma";
import { queryAll } from "../../db/db";

export type ApiRequestLogRow = {
	id: string;
	user_id: string | null;
	api_key_id: string | null;
	method: string;
	path: string;
	status: number | null;
	stage: string | null;
	aborted: number;
	started_at: string;
	finished_at: string | null;
	duration_ms: number | null;
	trace_json: string | null;
	created_at: string;
	updated_at: string;
};

export async function ensureApiRequestLogsSchema(db: PrismaClient): Promise<void> {
	void db;
}

function normalizeString(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed ? trimmed : null;
}

function normalizeStatus(value: unknown): number | null {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n)) return null;
	const status = Math.trunc(n);
	if (status < 0 || status > 999) return null;
	return status;
}

const MAX_TRACE_CHARS = 18_000;

// EXP-84 P0-2（R-1）：按主键读的入参防御——trim + 长度上限 128，
// 与 ensureRequestId（trace.ts）生成/复用口径一致；库内所有 ID 均 ≤128。
const MAX_REQUEST_ID_LENGTH = 128;

export async function getApiRequestLogById(
	db: PrismaClient,
	requestId: unknown,
): Promise<ApiRequestLogRow | null> {
	void db;
	const id = normalizeString(requestId);
	if (!id || id.length > MAX_REQUEST_ID_LENGTH) return null;
	return getPrismaClient().api_request_logs.findUnique({ where: { id } });
}

export function stringifyTraceJson(value: unknown): string | null {
	if (value === undefined) return null;
	let json = "";
	try {
		json = JSON.stringify(value);
	} catch {
		try {
			json = JSON.stringify(String(value));
		} catch {
			json = "";
		}
	}
	if (!json) return null;
	if (json.length <= MAX_TRACE_CHARS) return json;
	const preview = json.slice(0, MAX_TRACE_CHARS);
	return JSON.stringify({
		truncated: true,
		originalLength: json.length,
		preview,
	});
}

export async function insertApiRequestLog(
	db: PrismaClient,
	input: {
		id: string;
		userId?: string | null;
		apiKeyId?: string | null;
		method: string;
		path: string;
		status?: number | null;
		stage?: string | null;
		aborted?: boolean;
		startedAt: string;
		finishedAt: string;
		durationMs: number;
		traceJson?: string | null;
		nowIso: string;
	},
): Promise<void> {
	void db;
	const id = normalizeString(input.id);
	if (!id) return;

	const userId = normalizeString(input.userId ?? null);
	const apiKeyId = normalizeString(input.apiKeyId ?? null);
	const method = normalizeString(input.method) || "UNKNOWN";
	const path = normalizeString(input.path) || "/";
	const status = normalizeStatus(input.status ?? null);
	const stage = normalizeString(input.stage ?? null);
	const aborted = input.aborted ? 1 : 0;
	const startedAt = normalizeString(input.startedAt) || input.nowIso;
	const finishedAt = normalizeString(input.finishedAt) || input.nowIso;
	const durationMs =
		typeof input.durationMs === "number" && Number.isFinite(input.durationMs)
			? Math.max(0, Math.round(input.durationMs))
			: null;
	const traceJson = normalizeString(input.traceJson ?? null);
	const nowIso = input.nowIso;

	await getPrismaClient().api_request_logs.create({
		data: {
			id,
			user_id: userId,
			api_key_id: apiKeyId,
			method,
			path,
			status,
			stage,
			aborted,
			started_at: startedAt,
			finished_at: finishedAt,
			duration_ms: durationMs,
			trace_json: traceJson,
			created_at: nowIso,
			updated_at: nowIso,
		},
	});
}

export async function listApiRequestLogs(
	db: PrismaClient,
	input: {
		sinceIso: string;
		limit: number;
		pathPrefix?: string | null;
	},
): Promise<ApiRequestLogRow[]> {
	void db;
	const limit = Math.max(1, Math.min(500, Math.floor(input.limit)));
	const sinceIso = normalizeString(input.sinceIso) || new Date(0).toISOString();
	const pathPrefix = normalizeString(input.pathPrefix ?? null);

	return getPrismaClient().api_request_logs.findMany({
		where: {
			started_at: { gte: sinceIso },
			...(pathPrefix ? { path: { startsWith: pathPrefix } } : {}),
		},
		orderBy: { started_at: "desc" },
		take: limit,
	});
}

// ---------------------------------------------------------------------------
// 多维全景聚合查询（CESH-143）：输入 requestId / public-chat-turn:*（turnId）/ taskId
// 任意一种 ID，自动聚合 api_request_logs、execution_traces、public_chat_turn_runs
// 与 tasks（task_statuses / task_results）。
// ---------------------------------------------------------------------------

const MAX_LOOKUP_QUERY_LENGTH = 256;
const MAX_LOOKUP_KEYS = 8;
const MAX_LOOKUP_ROWS = 20;
const PUBLIC_CHAT_TURN_PREFIX = "public-chat-turn:";

export type TraceLookupMatch = "requestId" | "turnId" | "taskId";

export type TraceLookupAggregate = {
	matchedBy: TraceLookupMatch;
	query: string;
	request: (Omit<ApiRequestLogRow, "trace_json"> & {
		trace: unknown;
		timeline: unknown[];
	}) | null;
	executionTraces: {
		traces: Array<Record<string, unknown>>;
		turnRuns: Array<Record<string, unknown>>;
	};
	tasks: Array<Record<string, unknown>>;
};

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function parseStoredJson(value: unknown): unknown {
	if (value === null || value === undefined) return value ?? null;
	if (typeof value !== "string") return value;
	const trimmed = value.trim();
	if (!trimmed) return null;
	try {
		return JSON.parse(trimmed);
	} catch {
		return value;
	}
}

function collectIdsFromValue(
	value: unknown,
	out: { taskIds: Set<string>; turnIds: Set<string> },
	depth = 0,
): void {
	if (depth > 6 || value === null || value === undefined) return;
	if (Array.isArray(value)) {
		for (const item of value.slice(0, 40)) collectIdsFromValue(item, out, depth + 1);
		return;
	}
	if (typeof value !== "object") return;
	for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
		if (typeof raw === "string") {
			const trimmed = raw.trim();
			if (!trimmed || trimmed.length > 128) continue;
			const normalizedKey = key.replace(/[_-]/g, "").toLowerCase();
			if (normalizedKey === "taskid") out.taskIds.add(trimmed);
			else if (
				normalizedKey === "turnid" ||
				normalizedKey === "publicturnid" ||
				normalizedKey === "roottraceid" ||
				normalizedKey === "rootrequestid"
			) {
				out.turnIds.add(trimmed);
			}
			continue;
		}
		if (raw && typeof raw === "object") collectIdsFromValue(raw, out, depth + 1);
	}
}

function collectRelatedIds(trace: Record<string, unknown> | null): { taskIds: string[]; turnIds: string[] } {
	const out = { taskIds: new Set<string>(), turnIds: new Set<string>() };
	if (!trace) return { taskIds: [], turnIds: [] };
	const events = Array.isArray(trace.events) ? trace.events : [];
	for (const event of events) {
		const meta = asRecord(asRecord(event)?.meta);
		if (meta) collectIdsFromValue(meta, out);
	}
	collectIdsFromValue(trace, out, 0);
	return {
		taskIds: Array.from(out.taskIds).slice(0, MAX_LOOKUP_KEYS),
		turnIds: Array.from(out.turnIds).slice(0, MAX_LOOKUP_KEYS),
	};
}

function normalizeBigIntScalar(value: unknown): unknown {
	return typeof value === "bigint" ? Number(value) : value;
}

function formatExecutionTrace(row: Record<string, unknown>): Record<string, unknown> {
	const { decision_log_json, tool_calls_json, meta_json, next_event_seq, ...rest } = row;
	const out: Record<string, unknown> = { ...rest };
	out.next_event_seq = normalizeBigIntScalar(next_event_seq ?? null);
	out.decisionLog = parseStoredJson(decision_log_json);
	out.toolCalls = parseStoredJson(tool_calls_json);
	out.meta = parseStoredJson(meta_json);
	return out;
}

function formatTurnRun(row: Record<string, unknown>): Record<string, unknown> {
	const {
		turn_verdict_reasons_json,
		agent_decision_json,
		tool_status_summary_json,
		diagnostic_flags_json,
		canvas_plan_json,
		...rest
	} = row;
	return {
		...rest,
		turnVerdictReasons: parseStoredJson(turn_verdict_reasons_json),
		turnVerdictReasonsRaw: turn_verdict_reasons_json ?? null,
		agentDecision: parseStoredJson(agent_decision_json),
		toolStatusSummary: parseStoredJson(tool_status_summary_json),
		diagnosticFlags: parseStoredJson(diagnostic_flags_json),
		canvasPlan: parseStoredJson(canvas_plan_json),
	};
}

function uniqueKeys(keys: unknown[]): string[] {
	const out: string[] = [];
	for (const key of keys) {
		if (typeof key !== "string") continue;
		const trimmed = key.trim();
		if (!trimmed || trimmed.length > MAX_LOOKUP_QUERY_LENGTH) continue;
		if (!out.includes(trimmed)) out.push(trimmed);
		if (out.length >= MAX_LOOKUP_KEYS) break;
	}
	return out;
}

async function findRequestLogByKey(
	client: ReturnType<typeof getPrismaClient>,
	query: string,
): Promise<{ row: ApiRequestLogRow | null; matchedById: boolean }> {
	const byId = await client.api_request_logs.findUnique({ where: { id: query } });
	if (byId) return { row: byId, matchedById: true };
	if (!query) return { row: null, matchedById: false };
	const byTrace = await client.api_request_logs.findMany({
		where: { trace_json: { contains: query } },
		orderBy: { started_at: "desc" },
		take: 5,
	});
	return { row: byTrace[0] ?? null, matchedById: false };
}

async function findExecutionTracesByKeys(
	client: ReturnType<typeof getPrismaClient>,
	keys: string[],
): Promise<Array<Record<string, unknown>>> {
	if (!keys.length) return [];
	const rows = await client.execution_traces.findMany({
		where: {
			OR: [
				{ id: { in: keys } },
				{ root_trace_id: { in: keys } },
				{ logical_task_id: { in: keys } },
				{ task_id: { in: keys } },
			],
		},
		orderBy: { started_at: "desc" },
		take: MAX_LOOKUP_ROWS,
	});
	return rows.map((row) => formatExecutionTrace(row as unknown as Record<string, unknown>));
}

async function findTurnRunsByKeys(db: PrismaClient, keys: string[]): Promise<Array<Record<string, unknown>>> {
	if (!keys.length) return [];
	const placeholders = keys.map(() => "?").join(", ");
	try {
		const rows = await queryAll<Record<string, unknown>>(
			db,
			`SELECT * FROM public_chat_turn_runs
       WHERE request_id IN (${placeholders}) OR id IN (${placeholders})
       ORDER BY created_at DESC
       LIMIT ?`,
			[...keys, ...keys, MAX_LOOKUP_ROWS],
		);
		return rows.map(formatTurnRun);
	} catch {
		// 表可能尚未在全新环境创建；聚合查询降级为空列表而不是整体失败。
		return [];
	}
}

async function findTasksByKeys(
	client: ReturnType<typeof getPrismaClient>,
	keys: string[],
): Promise<Array<Record<string, unknown>>> {
	if (!keys.length) return [];
	const [statuses, results] = await Promise.all([
		client.task_statuses.findMany({
			where: { task_id: { in: keys } },
			orderBy: { updated_at: "desc" },
			take: MAX_LOOKUP_ROWS,
		}),
		client.task_results.findMany({
			where: { task_id: { in: keys } },
			orderBy: { updated_at: "desc" },
			take: MAX_LOOKUP_ROWS,
		}),
	]);
	const fromStatuses = statuses.map((row) => ({
		source: "task_statuses",
		id: row.id,
		task_id: row.task_id,
		provider: row.provider,
		user_id: row.user_id,
		status: row.status,
		data: parseStoredJson(row.data),
		created_at: row.created_at,
		updated_at: row.updated_at,
		completed_at: row.completed_at ?? null,
	}));
	const fromResults = results.map((row) => ({
		source: "task_results",
		task_id: row.task_id,
		vendor: row.vendor,
		kind: row.kind,
		user_id: row.user_id,
		status: row.status,
		result: parseStoredJson(row.result),
		created_at: row.created_at,
		updated_at: row.updated_at,
		completed_at: row.completed_at ?? null,
	}));
	return [...fromStatuses, ...fromResults];
}

function parseRequestTrace(row: ApiRequestLogRow | null): Record<string, unknown> | null {
	if (!row) return null;
	if (typeof row.trace_json !== "string" || !row.trace_json.trim()) return null;
	const parsed = parseStoredJson(row.trace_json);
	return asRecord(parsed);
}

export async function lookupTraceAggregate(
	db: PrismaClient,
	input: unknown,
): Promise<TraceLookupAggregate | null> {
	const query = normalizeString(input);
	if (!query || query.length > MAX_LOOKUP_QUERY_LENGTH) return null;
	const client = getPrismaClient();

	const { row: requestRow, matchedById } = await findRequestLogByKey(client, query);
	const initialTrace = parseRequestTrace(requestRow);
	const related = collectRelatedIds(initialTrace);

	const keys = uniqueKeys([query, ...related.turnIds, ...related.taskIds]);
	const traces = await findExecutionTracesByKeys(client, keys);
	const turnRuns = await findTurnRunsByKeys(db, keys);

	// 执行 trace 里也可能带 task_id / logical_task_id：继续把命中 trace 的任务 id 并进来。
	const extraTaskIds: string[] = [];
	for (const trace of traces) {
		for (const field of [trace.task_id, trace.logical_task_id]) {
			if (typeof field === "string" && field.trim() && !keys.includes(field.trim())) {
				extraTaskIds.push(field.trim());
			}
		}
	}
	const taskKeys = uniqueKeys([...extraTaskIds, query, ...related.taskIds]);
	const tasks = await findTasksByKeys(client, taskKeys);

	const hasAny =
		Boolean(requestRow) || traces.length > 0 || turnRuns.length > 0 || tasks.length > 0;
	if (!hasAny) return null;

	let matchedBy: TraceLookupMatch;
	if (matchedById) matchedBy = "requestId";
	else if (query.startsWith(PUBLIC_CHAT_TURN_PREFIX) || turnRuns.length > 0) matchedBy = "turnId";
	else if (tasks.length > 0 || traces.some((trace) => trace.task_id === query)) matchedBy = "taskId";
	else matchedBy = query.startsWith(PUBLIC_CHAT_TURN_PREFIX) ? "turnId" : "taskId";

	let request: TraceLookupAggregate["request"] = null;
	if (requestRow) {
		const { trace_json: _traceJson, ...rest } = requestRow;
		const trace = initialTrace;
		request = {
			...rest,
			trace,
			timeline: Array.isArray(trace?.events) ? trace.events : [],
		};
	}

	return {
		matchedBy,
		query,
		request,
		executionTraces: { traces, turnRuns },
		tasks,
	};
}
