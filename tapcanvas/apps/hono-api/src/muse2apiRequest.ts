import type { AppContext } from "./types";
import { fetchWithHttpDebugLog, getOrCreateRequestId } from "./httpDebugLog";
import { tracedFetch } from "./outbound-trace";

// ---------------------------------------------------------------------------
// EXP-84 P0-3.4（H-01）：muse2api 出站统一收口。
//
// muse2apiFetch(c, input, init?, meta?)
//   1) 向 headers 注入 X-Request-ID（值 = getOrCreateRequestId 同源，≤128）；
//      不覆盖调用方已显式设置的 X-Request-ID（仅在未设置时注入）。
//   2) 委托 fetchWithHttpDebugLog —— 保留既有 http_debug 日志与开关透传行为
//      （DEBUG_HTTP_LOG=0 时 fetchWithHttpDebugLog 内部直落裸 fetch）。
//
// muse2apiHeader(requestId?)
//   无请求上下文的出站路径（requestMusePool / relayCriticChat 等）用的显式
//   注入形态：与 N-1「管理凭证 X-API-Key 并列、互不干扰」同一模式——按
//   design.md v3 §3.4 只注入请求头，不改这些路径的日志行为。
// ---------------------------------------------------------------------------

export function muse2apiFetch(
	c: AppContext,
	input: RequestInfo | URL,
	init?: RequestInit,
	meta?: { tag?: string },
): Promise<Response> {
	const explicit = init?.headers;
	const probe = new Headers(explicit ?? (input instanceof Request ? input.headers : undefined));
	let headers: HeadersInit | undefined = explicit;
	if (!probe.has("x-request-id")) {
		const requestId = getOrCreateRequestId(c);
		if (requestId) {
			if (explicit instanceof Headers) {
				headers = new Headers(explicit);
				(headers as Headers).set("x-request-id", requestId);
			} else if (explicit === undefined && input instanceof Request) {
				// 未显式给 init.headers：克隆 Request 头再追加（不改动原 Request）
				headers = new Headers(input.headers);
				(headers as Headers).set("x-request-id", requestId);
			} else {
				// 本仓调用方主形态是 plain Record：原键名原样保留、仅追加注入头，
				// 保持既有测试对 init.headers.Authorization 的直读断言语义。
				headers = {
					...(explicit as Record<string, string> | undefined),
					"x-request-id": requestId,
				};
			}
		}
	}
	return tracedFetch("muse2api", input, { ...init, headers }, {
		fetchImpl: (target, requestInit) => fetchWithHttpDebugLog(c, target, requestInit, meta),
	});
}

export function muse2apiHeader(requestId?: string | null): Record<string, string> {
	const trimmed = typeof requestId === "string" ? requestId.trim() : "";
	if (!trimmed) return {};
	// ensureRequestId/getOrCreateRequestId 产出均 ≤128；防御式再截断一次。
	return { "X-Request-ID": trimmed.slice(0, 128) };
}
