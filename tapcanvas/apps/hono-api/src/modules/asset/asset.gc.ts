import { readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { DeleteObjectCommand } from "@aws-sdk/client-s3";

import type { SqlClient } from "../../db/db";
import { queryOne } from "../../db/db";
import { resolveLocalAssetKey } from "./asset.io";
import { resolveLocalAssetStorageConfig } from "./local-asset-storage";
import {
	createObjectStorageClientFromConfig,
	extractObjectStorageObjectKey,
	type ObjectStorageConfig,
} from "./rustfs.client";

export const ASSET_GC_GRACE_MS = 24 * 60 * 60 * 1000;
export const ASSET_GC_INTERVAL_MS = 60 * 60 * 1000;
export const TEMP_WORKSPACE_MAX_AGE_MS = 60 * 60 * 1000;
const ASSET_GC_INITIAL_DELAY_MS = 10_000;
const MAX_DELETES_PER_RUN = 500;

/** 只有生成物目录参与删盘/GC；用户上传、项目素材等其他前缀一律不碰。 */
const GC_PREFIX = "gen/";

export type AssetGcSweepReport = {
	scanned: number;
	deletedLocalFiles: number;
	deletedTempDirs: number;
	skippedReferenced: number;
	durationMs: number;
};

export type AssetRowLike = { id: string; data: string | null };

function escapeLike(value: string): string {
	return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function resolveStorageKey(url: string, storage: ObjectStorageConfig | null): string | null {
	const trimmed = url.trim();
	if (!trimmed || trimmed.startsWith("data:")) return null;
	const localKey = resolveLocalAssetKey(null, trimmed);
	if (localKey) return localKey;
	return storage ? extractObjectStorageObjectKey(storage, trimmed) : null;
}

/** 递归收集资产行 data 里所有指向 `gen/` 生成物的存储 key（本地与 S3 同一命名空间，去重）。 */
export function collectAssetStorageKeys(data: unknown, storage: ObjectStorageConfig | null = null): string[] {
	const keys = new Set<string>();
	const visit = (value: unknown): void => {
		if (typeof value === "string") {
			const key = resolveStorageKey(value, storage);
			if (key && key.startsWith(GC_PREFIX)) keys.add(key);
			return;
		}
		if (Array.isArray(value)) {
			for (const item of value) visit(item);
			return;
		}
		if (value && typeof value === "object") {
			for (const item of Object.values(value as Record<string, unknown>)) visit(item);
		}
	};
	visit(data);
	return [...keys];
}

/** key 是否仍被其他资产行、画布当前数据或画布历史版本引用（资产行可排除自身）。 */
export async function isAssetKeyReferenced(
	db: SqlClient,
	key: string,
	options: { excludeAssetId?: string } = {},
): Promise<boolean> {
	const pattern = `%${escapeLike(key)}%`;
	const asset = await queryOne<{ id: string }>(
		db,
		`SELECT id FROM assets WHERE data LIKE ? AND id <> ? LIMIT 1`,
		[pattern, options.excludeAssetId ?? ""],
	);
	if (asset) return true;
	const flow = await queryOne<{ id: string }>(db, `SELECT id FROM flows WHERE data LIKE ? LIMIT 1`, [pattern]);
	if (flow) return true;
	// 历史版本保留期内仍可用于回滚，回滚后节点引用的文件不能已被清掉。
	const version = await queryOne<{ id: string }>(db, `SELECT id FROM flow_versions WHERE data LIKE ? LIMIT 1`, [pattern]);
	return Boolean(version);
}

/**
 * 资产行删除后同步清理后端文件：仅处理 `gen/` 下生成物，且确认没有其他资产行/画布共享同一 key。
 * 任何失败只记日志，绝不影响已经成功的行删除。
 */
export async function deleteAssetBackingFiles(input: {
	db: SqlClient;
	row: AssetRowLike;
	storage: ObjectStorageConfig | null;
}): Promise<{ deleted: string[]; skipped: string[] }> {
	const deleted: string[] = [];
	const skipped: string[] = [];
	let parsed: unknown = null;
	try {
		parsed = input.row.data ? JSON.parse(input.row.data) : null;
	} catch {
		return { deleted, skipped };
	}
	const localConfig = input.storage ? null : resolveLocalAssetStorageConfig();
	const client = input.storage ? createObjectStorageClientFromConfig(input.storage) : null;
	for (const key of collectAssetStorageKeys(parsed, input.storage)) {
		try {
			if (await isAssetKeyReferenced(input.db, key, { excludeAssetId: input.row.id })) {
				skipped.push(key);
				continue;
			}
			if (client) {
				await client.send(new DeleteObjectCommand({ Bucket: input.storage!.bucket, Key: key }));
			} else if (localConfig) {
				await rm(path.join(localConfig.rootDirectory, key), { force: true });
			} else {
				continue;
			}
			deleted.push(key);
		} catch (error) {
			skipped.push(key);
			console.warn("[asset-gc] delete backing file failed", {
				assetId: input.row.id,
				key,
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}
	return { deleted, skipped };
}

function resolveTempRoot(): string {
	const configured = (process.env.TAPCANVAS_TEMP_ROOT ?? "").trim();
	return configured || path.join(tmpdir(), "tapcanvas");
}

async function listFilesRecursive(root: string): Promise<Array<{ filePath: string; mtimeMs: number }>> {
	const out: Array<{ filePath: string; mtimeMs: number }> = [];
	let entries;
	try {
		entries = await readdir(root, { withFileTypes: true });
	} catch {
		return out;
	}
	for (const entry of entries) {
		const filePath = path.join(root, entry.name);
		if (entry.isDirectory()) {
			out.push(...(await listFilesRecursive(filePath)));
		} else if (entry.isFile()) {
			try {
				out.push({ filePath, mtimeMs: (await stat(filePath)).mtimeMs });
			} catch {
				// 文件在扫描与 stat 之间被清理：忽略
			}
		}
	}
	return out;
}

async function sweepTempWorkspaces(nowMs: number): Promise<number> {
	const root = resolveTempRoot();
	let entries;
	try {
		entries = await readdir(root, { withFileTypes: true });
	} catch {
		return 0;
	}
	let removed = 0;
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const dirPath = path.join(root, entry.name);
		try {
			const info = await stat(dirPath);
			if (nowMs - info.mtimeMs <= TEMP_WORKSPACE_MAX_AGE_MS) continue;
			await rm(dirPath, { recursive: true, force: true });
			removed += 1;
		} catch {
			// 目录已消失或无权限：忽略
		}
	}
	return removed;
}

/**
 * 定时孤儿清扫：本地 `gen/**` 下超过宽限期且无任何资产/画布引用的文件（含
 * `gen/reference-transport/` 与 `staging-*` 中转产物），以及临时根下超过 1h 的残留任务目录。
 */
export async function runAssetGcSweep(input: {
	db: SqlClient;
	now?: Date;
	graceMs?: number;
}): Promise<AssetGcSweepReport> {
	const startedAt = Date.now();
	const nowMs = (input.now ?? new Date()).getTime();
	const graceMs = input.graceMs ?? ASSET_GC_GRACE_MS;
	let scanned = 0;
	let deletedLocalFiles = 0;
	let skippedReferenced = 0;
	const localConfig = resolveLocalAssetStorageConfig();
	if (localConfig) {
		const candidates = (await listFilesRecursive(path.join(localConfig.rootDirectory, GC_PREFIX)))
			.filter((file) => nowMs - file.mtimeMs > graceMs)
			.sort((a, b) => a.mtimeMs - b.mtimeMs);
		scanned = candidates.length;
		for (const file of candidates.slice(0, MAX_DELETES_PER_RUN)) {
			const key = path.relative(localConfig.rootDirectory, file.filePath).split(path.sep).join("/");
			if (await isAssetKeyReferenced(input.db, key)) {
				skippedReferenced += 1;
				continue;
			}
			try {
				await rm(file.filePath, { force: true });
				deletedLocalFiles += 1;
			} catch (error) {
				console.warn("[asset-gc] remove orphan failed", {
					key,
					error: error instanceof Error ? error.message : String(error),
				});
			}
		}
	}
	const deletedTempDirs = await sweepTempWorkspaces(nowMs);
	return { scanned, deletedLocalFiles, deletedTempDirs, skippedReferenced, durationMs: Date.now() - startedAt };
}

let activeSweep: Promise<AssetGcSweepReport> | null = null;

export async function sweepOrphanAssets(input: { db: SqlClient }): Promise<AssetGcSweepReport> {
	if (activeSweep) return await activeSweep;
	const sweep = runAssetGcSweep(input);
	activeSweep = sweep;
	try {
		return await sweep;
	} finally {
		if (activeSweep === sweep) activeSweep = null;
	}
}

export function startAssetGcScheduler(db: SqlClient): () => void {
	if (process.env.NODE_ENV === "test") return () => undefined;
	let stopped = false;
	const runSweep = (): void => {
		if (stopped) return;
		void sweepOrphanAssets({ db })
			.then((report) => {
				if (report.deletedLocalFiles + report.deletedTempDirs > 0) {
					console.info("[asset-gc] sweep completed", report);
				}
			})
			.catch((error: unknown) => {
				console.error("[asset-gc] sweep failed", error);
			});
	};
	// 启动 10s 后先扫一次，清掉上一进程留下的 >1h 临时目录与过期孤儿。
	const initialTimer = setTimeout(runSweep, ASSET_GC_INITIAL_DELAY_MS);
	const intervalTimer = setInterval(runSweep, ASSET_GC_INTERVAL_MS);
	initialTimer.unref?.();
	intervalTimer.unref?.();
	return () => {
		stopped = true;
		clearTimeout(initialTimer);
		clearInterval(intervalTimer);
	};
}
