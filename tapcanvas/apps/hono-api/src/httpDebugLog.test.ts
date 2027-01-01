import { describe, expect, it, vi } from "vitest";

import type { AppContext } from "./types";
import { logDownstreamHttpTransaction, readBodySnippetForLog, safeHeadersForLog } from "./httpDebugLog";

describe("HTTP debug log media URL redaction", () => {
	it("never records a signed video_url from an upstream JSON request", async () => {
		const request = new Request("https://relay.example.com/v1/responses", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				input: [{
					content: [{
						type: "input_video",
						video_url: "https://bucket.example.com/proxy.mp4?X-Amz-Credential=secret&X-Amz-Signature=signed",
					}],
				}],
			}),
		});
		const result = await readBodySnippetForLog({ env: {} } as AppContext, request, 16_384);
		expect(result?.body).toEqual({
			input: [{ content: [{ type: "input_video", video_url: "***" }] }],
		});
	});
});

describe("HTTP debug log credential redaction", () => {
	it("遮盖 URL 中的凭据并保留普通查询参数", async () => {
		const raw = new Request("https://example.invalid/test?connectCode=private&cookie_header=private&page=2");
		const c = { env: { DEBUG_HTTP_LOG: "1", DEBUG_HTTP_LOG_UNSAFE: "0" }, req: { raw }, res: new Response() } as AppContext;
		const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
		try {
			await logDownstreamHttpTransaction({ c, startedAt: Date.now() });
			expect(JSON.parse(log.mock.calls[0][0]).url).toBe("https://example.invalid/test?connectCode=***&cookie_header=***&page=2");
		} finally {
			log.mockRestore();
		}
	});

	it("遮盖嵌套会话字段及连接码，保留 Cookie 计数", async () => {
		const request = new Request("https://example.invalid/test", {
			method: "POST",
			body: JSON.stringify({
				items: [{ cookie_header: "private", cookies: { name: "private" }, cookie_count: 2 }],
				connectCode: "private",
				hatch_sess: "private",
			}),
		});
		const result = await readBodySnippetForLog({ env: {} } as AppContext, request, 16_384);
		expect(result?.body).toEqual({
			items: [{ cookie_header: "***", cookies: "***", cookie_count: 2 }],
			connectCode: "***",
			hatch_sess: "***",
		});
	});

	it("入站请求体遮盖验证码 code，上游响应保留错误码 code", async () => {
		const inbound = new Request("https://example.invalid/auth/email-codes/verify", {
			method: "POST",
			body: JSON.stringify({ code: "123456", emailCode: "654321", inviteCode: "private" }),
		});
		const inboundResult = await readBodySnippetForLog({ env: {} } as AppContext, inbound, 16_384, true);
		expect(inboundResult?.body).toEqual({ code: "***", emailCode: "***", inviteCode: "***" });

		const upstream = new Response(JSON.stringify({ error: { code: "no_healthy_account", otp: "private" } }));
		const upstreamResult = await readBodySnippetForLog({ env: {} } as AppContext, upstream, 16_384);
		expect(upstreamResult?.body).toEqual({ error: { code: "no_healthy_account", otp: "***" } });
	});

	it("redacts public and service-to-service credentials through one header policy", () => {
		const headers = new Headers({
			Authorization: "Bearer public-secret",
			Cookie: "session=private",
			"X-API-Key": "api-secret",
			"X-Internal-Token": "worker-secret",
			"X-Agent-Token": "agent-secret",
			"Proxy-Authorization": "private",
			"Set-Cookie": "private",
			"Content-Type": "application/json",
		});

		expect(safeHeadersForLog({ env: {} } as AppContext, headers)).toEqual({
			authorization: "Bearer ***",
			"content-type": "application/json",
			cookie: "***",
			"proxy-authorization": "***",
			"set-cookie": "***",
			"x-agent-token": "***",
			"x-api-key": "***",
			"x-internal-token": "***",
		});
	});
});

describe("HTTP debug log production default", () => {
	it("stays off in production unless DEBUG_HTTP_LOG is explicitly enabled", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
		try {
			const raw = new Request("https://example.invalid/test");
			const production = {
				env: { NODE_ENV: "production", DEBUG_HTTP_LOG: undefined },
				req: { raw },
				res: new Response(),
			} as unknown as AppContext;
			await logDownstreamHttpTransaction({ c: production, startedAt: Date.now() });
			expect(log).not.toHaveBeenCalled();

			const enabled = {
				env: { NODE_ENV: "production", DEBUG_HTTP_LOG: "1" },
				req: { raw },
				res: new Response(),
			} as unknown as AppContext;
			await logDownstreamHttpTransaction({ c: enabled, startedAt: Date.now() });
			expect(log).toHaveBeenCalledTimes(1);
		} finally {
			log.mockRestore();
		}
	});
});
