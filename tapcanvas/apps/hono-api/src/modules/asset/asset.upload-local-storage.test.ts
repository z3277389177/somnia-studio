import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

import type { AppContext, AppEnv, WorkerEnv } from "../../types";

const TEST_USER_ID = "upload-local-user";

const { authMiddleware, resolveProjectDataRepoRoot, createAssetRow } = vi.hoisted(() => ({
	authMiddleware: vi.fn(async (context: AppContext, next: () => Promise<void>) => {
		context.set("userId", TEST_USER_ID);
		await next();
	}),
	resolveProjectDataRepoRoot: vi.fn(() => ""),
	createAssetRow: vi.fn(async (_db: unknown, _userId: string, input: { name: string; data: unknown }) => ({
		id: "upload-local-asset",
		name: input.name,
		data: JSON.stringify(input.data),
		created_at: "2026-12-23T00:00:00.000Z",
		updated_at: "2026-12-23T00:00:00.000Z",
		owner_id: TEST_USER_ID,
		project_id: null,
	})),
}));

vi.mock("../../middleware/auth", () => ({
	authMiddleware,
	resolveAuth: vi.fn(),
	tryGetUserDbAuthState: vi.fn(),
}));

vi.mock("../project/project.repo", () => ({
	getProjectForOwner: vi.fn(),
}));

vi.mock("./project-data-root", () => ({
	resolveProjectDataRepoRoot,
}));

vi.mock("./asset.repo", () => ({
	createAssetRow,
	deleteAssetRow: vi.fn(),
	deleteBookPointerAssetsForUser: vi.fn(),
	getAssetByIdForUser: vi.fn(),
	getGlobalAssetByName: vi.fn(),
	listAssetsForUser: vi.fn(),
	listAssetsForUserByKind: vi.fn(),
	listPublicAssets: vi.fn(),
	listPublishRecordAssets: vi.fn(),
	listProjectsTvInfo: vi.fn(),
	renameAssetRow: vi.fn(),
	updateAssetDataRow: vi.fn(),
}));

import { assetRouter } from "./asset.routes";

// 8×8 纯红 PNG。
const PNG_BYTES = new Uint8Array(
	Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mP4z8CAFTEMLQkAKP8/wc53yE8AAAAASUVORK5CYII=",
		"base64",
	),
);

const TEST_ENV: WorkerEnv = {
	DB: Object.create(null) as WorkerEnv["DB"],
	JWT_SECRET: "upload-local-test-secret",
};

type UploadedAsset = {
	data: {
		kind: string;
		type: string;
		url: string;
		key: string;
		contentType: string;
		size: number | null;
		originalName: string | null;
		taskKind: string | null;
	};
};

function createApp(): Hono<AppEnv> {
	const app = new Hono<AppEnv>();
	app.route("/assets", assetRouter);
	return app;
}

function toRequestBody(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

describe("assetRouter POST /assets/upload without object storage", () => {
	let repoRoot = "";

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-upload-local-"));
		resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
	});

	afterEach(async () => {
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("stores a multipart image upload on local disk and serves it back via GET /assets/local/*", async () => {
		const app = createApp();
		const form = new FormData();
		form.set("file", new File([PNG_BYTES], "clipboard.png", { type: "image/png" }));
		form.set("name", "首页参考图-clipboard.png");
		form.set("taskKind", "home_reference_image");

		const response = await app.request("/assets/upload", { method: "POST", body: form }, TEST_ENV);
		const payload = (await response.json()) as UploadedAsset;

		expect(response.status, JSON.stringify(payload)).toBe(200);
		expect(payload.data).toMatchObject({
			kind: "upload",
			type: "image",
			contentType: "image/png",
			size: PNG_BYTES.byteLength,
			originalName: "clipboard.png",
			taskKind: "home_reference_image",
		});
		expect(payload.data.key).toMatch(/^uploads\/user\/upload-local-user\/\d{8}\/[0-9a-f-]+\.png$/);
		expect(payload.data.url).toBe(`http://localhost/assets/local/${payload.data.key}`);
		expect(createAssetRow).toHaveBeenCalledTimes(1);

		const storedPath = path.join(repoRoot, "assets", "public", ...payload.data.key.split("/"));
		expect(new Uint8Array(await fs.readFile(storedPath))).toEqual(PNG_BYTES);

		const served = await app.request(`/assets/local/${payload.data.key}`, {}, TEST_ENV);
		expect(served.status).toBe(200);
		expect(served.headers.get("content-type")).toBe("image/png");
		expect(served.headers.get("access-control-allow-origin")).toBe("*");
		expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG_BYTES);

		const partial = await app.request(
			`/assets/local/${payload.data.key}`,
			{ headers: { range: "bytes=0-7" } },
			TEST_ENV,
		);
		expect(partial.status).toBe(206);
		expect(partial.headers.get("content-range")).toBe(`bytes 0-7/${PNG_BYTES.byteLength}`);
		expect(new Uint8Array(await partial.arrayBuffer())).toEqual(PNG_BYTES.slice(0, 8));
	});

	it("stores a raw-body upload the same way", async () => {
		const app = createApp();
		const response = await app.request(
			"/assets/upload?name=reference.png",
			{
				method: "POST",
				headers: { "content-type": "image/png", "x-file-name": "reference.png" },
				body: toRequestBody(PNG_BYTES),
			},
			TEST_ENV,
		);
		const payload = (await response.json()) as UploadedAsset;

		expect(response.status, JSON.stringify(payload)).toBe(200);
		expect(payload.data.url).toBe(`http://localhost/assets/local/${payload.data.key}`);

		const served = await app.request(`/assets/local/${payload.data.key}`, {}, TEST_ENV);
		expect(served.status).toBe(200);
		expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG_BYTES);
	});

	it("builds URLs on the configured local public base when present", async () => {
		const app = createApp();
		const response = await app.request(
			"/assets/upload",
			{
				method: "POST",
				headers: { "content-type": "image/png" },
				body: toRequestBody(PNG_BYTES),
			},
			{ ...TEST_ENV, LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local" },
		);
		const payload = (await response.json()) as UploadedAsset;

		expect(response.status, JSON.stringify(payload)).toBe(200);
		expect(payload.data.url).toBe(`http://127.0.0.1:8788/assets/local/${payload.data.key}`);
	});

	it("rejects a raw upload declared larger than the configured limit before streaming", async () => {
		const app = createApp();
		const body = new Uint8Array(2048).fill(7);
		const response = await app.request(
			"/assets/upload",
			{
				method: "POST",
				headers: { "content-type": "image/png", "x-file-name": "big.png" },
				body: toRequestBody(body),
			},
			{ ...TEST_ENV, ASSET_UPLOAD_MAX_BYTES: "1024" } as WorkerEnv,
		);
		expect(response.status).toBe(413);
		const payload = (await response.json()) as { error: string };
		expect(payload.error).toContain("file is too large");
		expect(createAssetRow).not.toHaveBeenCalled();
	});

	it("streams a multi-megabyte raw upload straight to local disk", async () => {
		const app = createApp();
		const body = new Uint8Array(1024 * 1024).fill(9);
		const response = await app.request(
			"/assets/upload?name=large.png",
			{
				method: "POST",
				headers: { "content-type": "image/png", "x-file-name": "large.png" },
				body: toRequestBody(body),
			},
			TEST_ENV,
		);
		const payload = (await response.json()) as UploadedAsset;
		expect(response.status, JSON.stringify(payload)).toBe(200);
		expect(payload.data.size).toBe(body.byteLength);
		const storedPath = path.join(repoRoot, "assets", "public", ...payload.data.key.split("/"));
		expect((await fs.stat(storedPath)).size).toBe(body.byteLength);
	});

	it("enforces the configured limit while streaming without a content-length header", async () => {
		const app = createApp();
		const chunks = [new Uint8Array(700).fill(1), new Uint8Array(700).fill(2)];
		let index = 0;
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				if (index >= chunks.length) {
					controller.close();
					return;
				}
				controller.enqueue(chunks[index]!);
				index += 1;
			},
		});
		const response = await app.request(
			"/assets/upload?name=streamed.png",
			{
				method: "POST",
				headers: { "content-type": "image/png", "x-file-name": "streamed.png" },
				body: stream,
				// Node fetch 要求流式请求体声明 half duplex。
				duplex: "half",
			} as RequestInit,
			{ ...TEST_ENV, ASSET_UPLOAD_MAX_BYTES: "1024" } as WorkerEnv,
		);
		expect(response.status).toBe(413);
		expect(createAssetRow).not.toHaveBeenCalled();
	});
});
