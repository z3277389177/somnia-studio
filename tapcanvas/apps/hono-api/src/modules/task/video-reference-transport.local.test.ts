import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppContext } from "../../types";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
}));

vi.mock("../asset/project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

import { prepareVideoReferenceTransport } from "./video-reference-transport";

const PNG_BYTES = new Uint8Array(
	Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mP4z8CAFTEMLQkAKP8/wc53yE8AAAAASUVORK5CYII=",
		"base64",
	),
);
const PNG_BASE64 = Buffer.from(PNG_BYTES).toString("base64");

const localContext = {
	env: {
		VIDEO_REFERENCE_MAX_BYTES: String(10 * 1024 * 1024),
		LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local",
	},
} as unknown as AppContext;

describe("prepareVideoReferenceTransport without object storage", () => {
	let repoRoot = "";

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-video-ref-"));
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
	});

	afterEach(async () => {
		vi.unstubAllGlobals();
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("inlines a local /assets/local reference image and persists it", async () => {
		const key = "gen/images/shot-ref.png";
		const filePath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, PNG_BYTES);
		const sourceUrl = `http://127.0.0.1:8788/assets/local/${key}`;
		const extras = {
			referenceImages: [sourceUrl],
			firstFrameUrl: sourceUrl,
			referenceMediaManifest: { images: [{ url: sourceUrl, role: "first_frame" }] },
		};

		const result = await prepareVideoReferenceTransport({
			c: localContext,
			urls: [sourceUrl],
			extras,
		});
		const dataUrl = `data:image/png;base64,${PNG_BASE64}`;
		expect(result.referenceImages).toEqual([dataUrl]);
		expect(result.firstFrameUrl).toBe(dataUrl);
		expect(result.referenceMediaManifest).toEqual({
			images: [{ url: dataUrl, role: "first_frame" }],
		});
		expect(result.videoReferenceTransport).toEqual([
			expect.objectContaining({
				originalBytes: PNG_BYTES.byteLength,
				transportBytes: PNG_BYTES.byteLength,
				transportUrl: "data:image/png;base64,<inline>",
			}),
		]);
		// 原始 extras 不被原地改写
		expect(extras.referenceImages).toEqual([sourceUrl]);
	});

	it("downloads an external reference image, stores it locally and inlines it", async () => {
		const fetchSpy = vi.fn(async () =>
			new Response(PNG_BYTES, {
				status: 200,
				headers: { "content-type": "image/png" },
			}),
		);
		vi.stubGlobal("fetch", fetchSpy);
		const extras = { referenceImages: ["https://legacy.test/ref.png"] };

		const result = await prepareVideoReferenceTransport({
			c: localContext,
			urls: ["https://legacy.test/ref.png"],
			extras,
		});

		expect(fetchSpy).toHaveBeenCalledWith(
			"https://legacy.test/ref.png",
			expect.objectContaining({ redirect: "error" }),
		);
		expect(result.referenceImages).toEqual([`data:image/png;base64,${PNG_BASE64}`]);
		const storedDir = path.join(
			repoRoot,
			"assets",
			"public",
			"gen",
			"reference-transport",
			"video",
		);
		const files = await fs.readdir(storedDir);
		expect(files.some((name) => name.endsWith(".png"))).toBe(true);
	});

	it("fails explicitly when a local reference image does not exist", async () => {
		await expect(
			prepareVideoReferenceTransport({
				c: localContext,
				urls: ["http://127.0.0.1:8788/assets/local/gen/images/missing.png"],
				extras: {},
			}),
		).rejects.toMatchObject({ code: "video_reference_transport_download_failed" });
	});

	it("still inlines local asset references when VIDEO_REFERENCE_MAX_BYTES is not configured", async () => {
		const key = "gen/images/no-limit.png";
		const filePath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, PNG_BYTES);
		const sourceUrl = `http://127.0.0.1:8788/assets/local/${key}`;
		const result = await prepareVideoReferenceTransport({
			c: {
				env: { LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local" },
			} as unknown as AppContext,
			urls: [sourceUrl],
			extras: { referenceImages: [sourceUrl] },
		});
		expect(result.referenceImages).toEqual([`data:image/png;base64,${PNG_BASE64}`]);
	});

	it("leaves smaller external public URLs untouched when no size cap is configured", async () => {
		const sourceUrl = "https://legacy.test/keep.png";
		const extras = { referenceImages: [sourceUrl] };
		const result = await prepareVideoReferenceTransport({
			c: {
				env: { LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local" },
			} as unknown as AppContext,
			urls: [sourceUrl],
			extras,
		});
		expect(result).toEqual(extras);
	});
});
