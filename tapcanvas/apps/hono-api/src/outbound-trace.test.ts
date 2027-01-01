import { describe, expect, it, vi } from "vitest";
import { redactOutboundTarget, tracedFetch } from "./outbound-trace";
import { runWithRequestTrace } from "./trace-context";

type CapturedEvent = { stage: string; meta?: Record<string, unknown> };

function makeTraceContext(requestId = "req-out-1") {
	const events: CapturedEvent[] = [];
	const ctx = {
		requestId,
		startedAtMs: Date.now(),
		dbSlowThresholdMs: 500,
		appendEvent: (stage: string, meta?: Record<string, unknown> | null) => {
			events.push({ stage, meta: meta ?? undefined });
		},
	};
	return { ctx, events };
}

describe("tracedFetch 出站追踪（CESH-143）", () => {
	it("自动透传 X-Request-Id，成功调用记录 outbound:call 与下游 taskId/turnId，路径与头脱敏", async () => {
		const { ctx, events } = makeTraceContext("req-out-1");
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			expect(new Headers(init?.headers).get("x-request-id")).toBe("req-out-1");
			expect(new Headers(init?.headers).get("authorization")).toBe("Bearer secret-token");
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: {
					"x-task-id": "task-123",
					"x-public-turn-id": "public-chat-turn:abc",
				},
			});
		});

		const response = await runWithRequestTrace(ctx, () =>
			tracedFetch(
				"muse2api",
				"https://muse2.internal/v1/responses?key=secret-query&api_key=zzz",
				{
					method: "POST",
					headers: { Authorization: "Bearer secret-token" },
					body: JSON.stringify({ prompt: "hi", extras: { publicTurnId: "public-chat-turn:from-body" } }),
				},
				{ fetchImpl },
			),
		);
		expect(response.status).toBe(200);
		expect(events).toHaveLength(1);
		expect(events[0].stage).toBe("outbound:call");
		expect(events[0].meta).toMatchObject({
			service: "muse2api",
			method: "POST",
			path: "https://muse2.internal/v1/responses",
			status: 200,
			taskId: "task-123",
			turnId: "public-chat-turn:from-body",
		});
		expect(typeof events[0].meta?.durationMs).toBe("number");
		const serialized = JSON.stringify(events);
		expect(serialized).not.toContain("secret-query");
		expect(serialized).not.toContain("secret-token");
		expect(serialized).not.toContain("api_key=zzz");
	});

	it("HTTP >= 400 记录 outbound:error", async () => {
		const { ctx, events } = makeTraceContext();
		const fetchImpl = vi.fn(async () => new Response("bad gateway", { status: 502 }));
		await runWithRequestTrace(ctx, () =>
			tracedFetch("agents-bridge", "http://bridge.local/chat", { method: "POST", body: "{}" }, { fetchImpl }),
		);
		expect(events).toHaveLength(1);
		expect(events[0].stage).toBe("outbound:error");
		expect(events[0].meta).toMatchObject({
			service: "agents-bridge",
			method: "POST",
			path: "http://bridge.local/chat",
			status: 502,
			error: "HTTP 502",
		});
	});

	it("网络异常记录 outbound:error 且错误摘要脱敏", async () => {
		const { ctx, events } = makeTraceContext();
		const fetchImpl = vi.fn(async () => {
			throw new Error("connect ECONNREFUSED token=abc123");
		});
		await expect(
			runWithRequestTrace(ctx, () =>
				tracedFetch("resend", "https://api.resend.com/emails?api_key=leak", { method: "POST" }, { fetchImpl }),
			),
		).rejects.toThrow("ECONNREFUSED");
		expect(events).toHaveLength(1);
		expect(events[0].stage).toBe("outbound:error");
		expect(events[0].meta).toMatchObject({
			status: null,
			path: "https://api.resend.com/emails",
		});
		expect(String(events[0].meta?.error)).toContain("token=***");
		expect(String(events[0].meta?.error)).not.toContain("abc123");
		expect(JSON.stringify(events)).not.toContain("leak");
	});

	it("调用方显式 X-Request-Id 优先，不被当前请求 ID 覆盖", async () => {
		const { ctx } = makeTraceContext("req-out-1");
		let seen: string | null = null;
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			seen = new Headers(init?.headers).get("x-request-id");
			return new Response(null, { status: 200 });
		});
		await runWithRequestTrace(ctx, () =>
			tracedFetch(
				"muse2api",
				"https://muse2.internal/v1/models",
				{ method: "GET", headers: { "X-Request-ID": "explicit-id" } },
				{ fetchImpl },
			),
		);
		expect(seen).toBe("explicit-id");
	});

	it("无请求上下文时原样放行 init，带显式 requestId 仍透传头但不产生事件", async () => {
		const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" };
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
			new Response(null, { status: 200 }),
		);
		await tracedFetch("agents-bridge", "http://bridge.local/chat", init, { fetchImpl });
		expect(fetchImpl.mock.calls[0][1]).toBe(init);
		expect(new Headers(init.headers).get("x-request-id")).toBeNull();

		await tracedFetch("agents-bridge", "http://bridge.local/chat", init, {
			fetchImpl,
			requestId: "bg-req-1",
		});
		const passedInit = fetchImpl.mock.calls[1][1] as RequestInit;
		expect(new Headers(passedInit.headers).get("x-request-id")).toBe("bg-req-1");
	});

	it("redactOutboundTarget 去掉 query、hash 与 URL 内嵌凭证", () => {
		expect(redactOutboundTarget("https://user:pass@zpayz.cn/api.php?act=order&key=secret#frag")).toBe(
			"https://zpayz.cn/api.php",
		);
		expect(redactOutboundTarget("/relative/path?token=1")).toBe("/relative/path");
	});
});
