import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SqlClient } from "../../db/db";

const hoisted = vi.hoisted(() => ({
	resolveProjectDataRepoRoot: vi.fn(),
	queryOne: vi.fn(),
}));

vi.mock("../asset/project-data-root", () => ({
	resolveProjectDataRepoRoot: hoisted.resolveProjectDataRepoRoot,
}));

vi.mock("../../db/db", async () => ({
	...await vi.importActual<typeof import("../../db/db")>("../../db/db"),
	queryOne: hoisted.queryOne,
}));

import {
	collectAssetStorageKeys,
	deleteAssetBackingFiles,
	isAssetKeyReferenced,
	runAssetGcSweep,
	TEMP_WORKSPACE_MAX_AGE_MS,
} from "./asset.gc";

function db(): SqlClient {
	return {} as SqlClient;
}

async function touch(filePath: string, ageMs: number): Promise<void> {
	await fs.mkdir(path.dirname(filePath), { recursive: true });
	await fs.writeFile(filePath, "x");
	const past = new Date(Date.now() - ageMs);
	await fs.utimes(filePath, past, past);
}

describe("asset.gc 资产删盘与孤儿清扫", () => {
	let repoRoot = "";
	let assetRoot = "";
	let tempRoot = "";

	beforeEach(async () => {
		vi.clearAllMocks();
		repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-asset-gc-"));
		assetRoot = path.join(repoRoot, "assets", "public");
		tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tapcanvas-asset-gc-tmp-"));
		hoisted.resolveProjectDataRepoRoot.mockReturnValue(repoRoot);
		process.env.TAPCANVAS_TEMP_ROOT = tempRoot;
	});

	afterEach(async () => {
		delete process.env.TAPCANVAS_TEMP_ROOT;
		await fs.rm(repoRoot, { recursive: true, force: true });
		await fs.rm(tempRoot, { recursive: true, force: true });
	});

	it("collectAssetStorageKeys：只收集 gen/ 生成物，本地与 S3 两种地址都能识别", () => {
		const storage = {
			provider: "tos" as const,
			endpoint: "https://tos-s3-cn-guangzhou.volces.com",
			region: "cn-guangzhou",
			bucket: "b",
			accessKeyId: "k",
			secretAccessKey: "s",
			publicBase: "https://cdn.test",
			forcePathStyle: false,
		};
		expect(collectAssetStorageKeys({
			url: "/assets/local/gen/images/a/1.png",
			thumbnailUrl: "https://cdn.test/gen/thumbnails/a/2.jpg",
			upload: "/assets/local/uploads/user/3.png",
			inline: "data:image/png;base64,AAAA",
			nested: { videoResults: [{ url: "https://cdn.test/gen/videos/x.mp4" }] },
		}, storage).sort()).toEqual([
			"gen/images/a/1.png",
			"gen/thumbnails/a/2.jpg",
			"gen/videos/x.mp4",
		]);
	});

	it("isAssetKeyReferenced：其他资产行或画布仍引用同一 key 时拒绝删盘", async () => {
		hoisted.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "flow-1" });
		expect(await isAssetKeyReferenced(db(), "gen/images/a/1.png", { excludeAssetId: "asset-1" })).toBe(true);
		const [, assetSql, assetBindings] = hoisted.queryOne.mock.calls[0]! as unknown as [unknown, string, unknown[]];
		expect(assetSql).toContain("FROM assets WHERE data LIKE ?");
		expect(assetBindings).toEqual(["%gen/images/a/1.png%", "asset-1"]);
		const [, flowSql] = hoisted.queryOne.mock.calls[1]! as unknown as [unknown, string];
		expect(flowSql).toContain("FROM flows WHERE data LIKE ?");
		expect(hoisted.queryOne).toHaveBeenCalledTimes(2);
		// 通配符转义：key 里的 _ 不被当成 LIKE 单字符通配；前两张表都未命中时继续查画布历史版本
		hoisted.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
		expect(await isAssetKeyReferenced(db(), "gen/images/a_b/1.png")).toBe(false);
		expect(hoisted.queryOne.mock.calls[2]![2]).toEqual(["%gen/images/a\\_b/1.png%", ""]);
		const [, versionSql] = hoisted.queryOne.mock.calls[4]! as unknown as [unknown, string];
		expect(versionSql).toContain("FROM flow_versions WHERE data LIKE ?");
	});

	it("deleteAssetBackingFiles：无共享引用时删除本地文件，有共享引用时跳过", async () => {
		await touch(path.join(assetRoot, "gen/images/a/1.png"), 0);
		await touch(path.join(assetRoot, "gen/thumbnails/a/2.jpg"), 0);
		hoisted.queryOne.mockImplementation(async (_db: unknown, sql: string, bindings: unknown[]) => {
			// 缩略图仍被另一画布引用
			if (String(bindings[0]).includes("gen/thumbnails/a/2.jpg")) return { id: "flow-9" };
			return null;
		});
		const result = await deleteAssetBackingFiles({
			db: db(),
			row: {
				id: "asset-1",
				data: JSON.stringify({ url: "/assets/local/gen/images/a/1.png", thumbnailUrl: "/assets/local/gen/thumbnails/a/2.jpg" }),
			},
			storage: null,
		});
		expect(result.deleted).toEqual(["gen/images/a/1.png"]);
		expect(result.skipped).toEqual(["gen/thumbnails/a/2.jpg"]);
		await expect(fs.stat(path.join(assetRoot, "gen/images/a/1.png"))).rejects.toThrow();
		await expect(fs.stat(path.join(assetRoot, "gen/thumbnails/a/2.jpg"))).resolves.toBeTruthy();
	});

	it("deleteAssetBackingFiles：data 损坏或行无文件时静默返回，不影响已完成的行删除", async () => {
		const result = await deleteAssetBackingFiles({ db: db(), row: { id: "asset-1", data: "{not json" }, storage: null });
		expect(result).toEqual({ deleted: [], skipped: [] });
		expect(hoisted.queryOne).not.toHaveBeenCalled();
	});

	it("runAssetGcSweep：只删超过宽限期且无引用的 gen/ 文件，保留被引用/未过期/非 gen 文件", async () => {
		const graceMs = 60_000;
		await touch(path.join(assetRoot, "gen/reference-transport/video/old.jpg"), graceMs + 60_000);
		await touch(path.join(assetRoot, "gen/images/u/staging-old.png"), graceMs + 60_000);
		await touch(path.join(assetRoot, "gen/images/u/referenced.png"), graceMs + 60_000);
		await touch(path.join(assetRoot, "gen/images/u/fresh.png"), 1_000);
		await touch(path.join(assetRoot, "uploads/user/old.png"), graceMs + 60_000);
		hoisted.queryOne.mockImplementation(async (_db: unknown, _sql: string, bindings: unknown[]) =>
			String(bindings[0]).includes("gen/images/u/referenced.png") ? { id: "flow-1" } : null);

		const report = await runAssetGcSweep({ db: db(), graceMs });

		expect(report).toMatchObject({ scanned: 3, deletedLocalFiles: 2, skippedReferenced: 1 });
		await expect(fs.stat(path.join(assetRoot, "gen/reference-transport/video/old.jpg"))).rejects.toThrow();
		await expect(fs.stat(path.join(assetRoot, "gen/images/u/staging-old.png"))).rejects.toThrow();
		await expect(fs.stat(path.join(assetRoot, "gen/images/u/referenced.png"))).resolves.toBeTruthy();
		await expect(fs.stat(path.join(assetRoot, "gen/images/u/fresh.png"))).resolves.toBeTruthy();
		await expect(fs.stat(path.join(assetRoot, "uploads/user/old.png"))).resolves.toBeTruthy();
	});

	it("runAssetGcSweep：清扫临时根下超过 1h 的残留任务目录，保留新鲜的", async () => {
		const staleDir = path.join(tempRoot, "video-split-stale");
		const freshDir = path.join(tempRoot, "video-proxy-fresh");
		await touch(path.join(staleDir, "in.mp4"), TEMP_WORKSPACE_MAX_AGE_MS + 60_000);
		await touch(path.join(freshDir, "in.mp4"), 1_000);
		// 目录年龄取目录自身 mtime（最后一次增删文件的时间）。
		const stale = new Date(Date.now() - TEMP_WORKSPACE_MAX_AGE_MS - 60_000);
		await fs.utimes(staleDir, stale, stale);

		const report = await runAssetGcSweep({ db: db(), graceMs: 60_000 });

		expect(report.deletedTempDirs).toBe(1);
		await expect(fs.stat(staleDir)).rejects.toThrow();
		await expect(fs.stat(freshDir)).resolves.toBeTruthy();
	});
});
