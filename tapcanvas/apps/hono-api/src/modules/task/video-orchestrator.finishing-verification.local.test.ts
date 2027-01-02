import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
}));

vi.mock("../asset/project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

import {
	inspectVideoFinishingOutput,
	inspectVideoFinishingSource,
	parseFfprobeJson,
	probeMediaWithLocalFfprobe,
} from "./video-orchestrator.finishing-verification";
import type { VideoFinishingContract } from "./video-orchestrator.finishing-contract";

function hasBinary(binary: string): boolean {
	try {
		execFileSync(binary, ["-version"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
}

const ffprobeAvailable = hasBinary("ffprobe") && hasBinary("ffmpeg");

describe("parseFfprobeJson", () => {
	it("maps ffprobe streams and format into finishing media facts", () => {
		const facts = parseFfprobeJson(
			JSON.stringify({
				streams: [
					{
						codec_type: "video",
						codec_name: "h264",
						width: 1920,
						height: 1080,
						avg_frame_rate: "30/1",
					},
					{ codec_type: "audio", codec_name: "aac" },
				],
				format: { duration: "96.18", size: "2000000" },
			}),
		);
		expect(facts).toEqual({
			durationSeconds: 96.18,
			width: 1920,
			height: 1080,
			videoCodec: "h264",
			audioCodec: "aac",
			fps: 30,
			sizeBytes: 2_000_000,
		});
	});

	it("returns null for invalid probe output", () => {
		expect(parseFfprobeJson("not json")).toBeNull();
		expect(parseFfprobeJson("{}")).toBeNull();
	});
});

describe.skipIf(!ffprobeAvailable)("local ffprobe finishing verification", () => {
	let repoRoot = "";
	let localVideoUrl = "";
	const context = {
		env: { LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local" },
	} as never;

	beforeAll(async () => {
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-finishing-probe-"));
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
		const key = "gen/videos/probe.mp4";
		const filePath = path.join(repoRoot, "assets", "public", ...key.split("/"));
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		execFileSync("ffmpeg", [
			"-y",
			"-v",
			"error",
			"-f",
			"lavfi",
			"-i",
			"color=c=green:s=320x240:d=0.6",
			"-r",
			"25",
			"-t",
			"0.6",
			"-pix_fmt",
			"yuv420p",
			"-c:v",
			"libx264",
			"-preset",
			"ultrafast",
			filePath,
		]);
		// 故意使用前端 5175 前缀，验证默认探测会映射磁盘直读而不是 HTTP 回环。
		localVideoUrl = `http://127.0.0.1:5175/assets/local/${key}`;
	});

	afterAll(async () => {
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("probes a local asset through the filesystem instead of looping back over HTTP", async () => {
		const facts = await probeMediaWithLocalFfprobe(
			{ url: localVideoUrl, timeoutMs: 15_000 },
			context,
		);
		expect(facts).toMatchObject({
			width: 320,
			height: 240,
			videoCodec: "h264",
			audioCodec: "",
		});
		expect(facts?.durationSeconds ?? 0).toBeGreaterThan(0.4);
		expect(facts?.fps ?? 0).toBeCloseTo(25, 1);
		expect(facts?.sizeBytes ?? 0).toBeGreaterThan(0);
	});

	it("completes finishing inspection with the default local probe", async () => {
		const contract: VideoFinishingContract = {
			kind: "video_enhance",
			modelKey: "volc-enhance-video",
			toolVersion: "professional",
			scene: "short_series",
			resolution: "320x240",
			fps: 25,
			billingSpecKey: "professional:320x240:lte30",
		};
		const clips = [
			{
				clipIndex: 0,
				expectedDurationSeconds: 0.6,
				videoUrl: localVideoUrl,
				requiresAudio: false,
			},
		];
		const result = await inspectVideoFinishingOutput({
			contract,
			expectedSourceDurationSeconds: 0.6,
			sourceResolution: "320x240",
			sourceVideoUrl: localVideoUrl,
			masterVideoUrl: localVideoUrl,
			clips,
			verifiedAt: "2027-01-01T00:00:00.000Z",
			c: context,
		});
		expect(result).toMatchObject({
			state: "complete",
			verification: { satisfied: true, missingCriteria: [] },
		});
	});

	it("reports pending when the source file cannot be probed", async () => {
		await expect(
			inspectVideoFinishingSource({
				sourceVideoUrl: "http://127.0.0.1:8788/assets/local/gen/videos/missing.mp4",
				expectedDurationSeconds: 1,
				c: context,
			}),
		).resolves.toEqual({
			state: "pending",
			reason: "source_media_probe_unavailable",
		});
	});
});
