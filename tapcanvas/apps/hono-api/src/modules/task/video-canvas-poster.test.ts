import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
	extractVideoPosterToLocalStorage: vi.fn(),
}));

vi.mock("../asset/project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

vi.mock("../asset/asset.video-poster", async () => ({
	...await vi.importActual<typeof import("../asset/asset.video-poster")>("../asset/asset.video-poster"),
	extractVideoPosterToLocalStorage: hoisted.extractVideoPosterToLocalStorage,
}));

import type { AppContext } from "../../types";
import {
	applyGeneratedVideoPoster,
	hasPersistedVideoPoster,
	readVideoInputPosterUrl,
	resolveCanvasVideoPoster,
} from "./video-canvas-poster";

const storageConfig = {
	provider: "tos" as const,
	endpoint: "https://tos.example.test",
	region: "test",
	bucket: "tapcanvas",
	accessKeyId: "test",
	secretAccessKey: "test",
	publicBase: "https://assets.example.test",
	forcePathStyle: false,
};

describe("video-canvas-poster", () => {
	let repoRoot = "";

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-video-poster-"));
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
	});

	afterEach(async () => {
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("uses the first real input image as the visible placeholder poster", () => {
		expect(readVideoInputPosterUrl({
			referenceImages: ["", "https://assets.example.test/keyframe.png"],
		})).toBe("https://assets.example.test/keyframe.png");
		expect(readVideoInputPosterUrl({
			videoInputPosterUrl: "https://assets.example.test/pinned.png",
			referenceImages: ["https://assets.example.test/fallback.png"],
		})).toBe("https://assets.example.test/pinned.png");
	});

	it("recognizes output thumbnails and inline posters as persisted poster evidence", () => {
		expect(hasPersistedVideoPoster({ videoThumbnailUrl: "https://assets.example.test/poster.jpg" })).toBe(true);
		expect(hasPersistedVideoPoster({ videoResults: [{ posterInline: "data:image/jpeg;base64,abc" }] })).toBe(true);
		expect(hasPersistedVideoPoster({ videoResults: [{ url: "https://assets.example.test/video.mp4" }] })).toBe(false);
	});

	it("extracts a first-frame poster from an already-hosted successful video", async () => {
		const extractPoster = vi.fn().mockResolvedValue({
			posterKey: "gen/video-posters/poster.jpg",
			posterUrl: "https://assets.example.test/gen/video-posters/poster.jpg",
		});
		const c = { env: {} } as AppContext;
		const resolved = await resolveCanvasVideoPoster({
			c,
			userId: "user-1",
			videoUrl: "https://assets.example.test/gen/videos/video.mp4",
		}, {
			resolveStorageConfig: () => storageConfig,
			extractObjectKey: () => "gen/videos/video.mp4",
			extractPoster,
		});

		expect(resolved).toEqual({
			thumbnailUrl: "https://assets.example.test/gen/video-posters/poster.jpg",
			posterInline: null,
			source: "generated_first_frame",
			errorMessage: null,
		});
		expect(extractPoster).toHaveBeenCalledWith(expect.objectContaining({
			storage: storageConfig,
			videoR2Key: "gen/videos/video.mp4",
			userId: "user-1",
			timeoutMs: 30_000,
		}));
	});

	it("reads a local-mode video straight from disk and lands the poster on local storage", async () => {
		const videoPath = path.join(repoRoot, "assets", "public", "gen", "videos", "local.mp4");
		await fs.mkdir(path.dirname(videoPath), { recursive: true });
		await fs.writeFile(videoPath, "fake-mp4");
		hoisted.extractVideoPosterToLocalStorage.mockResolvedValue({
			url: "/assets/local/gen/thumbnails/user-1/20260102/poster.jpg",
			inline: "data:image/jpeg;base64,abc",
		});
		const c = { env: {} } as AppContext;

		const resolved = await resolveCanvasVideoPoster({
			c,
			userId: "user-1",
			videoUrl: "/assets/local/gen/videos/local.mp4",
		});

		expect(resolved).toEqual({
			thumbnailUrl: "/assets/local/gen/thumbnails/user-1/20260102/poster.jpg",
			posterInline: "data:image/jpeg;base64,abc",
			source: "generated_first_frame",
			errorMessage: null,
		});
		expect(hoisted.extractVideoPosterToLocalStorage).toHaveBeenCalledWith(expect.objectContaining({
			userId: "user-1",
			videoFilePath: videoPath,
			publicBase: "/assets/local",
		}));
	});

	it("reports explicit diagnostics when no storage is configured at all", async () => {
		hoisted.resolveProjectDataRepoRoot.mockReturnValue("");
		const resolved = await resolveCanvasVideoPoster({
			c: { env: {} } as AppContext,
			userId: "user-1",
			videoUrl: "https://assets.example.test/gen/videos/video.mp4",
		}, {
			resolveStorageConfig: () => null,
			extractObjectKey: () => null,
			extractPoster: vi.fn(),
		});
		expect(resolved).toEqual({
			thumbnailUrl: null,
			posterInline: null,
			source: "unavailable",
			errorMessage: "video_poster_storage_not_configured",
		});
	});

	it("preserves the successful video and returns explicit poster diagnostics when extraction fails", async () => {
		const resolved = await resolveCanvasVideoPoster({
			c: { env: {} } as AppContext,
			userId: "user-1",
			videoUrl: "https://assets.example.test/gen/videos/video.mp4",
		}, {
			resolveStorageConfig: () => storageConfig,
			extractObjectKey: () => "gen/videos/video.mp4",
			extractPoster: vi.fn().mockRejectedValue(new Error("media worker unavailable")),
		});
		expect(resolved).toMatchObject({
			thumbnailUrl: null,
			source: "unavailable",
			errorMessage: "media worker unavailable",
		});
	});

	it("writes a generated poster into both the root field and active video result", () => {
		const next = applyGeneratedVideoPoster({
			videoResults: [{ url: "https://assets.example.test/video.mp4" }],
			videoPrimaryIndex: 0,
			videoPosterBackfillError: "old error",
		}, {
			thumbnailUrl: "https://assets.example.test/poster.jpg",
			posterInline: null,
			source: "generated_first_frame",
			errorMessage: null,
		});
		expect(next).toMatchObject({
			videoThumbnailUrl: "https://assets.example.test/poster.jpg",
			videoResults: [{
				url: "https://assets.example.test/video.mp4",
				thumbnailUrl: "https://assets.example.test/poster.jpg",
			}],
			videoPosterBackfillStatus: "ready",
			videoPosterSource: "generated_first_frame",
		});
		expect(next).not.toHaveProperty("videoPosterBackfillError");
	});
});
