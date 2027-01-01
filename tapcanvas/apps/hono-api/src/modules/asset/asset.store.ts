import { PutObjectCommand } from "@aws-sdk/client-s3";

import type { AppContext } from "../../types";
import { AppError } from "../../middleware/error";
import { buildPublicAssetUrl, resolveAssetIo } from "./asset.io";
import { putFileToStorage } from "./asset.hosting.stream-upload";
import { writeLocalAssetBytes, writeLocalAssetFile } from "./local-asset-storage";
import { createObjectStorageClientFromConfig } from "./rustfs.client";

export type AssetStoreTarget = NonNullable<ReturnType<typeof resolveAssetIo>>;

const DEFAULT_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * 要求资产存储可用：有对象存储走 S3，否则落本地盘 `assets/public`。智能体媒体工具、
 * 邀请海报等直接产出文件的链路都经由这里取目标，不再各自抛 `object_storage_unconfigured`。
 */
export function requireAssetIo(c: AppContext): AssetStoreTarget {
	let io: AssetStoreTarget | null = null;
	try {
		io = resolveAssetIo(c);
	} catch {
		io = null;
	}
	if (!io) {
		throw new AppError("资产存储未配置", {
			status: 500,
			code: "asset_storage_unconfigured",
			terminal: false,
		});
	}
	return io;
}

/** 把一段内存字节写入资产存储（双模），返回 `{ key, url }`。 */
export async function putAssetBytes(input: {
	io: AssetStoreTarget;
	key: string;
	bytes: Uint8Array;
	contentType: string;
	cacheControl?: string;
}): Promise<{ key: string; url: string }> {
	if (input.io.kind === "local") {
		await writeLocalAssetBytes({ config: input.io.config, key: input.key, bytes: input.bytes });
	} else {
		const client = createObjectStorageClientFromConfig(input.io.config);
		await client.send(
			new PutObjectCommand({
				Bucket: input.io.config.bucket,
				Key: input.key,
				Body: input.bytes,
				ContentType: input.contentType,
				CacheControl: input.cacheControl ?? DEFAULT_CACHE_CONTROL,
				ContentLength: input.bytes.byteLength,
			}),
		);
	}
	return { key: input.key, url: buildPublicAssetUrl(input.io, input.key) };
}

/** 把一个磁盘文件流式写入资产存储（双模，ffmpeg 产物/大成片用，不整段读进堆），返回 `{ key, url }`。 */
export async function putAssetFile(input: {
	io: AssetStoreTarget;
	key: string;
	filePath: string;
	contentType: string;
	cacheControl?: string;
}): Promise<{ key: string; url: string }> {
	if (input.io.kind === "local") {
		await writeLocalAssetFile({ config: input.io.config, key: input.key, filePath: input.filePath });
	} else {
		await putFileToStorage({
			client: createObjectStorageClientFromConfig(input.io.config),
			bucket: input.io.config.bucket,
			key: input.key,
			filePath: input.filePath,
			contentType: input.contentType,
			cacheControl: input.cacheControl ?? DEFAULT_CACHE_CONTROL,
		});
	}
	return { key: input.key, url: buildPublicAssetUrl(input.io, input.key) };
}
