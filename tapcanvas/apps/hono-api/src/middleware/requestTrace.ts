import type { Next } from "hono";
import type { AppContext } from "../types";
import { appendTraceEvent, ensureRequestId, getTraceSnapshot, initTrace } from "../trace";
import { runWithRequestTrace } from "../trace-context";
import { insertApiRequestLog, stringifyTraceJson } from "../modules/observability/request-logs.repo";

const DEFAULT_SLOW_MS = 30_000;
const DEFAULT_DB_SLOW_MS = 500;
const DEFAULT_HEARTBEATS_MS = [30_000, 120_000, 600_000, 1_800_000];
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function parseNumberEnv(raw: unknown): number | null {
	const n = typeof raw === "number" ? raw : Number(raw);
	if (!Number.isFinite(n)) return null;
	return Math.max(0, Math.floor(n));
}

function getSlowThresholdMs(c: AppContext): number {
	const raw = parseNumberEnv((c.env as any).REQUEST_TRACE_SLOW_MS);
	if (typeof raw === "number" && raw > 0) return raw;
	return DEFAULT_SLOW_MS;
}

export function getDbSlowThresholdMs(c: AppContext): number {
	const envValue = (c.env as any)?.DB_TRACE_SLOW_MS;
	const processValue =
		typeof process !== "undefined" && process.env ? process.env.DB_TRACE_SLOW_MS : undefined;
	const raw = parseNumberEnv(envValue ?? processValue);
	if (typeof raw === "number" && raw > 0) return raw;
	return DEFAULT_DB_SLOW_MS;
}

// 关键业务写白名单：即使 200 也落 api_request_logs（登录注册、下单支付/退款、
// 生图/生视频/成片、小T对话、资产上传与服务端拼接/混音、全部管理端写操作）。反代误留 /api 前缀时先剥离再匹配。
export function isCriticalWriteRoute(method: string, path: string): boolean {
	const m = String(method || "").toUpperCase();
	if (!WRITE_METHODS.has(m)) return false;
	const rawPath = String(path || "").trim() || "/";
	const p = rawPath.startsWith("/api/") ? rawPath.slice(4) : rawPath;
	if (p === "/auth" || p.startsWith("/auth/")) return true;
	if (
		p.startsWith("/billing/orders") ||
		p.startsWith("/billing/subscriptions") ||
		p.startsWith("/payments") ||
		p.startsWith("/admin/orders") ||
		p.startsWith("/admin/refunds") ||
		p.startsWith("/admin/reconciliation") ||
		p.includes("/refund")
	) {
		return true;
	}
	if (p === "/tasks" || p.startsWith("/tasks/")) return true;
	if (/^\/chapters\/[^/]+\/film(?:[/-]|$)/i.test(p)) return true;
	if (p === "/public/agents/chat" || p.startsWith("/public/agents/chat/")) return true;
	// 资产上传（流式 / presign）与服务端视频拼接、混音：大文件链路必须可按追踪码还原。
	if (p === "/assets/upload" || p.startsWith("/assets/upload/")) return true;
	if (p === "/public/video/concat" || p === "/public/video/mux-audio") return true;
	// 管理端全部写操作（设置发布、内容审核、号池处置、公告通知等）。
	if (p === "/admin" || p.startsWith("/admin/")) return true;
	return false;
}

function getHeartbeatThresholdsMs(c: AppContext): number[] {
	const raw = String((c.env as any).REQUEST_TRACE_HEARTBEATS_MS ?? "").trim();
	if (!raw) return DEFAULT_HEARTBEATS_MS;
	const parsed = raw
		.split(",")
		.map((x) => parseNumberEnv(x))
		.filter((x): x is number => typeof x === "number" && x > 0);
	return parsed.length ? parsed : DEFAULT_HEARTBEATS_MS;
}

function safePath(c: AppContext): string {
	try {
		const url = new URL(c.req.url);
		return url.pathname || "/";
	} catch {
		return "/";
	}
}

function safeMethod(c: AppContext): string {
	return (c.req.method || "UNKNOWN").toUpperCase();
}

function emitTraceLog(line: Record<string, unknown>) {
	try {
		console.warn(JSON.stringify(line));
	} catch {
		console.warn(String(line));
	}
}

export async function requestTraceMiddleware(c: AppContext, next: Next) {
	const startedAtMs = Date.now();
	const requestId = ensureRequestId(c);
	initTrace(c, startedAtMs);

	// Echo the trace ID so callers (frontend, curl) can correlate logs
	try { c.header("X-Trace-ID", requestId); } catch { /* streaming response – header already sent */ }

	const path = safePath(c);
	const method = safeMethod(c);

	let finished = false;
	let abortedAtMs: number | null = null;
	const abortSignal = c.req.raw.signal as AbortSignal | undefined;
	const onAbort = () => {
		abortedAtMs = Date.now();
		appendTraceEvent(c, "request:client_abort", {
			elapsedMs: Math.max(0, abortedAtMs - startedAtMs),
		});
		emitTraceLog({
			ts: new Date().toISOString(),
			type: "request_trace",
			event: "client_abort",
			requestId,
			method,
			path,
			elapsedMs: Math.max(0, abortedAtMs - startedAtMs),
			stage: getTraceSnapshot(c).stage,
		});
	};

	try {
		abortSignal?.addEventListener("abort", onAbort, { once: true });
	} catch {
		// ignore
	}

	const heartbeats = Array.from(new Set(getHeartbeatThresholdsMs(c)))
		.filter((x) => x > 0)
		.sort((a, b) => a - b);
	let heartbeatTimer: any = null;
	const scheduleHeartbeat = (idx: number) => {
		if (idx >= heartbeats.length) return;
		const prev = idx === 0 ? 0 : heartbeats[idx - 1]!;
		const delay = Math.max(0, heartbeats[idx]! - prev);
		heartbeatTimer = setTimeout(() => {
			if (finished) return;
			const snap = getTraceSnapshot(c);
			emitTraceLog({
				ts: new Date().toISOString(),
				type: "request_trace",
				event: "still_running",
				requestId,
				method,
				path,
				elapsedMs: Math.max(0, Date.now() - startedAtMs),
				stage: snap.stage,
			});
			scheduleHeartbeat(idx + 1);
		}, delay);
		(heartbeatTimer as any)?.unref?.();
	};
	scheduleHeartbeat(0);

	try {
		await runWithRequestTrace(
			{
				requestId,
				startedAtMs,
				dbSlowThresholdMs: getDbSlowThresholdMs(c),
				appendEvent: (stage, meta) => appendTraceEvent(c, stage, meta),
			},
			() => next(),
		);
	} finally {
		finished = true;
		if (heartbeatTimer) {
			try {
				clearTimeout(heartbeatTimer);
			} catch {
				// ignore
			}
		}
		try {
			abortSignal?.removeEventListener?.("abort", onAbort as any);
		} catch {
			// ignore
		}

		const durationMs = Math.max(0, Date.now() - startedAtMs);
		const slowMs = getSlowThresholdMs(c);
		const aborted = abortedAtMs !== null;
		const isSlow = durationMs >= slowMs;
		const status = typeof c.res?.status === "number" ? c.res.status : null;
		const isErrorStatus = typeof status === "number" && status >= 400;
		const isCriticalWrite = isCriticalWriteRoute(method, path);

		const snap = getTraceSnapshot(c);
		const userId = c.get("userId");
		const apiKeyId = c.get("apiKeyId");
		const nowIso = new Date().toISOString();

		// Always emit every request to stdout so Loki captures the full picture
		emitTraceLog({
			ts: nowIso,
			type: "request_trace",
			event: "request_finished",
			requestId,
			method,
			path,
			status,
			aborted,
			durationMs,
			slow: isSlow,
			errorStatus: isErrorStatus,
			criticalWrite: isCriticalWrite,
			stage: snap.stage,
			userId: typeof userId === "string" ? userId : null,
			apiKeyId: typeof apiKeyId === "string" ? apiKeyId : null,
		});

		// Persist detailed trace to DB for slow / aborted / error / critical-write requests;
		// ordinary 200 reads stay out of api_request_logs to keep the table small.
		if (aborted || isSlow || isErrorStatus || isCriticalWrite) {
			const traceJson = stringifyTraceJson({
				...(abortedAtMs ? { abortedAtMs: Math.max(0, abortedAtMs - startedAtMs) } : {}),
				stage: snap.stage,
				events: snap.events,
				...(snap.error ? { error: snap.error } : {}),
			});

			try {
				await insertApiRequestLog(c.env.DB, {
					id: requestId,
					userId: typeof userId === "string" ? userId : null,
					apiKeyId: typeof apiKeyId === "string" ? apiKeyId : null,
					method,
					path,
					status,
					stage: snap.stage,
					aborted,
					startedAt: new Date(startedAtMs).toISOString(),
					finishedAt: nowIso,
					durationMs,
					traceJson,
					nowIso,
				});
			} catch (err: any) {
				emitTraceLog({
					ts: nowIso,
					type: "request_trace",
					event: "persist_failed",
					requestId,
					method,
					path,
					message: err?.message || String(err),
				});
			}
		}
	}
}
