import type { AppContext } from "./types";
import { isCredentialField } from "./logRedaction";

type TraceEvent = {
	atMs: number;
	stage: string;
	meta?: unknown;
};

export type TraceErrorInfo = {
	code: string | null;
	message: string;
	status?: number;
	stack?: string;
};

const MAX_TRACE_EVENTS = 120;
const MAX_DEPTH = 6;
const MAX_KEYS = 50;
const MAX_ARRAY = 30;
const MAX_STRING = 600;

const CREDENTIAL_KEY_PATTERN =
	"(?:x[_-]?api[_-]?key|x[_-]?internal[_-]?token|x[_-]?agent[_-]?token|x[_-]?auth[_-]?token|x[_-]?access[_-]?token|x[_-]?refresh[_-]?token|api[_-]?key|access[_-]?token|refresh[_-]?token|secret[_-]?token|client[_-]?secret|secret[_-]?key|token|secret|password|passwd|authorization|proxyauthorization|connect[_-]?code|pairing[_-]?code)";
const CREDENTIAL_PAIR_PATTERN = new RegExp(
	`\\b(${CREDENTIAL_KEY_PATTERN})\\b(\\s*[:=]\\s*)(?:"[^"]*"|'[^']*'|[^\\s&,;]+)`,
	"gi",
);

// 把错误文案 / SQL 摘要里混入的凭据、URL 查询参数值脱敏后再落 trace_json。
export function redactTraceText(value: unknown, maxLength = 600): string {
	if (value === null || value === undefined) return "";
	let text = typeof value === "string" ? value : String(value);
	text = text.replace(/\s+/g, " ").trim();
	if (!text) return "";
	text = text.replace(
		/([?&])([a-zA-Z0-9_%-]+)=([^&#\s]*)/g,
		(full, sep, key) => (isCredentialField(String(key)) ? `${sep}${key}=***` : full),
	);
	text = text.replace(/\b(Cookie|Set-Cookie)\s*:\s*[^\r\n]+/gi, "$1: ***");
	text = text.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/-]+=*/gi, "$1 ***");
	text = text.replace(CREDENTIAL_PAIR_PATTERN, (_full, key, sep) => `${key}${sep}***`);
	if (text.length > maxLength) {
		text = `${text.slice(0, maxLength)}…(truncated,len=${text.length})`;
	}
	return text;
}

export function summarizeErrorForTrace(error: unknown): string {
	if (error instanceof Error) return redactTraceText(error.message, 300) || error.name;
	if (error && typeof error === "object" && "message" in error) {
		return redactTraceText((error as { message?: unknown }).message, 300);
	}
	return redactTraceText(error, 300);
}

function extractStackSnippet(stack: unknown): string | null {
	if (typeof stack !== "string" || !stack.trim()) return null;
	const lines = stack
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.slice(0, 8)
		.map((line) => (line.length > 220 ? `${line.slice(0, 220)}…` : line));
	if (!lines.length) return null;
	return redactTraceText(lines.join(" | "), 1400);
}

function createRequestId(): string {
	try {
		if (crypto?.randomUUID) return crypto.randomUUID();
	} catch {
		// ignore
	}
	return `req_${Date.now().toString(36)}_${Math.random().toString(16).slice(2)}`;
}

export function ensureRequestId(c: AppContext): string {
	const existing = c.get("requestId");
	if (typeof existing === "string" && existing.trim()) return existing.trim();

	// Honor frontend-supplied trace ID so logs correlate end-to-end
	const fromHeader =
		c.req.raw.headers.get("x-trace-id") || c.req.raw.headers.get("x-request-id");
	if (fromHeader && fromHeader.trim()) {
		const id = fromHeader.trim().slice(0, 128);
		c.set("requestId", id);
		return id;
	}

	const id = createRequestId();
	c.set("requestId", id);
	return id;
}

function sanitizeForTrace(value: unknown): unknown {
	const seen = new WeakSet<object>();

	const sanitizeString = (str: string): string => {
		const trimmed = (str || "").trim();
		if (trimmed.length <= MAX_STRING) return trimmed;
		return `${trimmed.slice(0, MAX_STRING)}…(truncated,len=${trimmed.length})`;
	};

	const walk = (v: any, depth: number): any => {
		if (v === null || v === undefined) return v;
		const t = typeof v;
		if (t === "string") return sanitizeString(v);
		if (t === "number" || t === "boolean") return v;
		if (t === "bigint") return String(v);
		if (t === "function") return "[Function]";
		if (t !== "object") return String(v);

		if (seen.has(v)) return "[Circular]";
		seen.add(v);

		if (depth >= MAX_DEPTH) return `[MaxDepth:${MAX_DEPTH}]`;

		if (Array.isArray(v)) {
			const out = v.slice(0, MAX_ARRAY).map((item) => walk(item, depth + 1));
			if (v.length > MAX_ARRAY) out.push(`[...omitted ${v.length - MAX_ARRAY} items]`);
			return out;
		}

		const entries = Object.entries(v);
		const out: Record<string, any> = {};
		let kept = 0;
		for (const [key, val] of entries) {
			if (kept >= MAX_KEYS) break;
			out[key] = isCredentialField(key) ? "***" : walk(val, depth + 1);
			kept += 1;
		}
		if (entries.length > kept) out.__omittedKeys = entries.length - kept;
		return out;
	};

	return walk(value, 0);
}

export function initTrace(c: AppContext, startedAtMs: number) {
	c.set("traceStartedAtMs", startedAtMs);
	c.set("traceStage", "request:start");
	c.set("traceEvents", [{ atMs: 0, stage: "request:start" } as TraceEvent]);
}

export function setTraceStage(
	c: AppContext,
	stage: string,
	meta?: Record<string, unknown> | null,
) {
	const startedAt = c.get("traceStartedAtMs");
	const base =
		typeof startedAt === "number" && Number.isFinite(startedAt)
			? startedAt
			: Date.now();
	const atMs = Math.max(0, Date.now() - base);

	const event: TraceEvent = {
		atMs,
		stage: (stage || "").trim() || "unknown",
		...(meta ? { meta: sanitizeForTrace(meta) } : {}),
	};

	const events = (c.get("traceEvents") as TraceEvent[] | undefined) || [];
	events.push(event);
	if (events.length > MAX_TRACE_EVENTS) events.splice(0, events.length - MAX_TRACE_EVENTS);
	c.set("traceEvents", events);
	c.set("traceStage", event.stage);
}

export function appendTraceEvent(
	c: AppContext,
	stage: string,
	meta?: Record<string, unknown> | null,
) {
	const startedAt = c.get("traceStartedAtMs");
	const base =
		typeof startedAt === "number" && Number.isFinite(startedAt)
			? startedAt
			: Date.now();
	const atMs = Math.max(0, Date.now() - base);

	const event: TraceEvent = {
		atMs,
		stage: (stage || "").trim() || "unknown",
		...(meta ? { meta: sanitizeForTrace(meta) } : {}),
	};

	const events = (c.get("traceEvents") as TraceEvent[] | undefined) || [];
	events.push(event);
	if (events.length > MAX_TRACE_EVENTS) events.splice(0, events.length - MAX_TRACE_EVENTS);
	c.set("traceEvents", events);
}

export function recordTraceError(
	c: AppContext,
	input: { code?: string | null; message?: unknown; status?: number | null; stack?: unknown },
): void {
	const codeRaw = typeof input.code === "string" && input.code.trim() ? input.code.trim() : null;
	const errorMessage = redactTraceText(input.message, 600) || "Unknown error";
	const status =
		typeof input.status === "number" && Number.isFinite(input.status)
			? Math.trunc(input.status)
			: undefined;
	const stackSnippet = extractStackSnippet(input.stack);
	const error: TraceErrorInfo = {
		code: codeRaw,
		message: errorMessage,
		...(status !== undefined ? { status } : {}),
		...(stackSnippet ? { stack: stackSnippet } : {}),
	};
	try {
		c.set("traceError", error);
	} catch {
		// 合成/测试 context 可能没有 .set——忽略追踪快照写入
	}
	try {
		appendTraceEvent(c, "request:error", {
			code: codeRaw,
			message: errorMessage,
			...(status !== undefined ? { status } : {}),
			...(stackSnippet ? { stack: stackSnippet } : {}),
		});
	} catch {
		// 同上
	}
}

export function getTraceSnapshot(c: AppContext): {
	requestId: string;
	stage: string | null;
	events: TraceEvent[];
	error: TraceErrorInfo | null;
} {
	const requestId = ensureRequestId(c);
	const stageRaw = c.get("traceStage");
	const stage = typeof stageRaw === "string" && stageRaw.trim() ? stageRaw.trim() : null;
	const events = (c.get("traceEvents") as TraceEvent[] | undefined) || [];
	const errorRaw = c.get("traceError");
	const error =
		errorRaw && typeof errorRaw === "object" ? (errorRaw as TraceErrorInfo) : null;
	return { requestId, stage, events, error };
}
