import { describe, expect, it } from "vitest";
import { buildAgentsLlmUpstreamHeaders } from "./agents-llm-proxy";

describe("agents LLM upstream headers", () => {
	it("requests the muse2api prompt tool protocol when tools are present", () => {
		const headers = buildAgentsLlmUpstreamHeaders({
			relayToken: "pool-key",
			accept: "text/event-stream",
			body: { tools: [{ type: "function", function: { name: "report_delivery" } }] },
		});
		expect(headers["X-Muse2api-Tool-Protocol"]).toBe("1");
		expect(headers.Authorization).toBe("Bearer pool-key");
		expect(headers.Accept).toBe("text/event-stream");
	});

	it("leaves the protocol header off for plain text requests", () => {
		const headers = buildAgentsLlmUpstreamHeaders({
			relayToken: "pool-key",
			accept: "application/json",
			body: { messages: [] },
		});
		expect(headers["X-Muse2api-Tool-Protocol"]).toBeUndefined();
	});

	it("forwards the session isolation key to muse2api", () => {
		const headers = buildAgentsLlmUpstreamHeaders({
			relayToken: "pool-key",
			accept: "text/event-stream",
			body: { messages: [] },
			sessionId: "agents:user-1:session-1",
		});
		expect(headers["x-session-id"]).toBe("agents:user-1:session-1");
	});
});
