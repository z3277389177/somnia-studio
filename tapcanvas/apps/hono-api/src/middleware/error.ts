import type { Next } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppContext } from "../types";
import { ensureRequestId, recordTraceError } from "../trace";

export class AppError extends Error {
	status: number;
	code: string;
	details?: unknown;
	terminal?: boolean;
	severity?: "warning" | "error";

	constructor(
		message: string,
		options?: {
			status?: number;
			code?: string;
			details?: unknown;
			terminal?: boolean;
			severity?: "warning" | "error";
		},
	) {
		super(message);
		this.name = "AppError";
		this.status = options?.status ?? 400;
		this.code = options?.code ?? "bad_request";
		this.details = options?.details;
		// Application errors describe one failed tool action, not the end of the
		// agent's user-level goal. Only a caller with positive terminal evidence
		// (for example an upstream task's final hard failure) may opt into true.
		this.terminal = options?.terminal ?? false;
		this.severity = options?.severity;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object";
}

function normalizeHttpStatus(value: unknown, fallback: ContentfulStatusCode): ContentfulStatusCode {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n)) return fallback;
	const status = Math.trunc(n);
	if (status < 400 || status > 599) return fallback;
	return status as ContentfulStatusCode;
}

function isAppErrorLike(err: unknown): err is {
	name?: unknown;
	message?: unknown;
	status?: unknown;
	code?: unknown;
	details?: unknown;
	terminal?: unknown;
	severity?: unknown;
} {
	if (!isRecord(err)) return false;
	return err.name === "AppError" || (typeof err.status === "number" && typeof err.code === "string");
}

// ---------------------------------------------------------------------------
// EXP-84 P0-1：AppError 分支补结构化日志 + 响应体附 requestId。
// 与 requestTrace 的 emitTraceLog 同形态（单行 JSON 经 console 输出）；
// 按 design.md v3 §10 OP-B 裁定：日志始终开启、不加 env 开关。
// 4xx 默认不含 stack（控量）；status >= 500 或 severity === "error" 时
// 升级 console.error 并附 stack（与 500 分支级别一致）。
// ---------------------------------------------------------------------------

function safeMethod(c: AppContext): string {
	try {
		return (c.req.method || "UNKNOWN").toUpperCase();
	} catch {
		return "UNKNOWN";
	}
}

function safePath(c: AppContext): string {
	try {
		const url = new URL(c.req.url);
		return url.pathname || "/";
	} catch {
		return "/";
	}
}

function currentRequestId(c: AppContext): string {
	try {
		return ensureRequestId(c);
	} catch {
		// 合成/测试 context 可能没有 .get/.req——退回普通读取，再不行给空串。
		try {
			const existing = c.get("requestId");
			return typeof existing === "string" ? existing.trim() : "";
		} catch {
			return "";
		}
	}
}

function emitAppErrorLog(
	c: AppContext,
	input: {
		requestId: string;
		status: number;
		code: string;
		message: string;
		severity?: "warning" | "error";
		errorRecord: Record<string, unknown>;
	},
) {
	const isErrorLevel = input.status >= 500 || input.severity === "error";
	const line: Record<string, unknown> = {
		ts: new Date().toISOString(),
		type: "app_error",
		requestId: input.requestId,
		method: safeMethod(c),
		path: safePath(c),
		status: input.status,
		code: input.code,
		message: input.message,
		severity: input.severity ?? null,
	};
	if (isErrorLevel && typeof input.errorRecord.stack === "string" && input.errorRecord.stack) {
		line.stack = input.errorRecord.stack;
	}
	let text: string;
	try {
		text = JSON.stringify(line);
	} catch {
		text = String(line);
	}
	if (isErrorLevel) console.error(text);
	else console.warn(text);
}

export function honoErrorHandler(err: unknown, c: AppContext) {
	// NOTE:
	// In some bundling/dev setups, `instanceof AppError` can fail due to module duplication.
	// Fallback to a shape-based check so upstream/vendor errors keep their intended HTTP status.
	if (err instanceof AppError || isAppErrorLike(err)) {
		const errorRecord = err as Record<string, unknown>;
		const status = normalizeHttpStatus(errorRecord.status, 400);
		const code =
			typeof errorRecord.code === "string" && errorRecord.code.trim()
				? errorRecord.code
				: "bad_request";
		const message =
			typeof errorRecord.message === "string" && errorRecord.message.trim()
				? errorRecord.message
				: "Bad Request";
		const terminal = errorRecord.terminal === true;
		const severity = errorRecord.severity === "warning" || errorRecord.severity === "error"
			? errorRecord.severity
			: undefined;

		const requestId = currentRequestId(c);
		emitAppErrorLog(c, {
			requestId,
			status,
			code,
			message,
			severity,
			errorRecord,
		});
		recordTraceError(c, {
			code,
			message,
			status,
			stack: errorRecord.stack,
		});

		return c.json(
			{
				// 兼容前端：同时提供 message 和 error 字段
				message,
				error: message,
				code,
				details: errorRecord.details,
				terminal,
				...(severity ? { severity } : {}),
				// EXP-84 CH-01：顶层新增 requestId（向后兼容增量；与 500 分支
				// details.requestId 并存）。requestTraceMiddleware 先于 onError
				// 挂载，真实请求面该值必已生成；合成/测试 context 容错为空串。
				requestId,
			},
			status,
		);
	}

	const requestId = c.get("requestId")?.trim() || null;
	// EXP-84 P0-1：把 requestId 放进同一行，使 500 的 stack 日志行本身可按 ID 关联。
	console.error("Unhandled error", { requestId, err });
	const errRecord = isRecord(err) ? err : null;
	recordTraceError(c, {
		code: typeof errRecord?.code === "string" && errRecord.code.trim() ? errRecord.code : "internal_error",
		message:
			typeof errRecord?.message === "string" && errRecord.message.trim()
				? errRecord.message
				: "Unhandled error",
		status: 500,
		stack: errRecord?.stack ?? (err instanceof Error ? err.stack : undefined),
	});
	const message = "服务内部错误";

	return c.json(
		{
			// 与 AppError 保持结构一致
			message,
			error: message,
			code: "internal_error",
			requestId,
			details: requestId ? { requestId } : undefined,
			terminal: false,
		},
		500,
	);
}

export async function errorMiddleware(c: AppContext, next: Next) {
	try {
		await next();
	} catch (err) {
		return honoErrorHandler(err, c);
	}
}
