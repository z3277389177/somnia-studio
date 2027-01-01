import { AsyncLocalStorage } from "node:async_hooks";

// 请求级追踪上下文：requestTraceMiddleware 在入口 runWithRequestTrace 包裹 next()，
// DB 层与出站 HTTP 调用无需改业务函数签名，直接从 AsyncLocalStorage 读取当前请求
// 的 requestId 与事件写入器，把慢/错 SQL 与外调事件挂进同一条时间线。
export type RequestTraceContext = {
	requestId: string;
	startedAtMs: number;
	dbSlowThresholdMs: number;
	appendEvent: (stage: string, meta?: Record<string, unknown> | null) => void;
};

const traceStorage = new AsyncLocalStorage<RequestTraceContext>();

export function runWithRequestTrace<T>(context: RequestTraceContext, fn: () => T): T {
	return traceStorage.run(context, fn);
}

export function getRequestTraceContext(): RequestTraceContext | undefined {
	return traceStorage.getStore();
}

export function currentTraceRequestId(): string | null {
	const id = traceStorage.getStore()?.requestId;
	if (typeof id !== "string") return null;
	const trimmed = id.trim();
	return trimmed ? trimmed.slice(0, 128) : null;
}

export function recordTraceEvent(stage: string, meta?: Record<string, unknown> | null): void {
	const ctx = traceStorage.getStore();
	if (!ctx) return;
	try {
		ctx.appendEvent(stage, meta);
	} catch {
		// 追踪不得影响主流程
	}
}
