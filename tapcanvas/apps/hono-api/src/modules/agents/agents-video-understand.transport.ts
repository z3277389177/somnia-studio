import { GetObjectCommand } from "@aws-sdk/client-s3";

import type { AppContext, WorkerEnv } from "../../types";
import type { ProbeMediaResult } from "../execution/execution.media-probe";
import { resolveAssetIo, resolveReadableAssetUrl } from "../asset/asset.io";
import {
	createObjectStorageClientFromConfig,
	createObjectStorageSignedUrl,
} from "../asset/rustfs.client";
import {
	probeVideoDurationSec,
	transcodeToUnderstandingProxy,
} from "../task/agents-tool-bridge.video-split-io";

const MODEL_INPUT_URL_TTL_SECONDS = 3_600;

/**
 * 视频理解前置预处理：本机 ffmpeg 生成降分辨率代理片并实测时长，供前置计价校验。
 * 原 media-worker（gRPC）已随 CESH-98 下线；这里直接复用切段 IO 的代理转码
 * （本地/S3 双模落盘），不再恒抛「已下线」。
 */
export async function prepareVideoUnderstandingProxy(input: {
	c: AppContext;
	videoUrl: string;
}): Promise<{
	proxy: { key: string; url: string; sizeBytes: number };
	mediaProbe: ProbeMediaResult | null;
}> {
	const proxy = await transcodeToUnderstandingProxy({
		c: input.c,
		sourceUrl: input.videoUrl,
	});
	const durationSeconds = await probeVideoDurationSec(
		resolveReadableAssetUrl(input.c, proxy.url),
	);
	return {
		proxy,
		mediaProbe: {
			durationSeconds: durationSeconds > 0 ? durationSeconds : undefined,
			sizeBytes: proxy.sizeBytes,
		},
	};
}

/**
 * 为模型读取代理片生成数据面的短期 URL。对象存储走带签名地址；本地模式没有签名能力，
 * 直接给本机资产的公开地址（需 `LOCAL_ASSET_PUBLIC_BASE_URL` 对上游可达）。
 * 正式画布资产仍使用 publicBase URL；签名地址只存在于单次上游请求内，禁止写入节点、trace 或返回给浏览器。
 */
export async function createVideoUnderstandingModelInputUrl(input: {
	env: WorkerEnv;
	objectKey: string;
}): Promise<string> {
	const objectKey = input.objectKey.trim();
	if (!objectKey) throw new Error("视频理解代理缺少对象存储 key");
	const io = resolveAssetIo({ env: input.env });
	if (!io) throw new Error("对象存储未配置，无法签发视频理解读取地址");
	if (io.kind === "local") {
		const localUrl = `${io.publicBase.replace(/\/+$/, "")}/${objectKey}`;
		if (!/^https?:\/\//i.test(localUrl)) {
			throw new Error("本地模式视频理解需要配置对上游可达的 LOCAL_ASSET_PUBLIC_BASE_URL");
		}
		return localUrl;
	}
	const signedUrl = await createObjectStorageSignedUrl(
		createObjectStorageClientFromConfig(io.config),
		new GetObjectCommand({ Bucket: io.config.bucket, Key: objectKey }),
		MODEL_INPUT_URL_TTL_SECONDS,
	);
	let parsed: URL;
	try {
		parsed = new URL(signedUrl);
	} catch {
		throw new Error("对象存储返回了无效的视频理解读取地址");
	}
	if (parsed.protocol !== "https:") {
		throw new Error("视频理解读取地址必须使用 https");
	}
	return parsed.toString();
}
