import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { AppContext } from "../../types";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
}));

vi.mock("../asset/project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

import { concatVideosFromUrls, muxAudioOntoVideo } from "./video-concat";

function hasBinary(binary: string): boolean {
	try {
		execFileSync(binary, ["-version"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
}

const ffmpegAvailable = hasBinary("ffmpeg") && hasBinary("ffprobe");

const localContext = {
	env: {
		LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local",
	},
} as unknown as AppContext;

describe.skipIf(!ffmpegAvailable)("server-side concat & mux without object storage", () => {
	let repoRoot = "";
	let clipOneUrl = "";
	let clipTwoUrl = "";
	let audioUrl = "";

	beforeAll(async () => {
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-concat-local-"));
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
		const publicDir = path.join(repoRoot, "assets", "public", "gen", "videos", "test");
		await fs.mkdir(publicDir, { recursive: true });
		const clipOnePath = path.join(publicDir, "clip-1.mp4");
		const clipTwoPath = path.join(publicDir, "clip-2.mp4");
		const audioPath = path.join(publicDir, "voice.mp3");
		for (const [file, color] of [
			[clipOnePath, "red"],
			[clipTwoPath, "blue"],
		] as const) {
			execFileSync("ffmpeg", [
				"-y",
				"-v",
				"error",
				"-f",
				"lavfi",
				"-i",
				`color=c=${color}:s=160x120:d=0.6`,
				"-pix_fmt",
				"yuv420p",
				"-c:v",
				"libx264",
				"-preset",
				"ultrafast",
				"-movflags",
				"+faststart",
				file,
			]);
		}
		execFileSync("ffmpeg", [
			"-y",
			"-v",
			"error",
			"-f",
			"lavfi",
			"-i",
			"sine=frequency=440:duration=0.6",
			"-c:a",
			"libmp3lame",
			audioPath,
		]);
		// 与本机资产的公开前缀一致；处理时必须走磁盘直读，而不是 HTTP 回环。
		clipOneUrl = `http://127.0.0.1:8788/assets/local/gen/videos/test/clip-1.mp4`;
		clipTwoUrl = `http://127.0.0.1:8788/assets/local/gen/videos/test/clip-2.mp4`;
		audioUrl = `http://127.0.0.1:8788/assets/local/gen/videos/test/voice.mp3`;
	});

	afterAll(async () => {
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("concatenates local clips with ffmpeg and writes the output into assets/public", async () => {
		const result = await concatVideosFromUrls(
			localContext,
			"user-1",
			[clipOneUrl, clipTwoUrl],
			"final.mp4",
			"16:9",
			{ allowLocalMediaProcessing: true },
		);

		expect(result.clipCount).toBe(2);
		expect(result.joinMode).toBe("hard_cut");
		expect(result.url).toMatch(
			/^http:\/\/127\.0\.0\.1:8788\/assets\/local\/gen\/videos\/user-1\/\d{8}\/[0-9a-f-]+\.mp4$/,
		);
		expect(result.bytes).toBeGreaterThan(0);
		const key = result.url.slice("http://127.0.0.1:8788/assets/local/".length);
		const outPath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		expect((await fs.stat(outPath)).size).toBe(result.bytes);
	});

	it("muxes an audio track onto a local video and stores the output locally", async () => {
		const result = await muxAudioOntoVideo(localContext, "user-1", {
			videoUrl: clipOneUrl,
			audioUrl,
			mode: "mix",
		});

		expect(result.url).toMatch(
			/^http:\/\/127\.0\.0\.1:8788\/assets\/local\/gen\/videos\/user-1\/\d{8}\/[0-9a-f-]+\.mp4$/,
		);
		expect(result.bytes).toBeGreaterThan(0);
		expect(result.durationSec).toBeGreaterThan(0);
		const key = result.url.slice("http://127.0.0.1:8788/assets/local/".length);
		const outPath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		expect((await fs.stat(outPath)).size).toBe(result.bytes);
	});
});
