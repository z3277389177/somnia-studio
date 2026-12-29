import { afterEach, describe, expect, it, vi } from "vitest";

import { muse2apiFetch, muse2apiHeader } from "./muse2apiRequest";

// ---------------------------------------------------------------------------
// EXP-84 P0-3.4 / H-01：muse2apiFetch 出站统一收口单测。
// 覆盖：注入（无显式头时注入 c 的 requestId）/ 不覆盖调用方显式头 /
// 委托行为（fetchWithHttpDebugLog 收到相同 input 与合并后的 headers、meta 透传）/
// muse2apiHeader（无上下文出站路径的显式注入形态：trim / 空值 / 超 128 截断）。
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
	delegate: vi.fn(async (..._args: unknown[]) => new Response(null, { status: 200 })),
}));

vi.mock("./httpDebugLog", () => ({
	fetchWithHttpDebugLog: (...args: unknown[]) => state.delegate(...args),
	getOrCreateRequestId: (c: { requestId?: string } | undefined) =>
		typeof c?.requestId === "string" && c.requestId.trim() ? c.requestId.trim() : "gen-id",
}));

function makeContext(requestId?: string): any {
	return requestId === undefined ? {} : { requestId };
}

afterEach(() => {
	state.delegate.mockClear();
});

describe("muse2apiFetch（H-01）", () => {
	it("无显式头 → 注入 c 的 requestId", async () => {
		await muse2apiFetch(makeContext("fe_abc"), "https://muse2api.internal/v1/models", {
			method: "GET",
		});
		expect(state.delegate).toHaveBeenCalledTimes(1);
		const init = state.delegate.mock.calls[0][2] as RequestInit;
		expect(new Headers(init.headers).get("x-request-id")).toBe("fe_abc");
	});

	it("context 无 requestId → 注入 getOrCreateRequestId 同源兜底值", async () => {
		await muse2apiFetch(makeContext(), "https://muse2api.internal/readyz");
		const init = state.delegate.mock.calls[0][2] as RequestInit;
		expect(new Headers(init.headers).get("x-request-id")).toBe("gen-id");
	});

	it("调用方已显式设置 X-Request-ID → 不覆盖", async () => {
		await muse2apiFetch(makeContext("fe_inner"), "https://muse2api.internal/v1/responses", {
			method: "POST",
			headers: { "x-request-id": "explicit-1" },
		});
		const init = state.delegate.mock.calls[0][2] as RequestInit;
		expect(new Headers(init.headers).get("x-request-id")).toBe("explicit-1");
	});

	it("委托：fetchWithHttpDebugLog 收到相同 input 与 meta，http_debug 行为不变", async () => {
		const meta = { tag: "muse-pool-model-list" };
		const res = await muse2apiFetch(
			makeContext("fe_tag"),
			"https://muse2api.internal/v1/models",
			{ method: "GET", headers: { Authorization: "Bearer t" } },
			meta,
		);
		expect(res.status).toBe(200);
		expect(state.delegate).toHaveBeenCalledTimes(1);
		const [c, input, init, passedMeta] = state.delegate.mock.calls[0];
		expect(c).toEqual(makeContext("fe_tag") as never);
		expect(input).toBe("https://muse2api.internal/v1/models");
		expect(passedMeta).toBe(meta);
		expect((init as RequestInit).method).toBe("GET");
		expect(new Headers((init as RequestInit).headers).get("Authorization")).toBe("Bearer t");
	});
});

describe("muse2apiHeader（无上下文出站路径显式注入）", () => {
	it("有效 requestId → 单键 X-Request-ID", () => {
		expect(muse2apiHeader("fe_x")).toEqual({ "X-Request-ID": "fe_x" });
	});

	it("空白值 / 非字符串 / null → 空对象（头缺席，muse2api 侧自生成）", () => {
		expect(muse2apiHeader("   ")).toEqual({});
		expect(muse2apiHeader(undefined)).toEqual({});
		expect(muse2apiHeader(null)).toEqual({});
	});

	it("超 128 → 截断至 128（防御式，与 ensureRequestId 口径一致）", () => {
		const header = muse2apiHeader("a".repeat(200));
		expect(header["X-Request-ID"]).toHaveLength(128);
	});
});
