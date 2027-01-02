import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
	apiKeyAuthMiddleware: vi.fn(async (_c: unknown, next: () => Promise<void>) => {
		await next();
	}),
}));

vi.mock("../../middleware/auth", () => ({
	authMiddleware: vi.fn(async (_c: unknown, next: () => Promise<void>) => {
		await next();
	}),
	resolveAuth: vi.fn(),
	tryGetUserDbAuthState: vi.fn(),
}));

vi.mock("./apiKey.middleware", () => ({
	apiKeyAuthMiddleware: hoisted.apiKeyAuthMiddleware,
	apiKeyScopeMiddleware: vi.fn(async (_c: unknown, next: () => Promise<void>) => {
		await next();
	}),
}));

vi.mock("./apiKey.usage.repo", () => ({
	listRequestLogsByApiKey: vi.fn(),
	sumCreditsByApiKey: vi.fn(),
	listCreditLedgerByApiKey: vi.fn(),
	getApiKeyPrefixById: vi.fn(),
}));

vi.mock("../asset/project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

import type { AppEnv } from "../../types";
import { publicApiRouter } from "./apiKey.routes";

const PNG_BYTES = new Uint8Array(
	Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mP4z8CAFTEMLQkAKP8/wc53yE8AAAAASUVORK5CYII=",
		"base64",
	),
);

const TEST_ENV = {
	DB: {},
	LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local",
} as unknown as AppEnv["Bindings"];

function createApp(): Hono<AppEnv> {
	const app = new Hono<AppEnv>();
	app.route("/public", publicApiRouter);
	return app;
}

describe("GET /public/asset-download for local assets", () => {
	let repoRoot = "";

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-download-local-"));
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
		const key = "uploads/user/download.png";
		const filePath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, PNG_BYTES);
	});

	afterEach(async () => {
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("streams a same-origin local asset from disk instead of rejecting it as SSRF", async () => {
		const app = createApp();
		const url = "http://127.0.0.1:8788/assets/local/uploads/user/download.png";
		const response = await app.request(
			`/public/asset-download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent("成片.png")}`,
			{},
			TEST_ENV,
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe("image/png");
		expect(response.headers.get("content-length")).toBe(String(PNG_BYTES.byteLength));
		expect(response.headers.get("content-disposition")).toContain("attachment;");
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG_BYTES);
	});

	it("returns 404 when the local asset file is missing", async () => {
		const app = createApp();
		const url = "http://127.0.0.1:8788/assets/local/uploads/user/missing.png";
		const response = await app.request(
			`/public/asset-download?url=${encodeURIComponent(url)}`,
			{},
			TEST_ENV,
		);
		expect(response.status).toBe(404);
	});

	it("still rejects non-local loopback URLs", async () => {
		const app = createApp();
		const url = "http://127.0.0.1:8788/secret";
		const response = await app.request(
			`/public/asset-download?url=${encodeURIComponent(url)}`,
			{},
			TEST_ENV,
		);
		expect(response.status).toBe(403);
	});
});
