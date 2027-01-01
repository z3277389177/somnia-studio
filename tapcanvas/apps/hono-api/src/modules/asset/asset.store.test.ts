import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppContext } from "../../types";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
	send: vi.fn(),
}));

vi.mock("./project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

vi.mock("./rustfs.client", async () => ({
	...await vi.importActual<typeof import("./rustfs.client")>("./rustfs.client"),
	createObjectStorageClientFromConfig: () => ({ send: hoisted.send }),
}));

import { AppError } from "../../middleware/error";
import { putAssetBytes, putAssetFile, requireAssetIo } from "./asset.store";

// 不带 req：本地公开前缀退回相对 `/assets/local`（带 req 时按请求源站补成绝对地址）。
function ctx(env: Record<string, unknown> = {}): AppContext {
	return { env, get: () => undefined, set: () => undefined } as unknown as AppContext;
}

const R2_ENV = {
	OBJECT_STORAGE_PROVIDER: "r2",
	R2_ACCESS_KEY_ID: "key",
	R2_SECRET_ACCESS_KEY: "secret",
	R2_ENDPOINT_URL: "https://account-id.r2.cloudflarestorage.com",
	R2_REGION: "auto",
	R2_BUCKET: "canvas-pro",
	R2_PUBLIC_BASE_URL: "https://files.example.com",
};

describe("asset.store 双模写入器", () => {
	let repoRoot = "";
	let assetRoot = "";
	let savedLocalPublicBase: string | undefined;

	beforeEach(async () => {
		vi.clearAllMocks();
		hoisted.send.mockResolvedValue({});
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-asset-store-"));
		assetRoot = path.join(repoRoot, "assets", "public");
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
		// 主仓 .env 可能带 LOCAL_ASSET_PUBLIC_BASE_URL；显式清掉，让「未配置 → 相对 /assets/local」断言稳定。
		savedLocalPublicBase = process.env.LOCAL_ASSET_PUBLIC_BASE_URL;
		delete process.env.LOCAL_ASSET_PUBLIC_BASE_URL;
	});

	afterEach(async () => {
		if (savedLocalPublicBase === undefined) delete process.env.LOCAL_ASSET_PUBLIC_BASE_URL;
		else process.env.LOCAL_ASSET_PUBLIC_BASE_URL = savedLocalPublicBase;
		await fs.rm(repoRoot, { recursive: true, force: true });
	});

	it("requireAssetIo：未配置对象存储时落本地而非抛错", () => {
		const io = requireAssetIo(ctx());
		expect(io.kind).toBe("local");
		if (io.kind === "local") {
			expect(io.config.rootDirectory).toBe(assetRoot);
			expect(io.publicBase).toBe("/assets/local");
		}
	});

	it("requireAssetIo：配置对象存储时走 S3", () => {
		const io = requireAssetIo(ctx(R2_ENV));
		expect(io.kind).toBe("object");
		if (io.kind === "object") {
			expect(io.config.bucket).toBe("canvas-pro");
			expect(io.publicBase).toBe("https://files.example.com");
		}
	});

	it("putAssetBytes 本地模式：字节落 assets/public，返回 /assets/local 可读 URL", async () => {
		const io = requireAssetIo(ctx());
		const stored = await putAssetBytes({
			io,
			key: "gen/images/user-1/20270102/a.png",
			bytes: new TextEncoder().encode("png-bytes"),
			contentType: "image/png",
		});
		expect(stored).toEqual({ key: "gen/images/user-1/20270102/a.png", url: "/assets/local/gen/images/user-1/20270102/a.png" });
		expect(await fs.readFile(path.join(assetRoot, "gen/images/user-1/20270102/a.png"), "utf8")).toBe("png-bytes");
		expect(hoisted.send).not.toHaveBeenCalled();
	});

	it("putAssetBytes 对象存储模式：走 PutObject 并带 contentType/cacheControl/contentLength", async () => {
		const io = requireAssetIo(ctx(R2_ENV));
		const stored = await putAssetBytes({
			io,
			key: "gen/images/user-1/a.png",
			bytes: new Uint8Array([1, 2, 3]),
			contentType: "image/png",
		});
		expect(stored.url).toBe("https://files.example.com/gen/images/user-1/a.png");
		expect(hoisted.send).toHaveBeenCalledTimes(1);
		expect(hoisted.send.mock.calls[0]![0].input).toMatchObject({
			Bucket: "canvas-pro",
			Key: "gen/images/user-1/a.png",
			ContentType: "image/png",
			ContentLength: 3,
			CacheControl: "public, max-age=31536000, immutable",
		});
	});

	it("putAssetFile 本地模式：磁盘文件流式落盘，不整段读入堆", async () => {
		const io = requireAssetIo(ctx());
		const source = path.join(repoRoot, "big.mp4");
		await fs.writeFile(source, "video-bytes");
		const stored = await putAssetFile({
			io,
			key: "gen/videos/segments/20270102/s0.mp4",
			filePath: source,
			contentType: "video/mp4",
		});
		expect(stored.url).toBe("/assets/local/gen/videos/segments/20270102/s0.mp4");
		expect(await fs.readFile(path.join(assetRoot, "gen/videos/segments/20270102/s0.mp4"), "utf8")).toBe("video-bytes");
	});

	it("requireAssetIo：Node 运行时之外（无法解析本地目录）才抛 asset_storage_unconfigured", () => {
		hoisted.resolveProjectDataRepoRoot.mockImplementation(() => {
			throw new Error("no repo root");
		});
		let caught: unknown;
		try {
			requireAssetIo(ctx());
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(AppError);
		expect((caught as AppError).code).toBe("asset_storage_unconfigured");
	});
});
