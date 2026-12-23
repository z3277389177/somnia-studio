import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerEnv } from "../../types";

const { fetchWithHttpDebugLog } = vi.hoisted(() => ({
	fetchWithHttpDebugLog: vi.fn(),
}));

vi.mock("../../httpDebugLog", () => ({
	fetchWithHttpDebugLog,
}));

import {
	fetchMusePoolModels,
	readMusePoolRelay,
	resolveMusePoolMediaUrl,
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
