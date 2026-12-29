import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerEnv } from "../../types";

const { fetchWithHttpDebugLog } = vi.hoisted(() => ({
	fetchWithHttpDebugLog: vi.fn(),
}));

vi.mock("../../httpDebugLog", () => ({
	fetchWithHttpDebugLog,
	// EXP-84 P0-3.4：muse2apiFetch 委托需同源取 ID——补最小桩（仓库既有同款口径）
	getOrCreateRequestId: () => "req-test",
}));

import {
	fetchMusePoolApiKey,
	fetchMusePoolModels,
	getMusePoolNode,
	maskSecretKey,
	readMusePoolRelay,
	requestMusePool,
	resolveMusePoolMediaUrl,
	rotateMusePoolApiKey,
} from "./muse-pool.service";

const env = {
	DB: {},
	JWT_SECRET: "test-secret",
	MUSE2API_BASE_URL: "http://muse-pool.test:18610",
	MUSE2API_API_KEY: "test-key",
} as unknown as WorkerEnv;

const modelsResponse = () => new Response(JSON.stringify({
	object: "list",
	data: [
		{ id: "muse-spark", object: "model", owned_by: "muse", description: "Muse Spark —— 对话" },
		{ id: "muse-image", object: "model", owned_by: "muse" },
		{ object: "model", owned_by: "muse" },
	],
}), { status: 200 });

describe("readMusePoolRelay", () => {
	it("returns null when the pool API key is not configured", () => {
		expect(readMusePoolRelay({ MUSE2API_BASE_URL: "http://muse-pool.test" } as WorkerEnv)).toBeNull();
	});

	it("defaults to the local node and strips a trailing slash", () => {
		expect(readMusePoolRelay({ MUSE2API_API_KEY: "k" } as WorkerEnv)).toEqual({
			baseUrl: "http://127.0.0.1:18610",
			token: "k",
		});
		expect(readMusePoolRelay({ ...env, MUSE2API_BASE_URL: "http://muse-pool.test:18610/" } as WorkerEnv))
			.toEqual({ baseUrl: "http://muse-pool.test:18610", token: "test-key" });
	});

	it("rejects a node address that is not a plain http(s) URL", () => {
		expect(() => readMusePoolRelay({ ...env, MUSE2API_BASE_URL: "ftp://muse-pool.test" } as WorkerEnv))
			.toThrowError(expect.objectContaining({ status: 503, code: "muse_pool_invalid_node" }));
	});

	it("relay 链路仍取生成 Key，即使配置了独立管理 Key", () => {
		expect(readMusePoolRelay({ ...env, MUSE2API_ADMIN_KEY: "admin-key" } as WorkerEnv)).toEqual({
			baseUrl: "http://muse-pool.test:18610",
			token: "test-key",
		});
	});
});

describe("getMusePoolNode 管理/生成凭证拆分", () => {
	it("未配置管理 Key 时回退生成 Key（与 muse2api 侧回退语义对齐）", () => {
		const node = getMusePoolNode(env);
		expect(node.apiKey).toBe("test-key");
		expect(node.adminApiKey).toBe("test-key");
	});

	it("配置管理 Key 后两把凭证各自独立", () => {
		const node = getMusePoolNode({ ...env, MUSE2API_ADMIN_KEY: "admin-key" } as WorkerEnv);
		expect(node.apiKey).toBe("test-key");
		expect(node.adminApiKey).toBe("admin-key");
	});
});

describe("requestMusePool 管理 Key 转发", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	function stubFetch(): ReturnType<typeof vi.fn> {
		const upstream = vi.fn().mockResolvedValue(Response.json({ ok: true }));
		vi.stubGlobal("fetch", upstream);
		return upstream;
	}

	it("管理 Key 注入时 X-API-Key 用管理 Key，且响应双凭证脱敏", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({
			ok: true,
			echo: "leak admin-key and test-key here",
		}));
		vi.stubGlobal("fetch", upstream);
		const node = getMusePoolNode({ ...env, MUSE2API_ADMIN_KEY: "admin-key" } as WorkerEnv);
		const payload = await requestMusePool(node, { method: "GET", path: "/status" }) as {
			ok: boolean;
			echo: string;
		};
		const [, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
		expect(new Headers(init.headers).get("X-API-Key")).toBe("admin-key");
		expect(payload.echo).toBe("leak [已隐藏] and [已隐藏] here");
	});

	it("未配置管理 Key 时回退生成 Key（旧部署兼容）", async () => {
		const upstream = stubFetch();
		const node = getMusePoolNode(env);
		await requestMusePool(node, { method: "GET", path: "/status" });
		const [, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
		expect(new Headers(init.headers).get("X-API-Key")).toBe("test-key");
	});

	it("上游 401 按真实状态码透传（不再折算 502，AC-1/RISK-3）", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
			Response.json({ detail: "Invalid API Key" }, { status: 401 })));
		const node = getMusePoolNode({ ...env, MUSE2API_ADMIN_KEY: "admin-key" } as WorkerEnv);
		await expect(requestMusePool(node, { method: "GET", path: "/status" })).rejects
			.toMatchObject({ status: 401, code: "muse_pool_upstream_auth" });
	});

	it("上游 403 同样透传，且错误详情脱敏后随 details 返回", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(
			{ detail: "denied for admin-key holder" }, { status: 403 })));
		const node = getMusePoolNode({ ...env, MUSE2API_ADMIN_KEY: "admin-key" } as WorkerEnv);
		await expect(requestMusePool(node, { method: "GET", path: "/status" })).rejects
			.toMatchObject({
				status: 403,
				code: "muse_pool_upstream_auth",
				details: { upstreamStatus: 403, upstreamDetail: "denied for [已隐藏] holder" },
			});
	});

	it("上游 409 detail 脱敏后透传（含生成 Key 字面值时掩为占位符）", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(
			{ detail: "bad m2a-d3af-tail" }, { status: 409 })));
		const node = getMusePoolNode({ ...env, MUSE2API_API_KEY: "m2a-d3af-tail" } as WorkerEnv);
		await expect(requestMusePool(node, { method: "GET", path: "/status" })).rejects
			.toMatchObject({
				status: 409,
				code: "muse_pool_upstream_conflict",
				details: { upstreamStatus: 409, upstreamDetail: "bad [已隐藏]" },
			});
	});
});

describe("Key 管理面转发（EXP-67）", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	const raw = "m2a_0123456789abcdef";
	const node = () =>
		getMusePoolNode({ ...env, MUSE2API_API_KEY: raw, MUSE2API_ADMIN_KEY: "admin-key" } as WorkerEnv);

	it("maskSecretKey：前 4 后 4 掩码；不足 8 位整体掩码", () => {
		expect(maskSecretKey("m2a_0123456789abcdef")).toBe("m2a_****cdef");
		expect(maskSecretKey("short")).toBe("****");
		expect(maskSecretKey("")).toBe("");
	});

	it("GET /apikey 只输出掩码 Key，原始 Key 不出现在响应任何字段", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({
			api_key: raw,
			base_url: "http://node.test/v1",
			models_url: `http://node.test/v1/models?key=${raw}`,
			media_url: "/v1/media/{name}",
		}));
		vi.stubGlobal("fetch", upstream);
		const payload = await fetchMusePoolApiKey(node()) as Record<string, unknown>;
		expect(payload.api_key_masked).toBe("m2a_****cdef");
		expect(payload.api_key).toBeUndefined();
		// URL 查询串里的 Key 字面值也被双凭证脱敏兜底。
		expect(JSON.stringify(payload)).not.toContain(raw);
		const [, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
		expect(String(upstream.mock.calls[0][0])).toBe("http://muse-pool.test:18610/admin/apikey");
		expect(new Headers(init.headers).get("X-API-Key")).toBe("admin-key");
	});

	it("rotate 成功路径：新旧 Key 均掩码，notice 保留上游文案", async () => {
		const upstream = vi.fn().mockResolvedValue(Response.json({
			ok: true,
			api_key: "m2a_new_key_aaaaaaaa",
			previous: "m2a_old_key_bbbbbbbb",
			message: "已生成新 Key 并立即生效；旧 Key 已失效，请更新下游项目",
		}));
		vi.stubGlobal("fetch", upstream);
		const payload = await rotateMusePoolApiKey(node()) as Record<string, unknown>;
		expect(payload).toMatchObject({
			ok: true,
			api_key_masked: "m2a_****aaaa",
			previous_masked: "m2a_****bbbb",
			notice: "已生成新 Key 并立即生效；旧 Key 已失效，请更新下游项目",
		});
		expect(JSON.stringify(payload)).not.toContain("m2a_new_key_aaaaaaaa");
		expect(JSON.stringify(payload)).not.toContain("m2a_old_key_bbbbbbbb");
	});

	it("rotate 在 env 管理模式下收到上游 409：换用可操作口径并保留原始原因", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(
			{ detail: "密钥由部署环境 .env 统一管理" }, { status: 409 })));
		await expect(rotateMusePoolApiKey(node())).rejects.toMatchObject({
			status: 409,
			code: "muse_pool_rotate_env_managed",
			message: expect.stringContaining("六容器一次重建"),
			details: { upstreamStatus: 409, upstreamDetail: "密钥由部署环境 .env 统一管理" },
		});
	});

	it("rotate 网络失败保持 502 传输错误语义", async () => {
		vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
		await expect(rotateMusePoolApiKey(node())).rejects
			.toMatchObject({ status: 502, code: "muse_pool_upstream_unavailable" });
	});
});

describe("fetchMusePoolModels", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("reads the OpenAI-compatible model list from the authenticated /v1/models endpoint", async () => {
		fetchWithHttpDebugLog.mockResolvedValueOnce(modelsResponse());

		const rows = await fetchMusePoolModels(env, { fresh: true });

		expect(rows).toEqual([
			{ id: "muse-spark", description: "Muse Spark —— 对话" },
			{ id: "muse-image" },
		]);
		const [context, url, init] = fetchWithHttpDebugLog.mock.calls[0] as unknown as [
			unknown, string, RequestInit,
		];
		expect(context).toEqual({ env });
		expect(url).toBe("http://muse-pool.test:18610/v1/models");
		expect(init.method).toBe("GET");
		expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
	});

	it("reuses the cached list and refreshes only when asked", async () => {
		fetchWithHttpDebugLog.mockImplementation(async () => modelsResponse());
		await fetchMusePoolModels(env, { fresh: true });
		fetchWithHttpDebugLog.mockClear();

		await Promise.all([fetchMusePoolModels(env), fetchMusePoolModels(env)]);
		expect(fetchWithHttpDebugLog).not.toHaveBeenCalled();

		await fetchMusePoolModels(env, { fresh: true });
		expect(fetchWithHttpDebugLog).toHaveBeenCalledTimes(1);
	});

	it("refreshes an expired list once for concurrent readers", async () => {
		fetchWithHttpDebugLog.mockImplementation(async () => modelsResponse());
		const now = vi.spyOn(Date, "now");
		const startedAt = Date.now();
		now.mockReturnValue(startedAt);
		await fetchMusePoolModels(env, { fresh: true });
		fetchWithHttpDebugLog.mockClear();
		now.mockReturnValue(startedAt + 6 * 60_000);

		await Promise.all([fetchMusePoolModels(env), fetchMusePoolModels(env)]);

		expect(fetchWithHttpDebugLog).toHaveBeenCalledTimes(1);
	});

	it("requires the pool to be configured", async () => {
		await expect(
			fetchMusePoolModels({ ...env, MUSE2API_API_KEY: "" } as WorkerEnv, { fresh: true }),
		).rejects.toMatchObject({ status: 500, code: "muse_pool_not_configured" });
	});

	it("reports transport failures as an explicit 502", async () => {
		fetchWithHttpDebugLog.mockRejectedValueOnce(new TypeError("fetch failed"));

		await expect(fetchMusePoolModels(env, { fresh: true })).rejects.toMatchObject({
			status: 502,
			code: "muse_pool_model_list_request_failed",
			details: expect.objectContaining({ reason: "network_error" }),
		});
	});

	it("distinguishes a rejected API key from other upstream failures", async () => {
		fetchWithHttpDebugLog.mockResolvedValueOnce(new Response("invalid api key", { status: 401 }));

		await expect(fetchMusePoolModels(env, { fresh: true })).rejects.toMatchObject({
			status: 502,
			code: "muse_pool_upstream_auth",
			details: { upstreamStatus: 401 },
		});

		fetchWithHttpDebugLog.mockResolvedValueOnce(new Response("boom", { status: 503 }));
		await expect(fetchMusePoolModels(env, { fresh: true })).rejects.toMatchObject({
			status: 502,
			code: "muse_pool_model_list_request_failed",
			details: { upstreamStatus: 503 },
		});
	});

	it("rejects a payload without the data array", async () => {
		fetchWithHttpDebugLog.mockResolvedValueOnce(new Response(JSON.stringify({ object: "list" }), { status: 200 }));

		await expect(fetchMusePoolModels(env, { fresh: true })).rejects.toMatchObject({
			status: 502,
			code: "muse_pool_model_list_invalid",
		});
	});
});

describe("resolveMusePoolMediaUrl", () => {
	it("completes relative media paths against the node address", () => {
		const relay = { baseUrl: "http://muse-pool.test:18610" };
		expect(resolveMusePoolMediaUrl(relay, "/v1/media/a.mp4")).toBe("http://muse-pool.test:18610/v1/media/a.mp4");
		expect(resolveMusePoolMediaUrl({ baseUrl: "http://host/muse" }, "/v1/media/a.png"))
			.toBe("http://host/v1/media/a.png");
	});

	it("leaves absolute, data and blob URLs untouched", () => {
		const relay = { baseUrl: "http://muse-pool.test:18610" };
		expect(resolveMusePoolMediaUrl(relay, "https://cdn.example/a.mp4")).toBe("https://cdn.example/a.mp4");
		expect(resolveMusePoolMediaUrl(relay, " data:image/png;base64,AAAA ")).toBe("data:image/png;base64,AAAA");
		expect(resolveMusePoolMediaUrl(relay, "")).toBe("");
	});
});
