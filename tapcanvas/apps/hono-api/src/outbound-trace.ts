import { currentTraceRequestId, getRequestTraceContext, recordTraceEvent } from "./trace-context";
import { redactTraceText, summarizeErrorForTrace } from "./trace";

// ---------------------------------------------------------------------------
// 出站 HTTP 调用追踪：agents-bridge / muse2api / ZPAY / Resend / 资产存储共用。
// - 自动透传 X-Request-Id（已有头不覆盖；无请求上下文且无显式 requestId 时原样放行）
// - 把脱敏后的目标服务 / 路径（不含 query 与用户信息）/ 方法 / 状态码 / 耗时 /
//   错误摘要 / 下游 taskId、turnId 挂进当前请求的 trace events：
//   成功 → outbound:call；HTTP >= 400 或网络异常 → outbound:error。
// 未处于请求追踪上下文（后台 worker 等）时只保留透传头，不产生事件。
// ---------------------------------------------------------------------------

export type OutboundService = "agents-bridge" | "muse2api" | "zpay" | "resend" | "asset-storage";

export type OutboundIds = {
	taskId?: string | null;
	turnId?: string | null;
};

export type TracedFetchOptions = {
	requestId?: string | null;
	fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
	ids?: OutboundIds;
};

const TASK_ID_KEYS = ["taskId", "task_id"];
const TURN_ID_KEYS = ["turnId", "turn_id", "publicTurnId", "public_turn_id", "rootRequestId", "root_request_id"];

function readUrl(input: RequestInfo | URL): string {
	try {
		if (typeof input === "string") return input;
		if (input instanceof URL) return input.toString();
		if (typeof Request !== "undefined" && input instanceof Request) return input.url;
		return String(input);
	} catch {
		return "";
	}
}

// 只保留 origin + pathname：去掉 query（ZPAY key 在 query 里）、hash 与 URL 内嵌凭证。
export function redactOutboundTarget(input: RequestInfo | URL): string {
	const raw = readUrl(input);
	try {
		const url = new URL(raw);
		url.username = "";
		url.password = "";
		url.search = "";
		url.hash = "";
		return `${url.origin}${url.pathname}`;
	} catch {
		return raw.replace(/[?#].*$/, "").slice(0, 300) || "/";
	}
}

function injectRequestIdHeader(input: RequestInfo | URL, init: RequestInit | undefined, requestId: string): RequestInit {
	const base: RequestInit = init ?? {};
	const currentHeaders = base.headers;
	const probe = new Headers(
		currentHeaders ?? (typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined),
	);
	if (probe.has("x-request-id")) return base;
	if (currentHeaders instanceof Headers) {
		const next = new Headers(currentHeaders);
		next.set("x-request-id", requestId);
		return { ...base, headers: next };
	}
	if (Array.isArray(currentHeaders)) {
		return { ...base, headers: [...currentHeaders, ["x-request-id", requestId] as [string, string]] };
	}
	if (currentHeaders && typeof currentHeaders === "object") {
		return { ...base, headers: { ...(currentHeaders as Record<string, string>), "x-request-id": requestId } };
	}
	if (currentHeaders === undefined && typeof Request !== "undefined" && input instanceof Request) {
		const next = new Headers(input.headers);
		next.set("x-request-id", requestId);
		return { ...base, headers: next };
	}
	return { ...base, headers: { "x-request-id": requestId } };
}

function readIdCandidate(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed && trimmed.length <= 128 ? trimmed : null;
}

function extractIdsFromRecord(record: Record<string, unknown>): OutboundIds {
	const out: OutboundIds = {};
	const visit = (obj: Record<string, unknown>) => {
		for (const key of TASK_ID_KEYS) {
			const id = readIdCandidate(obj[key]);
			if (id && !out.taskId) out.taskId = id;
		}
		for (const key of TURN_ID_KEYS) {
			const id = readIdCandidate(obj[key]);
			if (id && !out.turnId) out.turnId = id;
		}
	};
	visit(record);
	const extras = record.extras;
	if (extras && typeof extras === "object" && !Array.isArray(extras)) {
		visit(extras as Record<string, unknown>);
	}
	return out;
}

function extractIdsFromBody(body: BodyInit | null | undefined): OutboundIds {
	if (typeof body !== "string" || !body || body.length > 200_000) return {};
	try {
		const parsed: unknown = JSON.parse(body);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
		return extractIdsFromRecord(parsed as Record<string, unknown>);
	} catch {
		return {};
	}
}

function extractIdsFromHeaders(headers: Headers | undefined): OutboundIds {
	if (!headers) return {};
	const out: OutboundIds = {};
	const taskId = readIdCandidate(headers.get("x-task-id"));
	if (taskId) out.taskId = taskId;
	const turnId = readIdCandidate(headers.get("x-turn-id") ?? headers.get("x-public-turn-id"));
	if (turnId) out.turnId = turnId;
	return out;
}

export function recordOutboundResult(input: {
	service: OutboundService;
	method: string;
	path: string;
	status: number | null;
	durationMs: number;
	error?: string | null;
	taskId?: string | null;
	turnId?: string | null;
}): void {
	if (!getRequestTraceContext()) return;
	const isError = Boolean(input.error) || (input.status !== null && input.status >= 400);
	const meta: Record<string, unknown> = {
		service: input.service,
		method: input.method.toUpperCase(),
		path: input.path,
		status: input.status,
		durationMs: Math.max(0, Math.round(input.durationMs)),
		...(input.taskId ? { taskId: input.taskId } : {}),
		...(input.turnId ? { turnId: input.turnId } : {}),
	};
	if (isError) {
		meta.error = input.error
			? redactTraceText(input.error, 300)
			: `HTTP ${input.status}`;
	}
	recordTraceEvent(isError ? "outbound:error" : "outbound:call", meta);
}

export async function tracedFetch(
	service: OutboundService,
	input: RequestInfo | URL,
	init?: RequestInit,
	options?: TracedFetchOptions,
): Promise<Response> {
	const requestId = options?.requestId?.trim() || currentTraceRequestId();
	const nextInit = requestId ? injectRequestIdHeader(input, init, requestId) : init;
	const fetchImpl =
		options?.fetchImpl ??
		((target: RequestInfo | URL, requestInit?: RequestInit) => fetch(target as any, requestInit as any));

	if (!getRequestTraceContext()) {
		return fetchImpl(input, nextInit);
	}

	const startedAt = Date.now();
	const method = String(
		nextInit?.method || (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET"),
	).toUpperCase();
	const target = redactOutboundTarget(input);
	const requestIds: OutboundIds = { ...extractIdsFromBody(nextInit?.body), ...(options?.ids ?? {}) };

	try {
		const response = await fetchImpl(input, nextInit);
		const responseIds = extractIdsFromHeaders(response.headers);
		recordOutboundResult({
			service,
			method,
			path: target,
			status: response.status,
			durationMs: Date.now() - startedAt,
			taskId: requestIds.taskId ?? responseIds.taskId ?? null,
			turnId: requestIds.turnId ?? responseIds.turnId ?? null,
		});
		return response;
	} catch (error: unknown) {
		recordOutboundResult({
			service,
			method,
			path: target,
			status: null,
			durationMs: Date.now() - startedAt,
			error: summarizeErrorForTrace(error) || "network_error",
			taskId: requestIds.taskId ?? null,
			turnId: requestIds.turnId ?? null,
		});
		throw error;
	}
}
