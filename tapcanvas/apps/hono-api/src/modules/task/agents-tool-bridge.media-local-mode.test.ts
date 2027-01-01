import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppContext } from "../../types";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
	createAssetRow: vi.fn(),
}));

vi.mock("../asset/project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

// 关键：整个测试文件不配置对象存储，媒体工具必须全部落本地盘。
vi.mock("../asset/rustfs.client", async () => ({
	...await vi.importActual<typeof import("../asset/rustfs.client")>("../asset/rustfs.client"),
	resolveObjectStorageConfig: () => null,
	createObjectStorageClientFromConfig: vi.fn(() => {
		throw new Error("local mode must never construct an S3 client");
	}),
}));

vi.mock("../asset/asset.repo", () => ({
	createAssetRow: hoisted.createAssetRow,
}));

// ffmpeg/ffprobe 不真跑：ffmpeg 把最后一位参数当作输出文件写入假帧，ffprobe 返回 30s。
vi.mock("node:child_process", () => ({
	execFile: (cmd: string, args: unknown, opts: unknown, cb?: unknown) => {
		const callback = (typeof opts === "function" ? opts : cb) as (
			err: Error | null,
			stdout: string,
			stderr: string,
		) => void;
		const argv = args as string[];
		if (cmd === "ffprobe") {
			callback(null, argv.includes("stream=width") ? "1280x720\n" : "30.0\n", "");
			return;
		}
		const outFile = argv[argv.length - 1]!;
		fs.writeFile(outFile, Buffer.from("fake-media-bytes"))
			.then(() => callback(null, "", ""))
			.catch((error) => callback(error as Error, "", ""));
	},
}));

import { parseBlockingDiagram, storeBlockingDiagram } from "./agents-tool-bridge.blocking-diagram";
import { extractLastFrameToImage } from "./agents-tool-bridge.extract-last-frame";
import {
	splitVideoUrlToSegments,
	transcodeToUnderstandingProxy,
} from "./agents-tool-bridge.video-split-io";

// 不带 req：本地公开前缀退回相对 `/assets/local`，与「服务端内部调用 / 定时任务」场景一致。
function ctx(env: Record<string, unknown> = {}): AppContext {
	return { env, get: () => undefined, set: () => undefined } as unknown as AppContext;
}

describe("媒体工具本地降级（无对象存储全部落本地盘）", () => {
	let repoRoot = "";
	let assetRoot = "";
	let savedLocalPublicBase: string | undefined;

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-media-local-"));
		assetRoot = path.join(repoRoot, "assets", "public");
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
		hoisted.createAssetRow.mockResolvedValue({ id: "asset-1" });
		await fs.mkdir(path.join(assetRoot, "gen", "videos"), { recursive: true });
		await fs.writeFile(path.join(assetRoot, "gen", "videos", "clip.mp4"), "local-video");
		// 主仓 vitest 会加载真实 .env 的 LOCAL_ASSET_PUBLIC_BASE_URL；这里显式清掉，
		// 让「未配置公开前缀 → 相对 /assets/local」的断言在任何环境都成立。
		savedLocalPublicBase = process.env.LOCAL_ASSET_PUBLIC_BASE_URL;
		delete process.env.LOCAL_ASSET_PUBLIC_BASE_URL;
	});

	afterEach(async () => {
		if (savedLocalPublicBase === undefined) delete process.env.LOCAL_ASSET_PUBLIC_BASE_URL;
		else process.env.LOCAL_ASSET_PUBLIC_BASE_URL = savedLocalPublicBase;
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("extract-last-frame：本机视频直接读盘抽帧，产物落本地并返回 /assets/local 可读 URL", async () => {
		const result = await extractLastFrameToImage({
			c: ctx(),
			ownerId: "user-1",
			row: null,
			bodyArgs: { videoUrl: "/assets/local/gen/videos/clip.mp4" },
		});

		expect(result.ok).toBe(true);
		expect(hoisted.createAssetRow).toHaveBeenCalledTimes(1);
		const createdData = (hoisted.createAssetRow.mock.calls[0]![2] as { data: { url: string } }).data;
		expect(createdData).toMatchObject({ taskKind: "extract_last_frame" });
		expect(createdData.url.startsWith("/assets/local/gen/images/lastframe/")).toBe(true);
		const written = path.join(assetRoot, createdData.url.slice("/assets/local/".length));
		expect(await fs.readFile(written, "utf8")).toBe("fake-media-bytes");
	});

	it("split-video：不再抛 object_storage_not_configured，各段落本地并返回本地 URL", async () => {
		const segments = await splitVideoUrlToSegments({
			c: ctx(),
			sourceUrl: "/assets/local/gen/videos/clip.mp4",
			durationSec: 30,
			maxSegSec: 15,
		});

		expect(segments).toHaveLength(2);
		for (const seg of segments) {
			expect(seg.url.startsWith("/assets/local/gen/videos/segments/")).toBe(true);
			expect(seg.url.endsWith(`_s${seg.index}.mp4`)).toBe(true);
			const written = path.join(assetRoot, seg.url.slice("/assets/local/".length));
			expect(await fs.readFile(written, "utf8")).toBe("fake-media-bytes");
		}
	});

	it("understanding-proxy：本地模式同样能产出代理片并带 key", async () => {
		const proxy = await transcodeToUnderstandingProxy({
			c: ctx({ LOCAL_ASSET_PUBLIC_BASE_URL: "http://127.0.0.1:8788/assets/local" }),
			sourceUrl: "/assets/local/gen/videos/clip.mp4",
		});
		expect(proxy.key.startsWith("gen/videos/proxies/")).toBe(true);
		expect(proxy.url).toBe(`http://127.0.0.1:8788/assets/local/${proxy.key}`);
		expect(proxy.sizeBytes).toBe("fake-media-bytes".length);
	});

	it("blocking-diagram staging：站位图直接落本地盘", async () => {
		const plan = parseBlockingDiagram({ characters: [{ name: "孟川", at: [0.3, 0.6] }] });
		const stored = await storeBlockingDiagram({
			c: ctx(),
			requestUserId: "user-1",
			plan,
			contentHash: "abc123",
		});
		expect(stored.key).toMatch(/^gen\/images\/user-1\/\d{8}\/staging-abc123\.png$/);
		expect(stored.imageUrl).toBe(`/assets/local/${stored.key}`);
		const png = await fs.readFile(path.join(assetRoot, stored.key));
		expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
	});
});
