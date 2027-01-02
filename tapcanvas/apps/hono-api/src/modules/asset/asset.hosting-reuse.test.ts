import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppContext } from "../../types";

const mocks = vi.hoisted(() => ({
	createAssetRow: vi.fn(),
	findGeneratedAssetBySourceUrl: vi.fn(),
	updateAssetDataRow: vi.fn(),
	resolveProjectDataRepoRoot: vi.fn(),
}));

vi.mock("./asset.repo", () => ({
	createAssetRow: mocks.createAssetRow,
	findGeneratedAssetBySourceUrl: mocks.findGeneratedAssetBySourceUrl,
	updateAssetDataRow: mocks.updateAssetDataRow,
}));

vi.mock("./project-data-root", () => ({
	resolveProjectDataRepoRoot: mocks.resolveProjectDataRepoRoot,
}));

import { hostTaskAssetsInWorker } from "./asset.hosting";

function context(): AppContext {
	return {
		env: {
			DB: {},
		},
		req: {
			url: "http://localhost:8788/tasks/run",
			header: () => undefined,
		},
	} as unknown as AppContext;
}

describe("generation asset hosting reuse", () => {
	let repoRoot = "";

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-hosting-reuse-"));
		mocks.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
		const now = "2026-08-20T00:00:00.000Z";
		mocks.findGeneratedAssetBySourceUrl.mockResolvedValue({
			id: "asset-1",
			name: "Image",
			data: JSON.stringify({
				kind: "generation",
				type: "image",
				url: "http://localhost:8788/assets/local/gen/images/hosted.png",
				thumbnailUrl: null,
				sourceUrl: "https://provider.example.com/output.png",
			}),
			owner_id: "user-1",
			project_id: "project-1",
			created_at: now,
			updated_at: now,
		});
	});

	afterEach(async () => {
		vi.unstubAllGlobals();
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("returns a reused hosted asset instead of dropping it from the task result", async () => {
		const result = await hostTaskAssetsInWorker({
			c: context(),
			userId: "user-1",
			assets: [{
				type: "image",
				url: "https://provider.example.com/output.png",
			}],
			meta: {
				taskId: "task-1",
				generationContext: { projectId: "project-1" },
			},
		});

		expect(result).toEqual([{
			type: "image",
			url: "http://localhost:8788/assets/local/gen/images/hosted.png",
			thumbnailUrl: null,
			assetId: "asset-1",
		}]);
		expect(mocks.createAssetRow).not.toHaveBeenCalled();
		expect(mocks.updateAssetDataRow).not.toHaveBeenCalled();
	});

	it("persists same-origin Muse media proxy URLs into local asset storage when no object storage is configured", async () => {
		mocks.findGeneratedAssetBySourceUrl.mockResolvedValue(null);
		mocks.createAssetRow.mockResolvedValue({ id: "asset-proxy" });
		const videoBytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
		const pngBytes = new Uint8Array(
			Buffer.from(
				"iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mP4z8CAFTEMLQkAKP8/wc53yE8AAAAASUVORK5CYII=",
				"base64",
			),
		);
		const fetchSpy = vi.fn(async (input: unknown) => {
			const url =
				typeof input === "string"
					? input
					: input instanceof Request
						? input.url
						: String(input);
			if (url.endsWith("/thumbnail")) {
				return new Response(pngBytes, { status: 200, headers: { "content-type": "image/png" } });
			}
			return new Response(videoBytes, { status: 200, headers: { "content-type": "video/mp4" } });
		});
		vi.stubGlobal("fetch", fetchSpy);
		try {
			const result = await hostTaskAssetsInWorker({
				c: context(),
				userId: "user-1",
				assets: [{
					type: "video",
					url: "http://localhost:8788/assets/muse/clip123.mp4",
					thumbnailUrl: "http://localhost:8788/assets/muse/clip123.mp4/thumbnail",
				}],
				meta: { taskId: "task-proxy" },
			});
			const [asset] = result;
			expect(asset?.type).toBe("video");
			expect(asset?.url).toMatch(
				/^http:\/\/localhost:8788\/assets\/local\/gen\/videos\/user-1\/\d{8}\/[0-9a-f-]+\.mp4$/,
			);
			expect(asset?.thumbnailUrl).toMatch(
				/^http:\/\/localhost:8788\/assets\/local\/gen\/thumbnails\/user-1\/\d{8}\/[0-9a-f-]+\.png$/,
			);
			expect(asset?.assetId).toBe("asset-proxy");
			expect(fetchSpy).toHaveBeenCalledTimes(2);
			const url = asset!.url;
			const key = url.slice("http://localhost:8788/assets/local/".length);
			const stored = await fs.readFile(path.join(repoRoot, "assets", "public", ...key.split("/")));
			expect(new Uint8Array(stored)).toEqual(videoBytes);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("keeps the proxy URL when Muse media can no longer be fetched", async () => {
		mocks.findGeneratedAssetBySourceUrl.mockResolvedValue(null);
		mocks.createAssetRow.mockResolvedValue({ id: "asset-fallback" });
		const fetchSpy = vi.fn(async () => {
			throw new Error("muse2api media gone");
		});
		vi.stubGlobal("fetch", fetchSpy);
		try {
			const result = await hostTaskAssetsInWorker({
				c: context(),
				userId: "user-1",
				assets: [{ type: "image", url: "http://localhost:8788/assets/muse/gone.png" }],
				meta: { taskId: "task-gone" },
			});
			expect(result).toEqual([{
				type: "image",
				url: "http://localhost:8788/assets/muse/gone.png",
				assetId: "asset-fallback",
			}]);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
