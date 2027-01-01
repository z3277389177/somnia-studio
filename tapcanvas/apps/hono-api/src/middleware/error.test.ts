import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import type { AppContext } from "../types";
import { AppError, honoErrorHandler } from "./error";

describe("honoErrorHandler", () => {
	it("preserves an explicitly non-terminal business rejection", async () => {
		const json = vi.fn((body: unknown, status: number) =>
			new Response(JSON.stringify(body), {
				status,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const context = { json } as unknown as AppContext;
		const response = honoErrorHandler(
			new AppError("前置资产缺失", {
				status: 409,
				code: "required_asset_missing",
				terminal: false,
				details: { kind: "scene_floor_plan" },
			}),
			context,
		);

		expect(response.status).toBe(409);
		expect(await response.json()).toMatchObject({
			code: "required_asset_missing",
			terminal: false,
			details: { kind: "scene_floor_plan" },
		});
	});

	it("marks ordinary application errors explicitly non-terminal by default", async () => {
		const json = vi.fn((body: unknown, status: number) =>
			new Response(JSON.stringify(body), {
				status,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const context = { json } as unknown as AppContext;
		const response = honoErrorHandler(
			new AppError("权限不足", { status: 403, code: "forbidden" }),
			context,
		);

		expect(await response.json()).toMatchObject({ terminal: false });
	});

	it("preserves an explicit terminal failure", async () => {
		const json = vi.fn((body: unknown, status: number) =>
			new Response(JSON.stringify(body), {
				status,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const context = { json } as unknown as AppContext;
		const response = honoErrorHandler(
			new AppError("上游任务已不可逆终止", {
				status: 409,
				code: "upstream_terminal_failure",
				terminal: true,
			}),
			context,
		);

		expect(await response.json()).toMatchObject({
			code: "upstream_terminal_failure",
			terminal: true,
		});
	});

	it("does not expose unhandled exception details to clients", async () => {
		const json = vi.fn((body: unknown, status: number) =>
			new Response(JSON.stringify(body), {
				status,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const context = {
			json,
			get: vi.fn((key: string) => key === "requestId" ? "trace-safe-1" : undefined),
		} as unknown as AppContext;
		const response = honoErrorHandler(
			new Error("private minified source and database diagnostics"),
			context,
		);
		const body = await response.json();

		expect(response.status).toBe(500);
		expect(body).toMatchObject({
			message: "服务内部错误",
			error: "服务内部错误",
			code: "internal_error",
			details: { requestId: "trace-safe-1" },
		});
		expect(JSON.stringify(body)).not.toContain("private minified source");
	});
});

// ---------------------------------------------------------------------------
// EXP-84 P0-1：AppError 分支结构化日志（app_error）+ 响应体顶层 requestId。
// ---------------------------------------------------------------------------

function makeErrorContext(requestId: string | undefined) {
	const json = vi.fn((body: unknown, status: number) =>
		new Response(JSON.stringify(body), {
			status,
			headers: { "Content-Type": "application/json" },
		}),
	);
	const context = {
		json,
		get: vi.fn((key: string) => (key === "requestId" ? requestId : undefined)),
		req: { method: "POST", url: "http://localhost/v1/images/generations" },
	} as unknown as AppContext;
	return { json, context };
}

describe("EXP-84 P0-1 app_error 日志与响应体 requestId", () => {
	let warnSpy: MockInstance<Parameters<typeof console.warn>, void>;
	let errorSpy: MockInstance<Parameters<typeof console.error>, void>;

	beforeEach(() => {
		warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		warnSpy.mockRestore();
		errorSpy.mockRestore();
	});

	it("AppError 4xx：单行 app_error JSON 日志（warn 级、无 stack）", () => {
		const { context } = makeErrorContext("fe_req1");
		const response = honoErrorHandler(
			new AppError("配额不足", { status: 429, code: "quota_exceeded" }),
			context,
		);

		expect(response.status).toBe(429);
		expect(warnSpy).toHaveBeenCalledTimes(1);
		expect(errorSpy).not.toHaveBeenCalled();
		const line = JSON.parse(warnSpy.mock.calls[0][0] as string) as Record<string, unknown>;
		expect(line).toMatchObject({
			type: "app_error",
			requestId: "fe_req1",
			method: "POST",
			path: "/v1/images/generations",
			status: 429,
			code: "quota_exceeded",
			message: "配额不足",
			severity: null,
		});
		expect(line.stack).toBeUndefined();
	});

	it("AppError 4xx 响应体顶层 requestId 在场（向后兼容增量）", async () => {
		const { json, context } = makeErrorContext("fe_req2");
		const response = honoErrorHandler(
			new AppError("前置资产缺失", { status: 409, code: "required_asset_missing" }),
			context,
		);
		expect(json).toHaveBeenCalledTimes(1);
		const body = await (response as unknown as Response).json();
		expect(body).toMatchObject({
			message: "前置资产缺失",
			error: "前置资产缺失",
			code: "required_asset_missing",
			requestId: "fe_req2",
		});
	});

	it("status >= 500 的 AppError → 升 console.error 并附 stack", () => {
		const err = new AppError("上游硬失败", { status: 502, code: "upstream_hard" });
		const { context } = makeErrorContext("fe_req3");
		honoErrorHandler(err, context);

		expect(errorSpy).toHaveBeenCalledTimes(1);
		expect(warnSpy).not.toHaveBeenCalled();
		const line = JSON.parse(errorSpy.mock.calls[0][0] as string) as Record<string, unknown>;
		expect(line).toMatchObject({ type: "app_error", requestId: "fe_req3", status: 502 });
		expect(typeof line.stack).toBe("string");
		expect(line.stack).toContain("Error");
	});

	it("severity === \"error\" 的 4xx → 升 console.error（级别细化）", () => {
		const err = new AppError("严重业务异常", { status: 400, code: "severe", severity: "error" });
		const { context } = makeErrorContext("fe_req4");
		honoErrorHandler(err, context);
		expect(errorSpy).toHaveBeenCalledTimes(1);
		const line = JSON.parse(errorSpy.mock.calls[0][0] as string) as Record<string, unknown>;
		expect(line.severity).toBe("error");
		expect(typeof line.stack).toBe("string");
	});

	it("500 分支（非 AppError）：日志行同一输出内携带 requestId", async () => {
		const { json, context } = makeErrorContext("fe_req5");
		const response = honoErrorHandler(new Error("boom"), context);
		expect(errorSpy).toHaveBeenCalledTimes(1);
		const args = errorSpy.mock.calls[0] as unknown[];
		expect(args[0]).toBe("Unhandled error");
		const payload = args[1] as { requestId?: string };
		expect(payload.requestId).toBe("fe_req5");
		// 响应体顶层 requestId 与 AppError 分支一致，前端可直接一键复制追踪码
		expect(json).toHaveBeenCalledTimes(1);
		const body = await (response as unknown as Response).json();
		expect(body).toMatchObject({ code: "internal_error", requestId: "fe_req5", details: { requestId: "fe_req5" } });
	});
});
