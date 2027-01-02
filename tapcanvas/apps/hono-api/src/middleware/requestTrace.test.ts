import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "../types";

const create = vi.hoisted(() => vi.fn());

vi.mock("../platform/node/prisma", () => ({
	getPrismaClient: () => ({ api_request_logs: { create } }),
}));

import { requestTraceMiddleware, isCriticalWriteRoute } from "./requestTrace";
import { AppError, honoErrorHandler } from "./error";

function makeApp() {
	const app = new Hono<AppEnv>();
	app.use("*", requestTraceMiddleware);
	app.onError(honoErrorHandler);
	app.get("/health", (c) => c.json({ ok: true }));
	app.get("/missing", (c) => c.json({ error: "not_found" }, 404));
	app.get("/quota", () => {
		throw new AppError("配额不足 token=sk-secret-1", { status: 429, code: "quota_exceeded" });
	});
	app.get("/crash", () => {
		throw new Error("db password=hunter2 exploded");
	});
	app.post("/auth/login", (c) => c.json({ ok: true }));
	app.post("/tasks", (c) => c.json({ ok: true }));
	app.get("/tasks", (c) => c.json({ ok: true }));
	app.post("/chapters/ch1/film-plan/preview", (c) => c.json({ ok: true }));
	app.post("/public/agents/chat", (c) => c.json({ ok: true }));
	app.post("/billing/orders/o1/refund-requests", (c) => c.json({ ok: true }));
	app.post("/payments/notify", (c) => c.json({ ok: true }));
	app.post("/assets/upload", (c) => c.json({ ok: true }));
	app.post("/assets/upload/presign", (c) => c.json({ ok: true }));
	app.post("/public/video/concat", (c) => c.json({ ok: true }));
	app.post("/admin/pool/probes", (c) => c.json({ ok: true }));
	app.get("/admin/pool/health", (c) => c.json({ ok: true }));
	return app;
}

async function req(path: string, init?: RequestInit, env?: Record<string, unknown>) {
	const response = await makeApp().fetch(
		new Request(`http://localhost${path}`, init),
		{ DB: {}, JWT_SECRET: "test-secret", ...(env ?? {}) } as unknown as AppEnv["Bindings"],
	);
	return response;
}

function createdData(callIndex = 0): Record<string, any> {
	return create.mock.calls[callIndex][0].data as Record<string, any>;
}

function createdTrace(callIndex = 0): Record<string, any> | null {
	const raw = createdData(callIndex).trace_json;
	return typeof raw === "string" && raw.trim() ? JSON.parse(raw) : null;
}

describe("requestTraceMiddleware 落库策略（CESH-143）", () => {
	let warnSpy: MockInstance<Parameters<typeof console.warn>, void>;
	let errorSpy: MockInstance<Parameters<typeof console.error>, void>;

	beforeEach(() => {
		vi.clearAllMocks();
		create.mockResolvedValue({});
		warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		warnSpy.mockRestore();
		errorSpy.mockRestore();
	});

	it("普通 200 读请求不落库", async () => {
		const res = await req("/health");
		expect(res.status).toBe(200);
		expect(create).not.toHaveBeenCalled();
		expect(warnSpy).toHaveBeenCalled();
	});

	it("4xx 错误必落库并带 status/stage", async () => {
		const res = await req("/missing");
		expect(res.status).toBe(404);
		expect(create).toHaveBeenCalledTimes(1);
		const data = createdData();
		expect(data.status).toBe(404);
		expect(data.aborted).toBe(0);
		expect(createdTrace()).toEqual(expect.objectContaining({ stage: "request:start" }));
	});

	it("AppError 4xx：errorCode / errorMessage / 精简栈写入 trace 快照且敏感令牌脱敏", async () => {
		const res = await req("/quota");
		expect(res.status).toBe(429);
		expect(create).toHaveBeenCalledTimes(1);
		const trace = createdTrace();
		expect(trace.error).toMatchObject({
			code: "quota_exceeded",
			status: 429,
		});
		expect(trace.error.message).toContain("配额不足");
		expect(trace.error.message).toContain("token=***");
		expect(trace.error.message).not.toContain("sk-secret-1");
		expect(typeof trace.error.stack).toBe("string");
		expect(trace.events.at(-1).stage).toBe("request:error");
		expect(trace.events.at(-1).meta.code).toBe("quota_exceeded");
		expect(JSON.stringify(trace)).not.toContain("sk-secret-1");
	});

	it("500 未捕获异常必落库并记录脱敏后的内部错误", async () => {
		const res = await req("/crash");
		expect(res.status).toBe(500);
		expect(create).toHaveBeenCalledTimes(1);
		const trace = createdTrace();
		expect(trace.error).toMatchObject({ code: "internal_error", status: 500 });
		expect(trace.error.message).toContain("password=***");
		expect(JSON.stringify(trace)).not.toContain("hunter2");
		expect(typeof trace.error.stack).toBe("string");
	});

	it.each([
		["/auth/login", "POST"],
		["/tasks", "POST"],
		["/chapters/ch1/film-plan/preview", "POST"],
		["/public/agents/chat", "POST"],
		["/billing/orders/o1/refund-requests", "POST"],
		["/payments/notify", "POST"],
		["/assets/upload", "POST"],
		["/assets/upload/presign", "POST"],
		["/public/video/concat", "POST"],
		["/admin/pool/probes", "POST"],
	])("关键业务写 %s %s 即使 200 也落库", async (path, method) => {
		const res = await req(path, { method });
		expect(res.status).toBe(200);
		expect(create).toHaveBeenCalledTimes(1);
		expect(createdData().status).toBe(200);
	});

	it("GET /tasks 非写请求 200 不落库", async () => {
		const res = await req("/tasks");
		expect(res.status).toBe(200);
		expect(create).not.toHaveBeenCalled();
	});

	it("管理端只读 GET 不因 /admin 前缀落库", async () => {
		const res = await req("/admin/pool/health");
		expect(res.status).toBe(200);
		expect(create).not.toHaveBeenCalled();
	});

	it("慢请求（达到 REQUEST_TRACE_SLOW_MS）仍落库", async () => {
		const app = new Hono<AppEnv>();
		app.use("*", requestTraceMiddleware);
		app.get("/slow", async (c) => {
			await new Promise((resolve) => setTimeout(resolve, 15));
			return c.json({ ok: true });
		});
		const res = await app.fetch(
			new Request("http://localhost/slow"),
			{ DB: {}, REQUEST_TRACE_SLOW_MS: "1" } as unknown as AppEnv["Bindings"],
		);
		expect(res.status).toBe(200);
		expect(create).toHaveBeenCalledTimes(1);
	});

	it("isCriticalWriteRoute 白名单口径", () => {
		expect(isCriticalWriteRoute("POST", "/auth/register")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/auth/email-codes")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/billing/orders/o1/refund-requests")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/payments/notify")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/tasks")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/chapters/abc/film-plan/preview")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/chapters/abc/film-spec")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/public/agents/chat")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/api/auth/login")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/assets/upload")).toBe(true);
		expect(isCriticalWriteRoute("PUT", "/assets/upload/presign/abc")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/public/video/concat")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/public/video/mux-audio")).toBe(true);
		expect(isCriticalWriteRoute("POST", "/admin/settings/publish")).toBe(true);
		expect(isCriticalWriteRoute("DELETE", "/admin/incidents/x")).toBe(true);
		expect(isCriticalWriteRoute("GET", "/auth/session")).toBe(false);
		expect(isCriticalWriteRoute("GET", "/tasks")).toBe(false);
		expect(isCriticalWriteRoute("GET", "/admin/pool/health")).toBe(false);
		expect(isCriticalWriteRoute("POST", "/assets/local/gen/x.png")).toBe(false);
		expect(isCriticalWriteRoute("POST", "/public/video/concat-preview")).toBe(false);
		expect(isCriticalWriteRoute("POST", "/chapters/abc/filmmaker")).toBe(false);
		expect(isCriticalWriteRoute("POST", "/public/agents/chat-history")).toBe(false);
		expect(isCriticalWriteRoute("POST", "/health")).toBe(false);
	});
});
