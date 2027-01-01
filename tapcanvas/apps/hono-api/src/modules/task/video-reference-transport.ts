import { createHash, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import type { AppContext } from "../../types";
import { AppError } from "../../middleware/error";
import {
	resolveLocalAssetKey,
	resolveOwnAssetFetchUrl,
} from "../asset/asset.io";
import { parseSafePublicHttpUrl } from "../asset/public-http-url";
import { putResponseToStorage } from "../asset/asset.hosting.stream-upload";
import {
	detectLocalAssetContentType,
	resolveLocalAssetFilePath,
	resolveLocalAssetStorageConfig,
	writeLocalAssetBytes,
	type LocalAssetStorageConfig,
} from "../asset/local-asset-storage";
import { isMuseMediaProxyUrl } from "../asset/muse-media-proxy";
import { createObjectStorageClientFromConfig, resolveObjectStorageConfig } from "../asset/rustfs.client";

const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024;

/** Exact URL identity replacement preserves every reference, role and manifest order. */
export function replaceReferenceTransportUrls(value: unknown, mappings: ReadonlyMap<string, string>): unknown {
	if (typeof value === "string") return mappings.get(value) ?? value;
	if (Array.isArray(value)) return value.map((item: unknown) => replaceReferenceTransportUrls(item, mappings));
	if (value && typeof value === "object") {
		return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceReferenceTransportUrls(item, mappings)]));
	}
	return value;
}

export async function encodeReferenceWithinLimit(bytes: Buffer, maxBytes: number): Promise<Buffer> {
	if (bytes.length <= maxBytes) return bytes;
	const { createCanvas, loadImage } = await import("@napi-rs/canvas");
	const image = await loadImage(bytes);
	for (const maxEdge of [4096, 3072, 2048, 1536, 1024]) {
		const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
		const canvas = createCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
		const context = canvas.getContext("2d");
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		const result = canvas.toBuffer("image/jpeg", 92);
		if (result.length <= maxBytes) return result;
	}
	throw new AppError("参考图片转码后仍超过配置的传输限制", { status: 413, code: "video_reference_transport_too_large" });
}

async function readBoundedImage(response: Response): Promise<{ bytes: Buffer; contentType: string }> {
	const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
	if (!response.ok || !contentType.startsWith("image/")) {
		throw new AppError("视频参考图片无法读取", { status: 502, code: "video_reference_transport_download_failed", details: { status: response.status } });
	}
	const reader = response.body?.getReader();
	if (!reader) throw new Error("Video reference response body missing");
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_DOWNLOAD_BYTES) {
				await reader.cancel();
				throw new AppError("参考图超过下载限制", { status: 413, code: "video_reference_download_too_large" });
			}
			chunks.push(value);
		}
	} finally { reader.releaseLock(); }
	if (!size) throw new Error("Video reference image is empty");
	return { bytes: Buffer.concat(chunks), contentType };
}

function extensionForImageContentType(contentType: string): string {
	const map: Record<string, string> = {
		"image/jpeg": "jpg",
		"image/png": "png",
		"image/webp": "webp",
		"image/gif": "gif",
		"image/avif": "avif",
	};
	return map[contentType] ?? "jpg";
}

function toInlineDataUrl(bytes: Buffer, contentType: string): string {
	const mime = contentType.split(";")[0].trim().toLowerCase() || "image/jpeg";
	return `data:${mime};base64,${bytes.toString("base64")}`;
}

function describeTransportUrlForReceipt(transportUrl: string, contentType: string): string {
	if (transportUrl.startsWith("data:")) {
		return `data:${contentType.split(";")[0].trim().toLowerCase() || "image/jpeg"};base64,<inline>`;
	}
	return transportUrl;
}

async function readLocalReferenceImage(
	config: LocalAssetStorageConfig,
	key: string,
): Promise<{ bytes: Buffer; contentType: string }> {
	let filePath: string;
	try {
		filePath = resolveLocalAssetFilePath(config, key);
	} catch {
		throw new AppError("视频参考图片无法读取", { status: 502, code: "video_reference_transport_download_failed", details: { reason: "invalid_key" } });
	}
	let fileSize: number;
	try {
		const fileStat = await stat(filePath);
		if (!fileStat.isFile()) throw new Error("not a file");
		fileSize = fileStat.size;
	} catch {
		throw new AppError("视频参考图片无法读取", { status: 502, code: "video_reference_transport_download_failed", details: { reason: "local_file_missing" } });
	}
	if (fileSize > MAX_DOWNLOAD_BYTES) {
		throw new AppError("参考图超过下载限制", { status: 413, code: "video_reference_download_too_large" });
	}
	const contentType = detectLocalAssetContentType(filePath).split(";")[0].trim().toLowerCase();
	if (!contentType.startsWith("image/")) {
		throw new AppError("视频参考图片无法读取", { status: 502, code: "video_reference_transport_download_failed", details: { contentType } });
	}
	if (fileSize === 0) throw new Error("Video reference image is empty");
	return { bytes: await readFile(filePath), contentType };
}

/** Only submission transport changes; original assets and canvas URLs remain immutable. */
export async function prepareVideoReferenceTransport(input: {
	c: AppContext;
	urls: string[];
	extras: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
	const raw = (input.c.env as Record<string, unknown>).VIDEO_REFERENCE_MAX_BYTES ?? process.env.VIDEO_REFERENCE_MAX_BYTES;
	let configuredMaxBytes: number | null = null;
	if (raw !== undefined && raw !== "") {
		const parsed = Number(raw);
		if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error("VIDEO_REFERENCE_MAX_BYTES must be a positive integer");
		configuredMaxBytes = parsed;
	}
	const config = resolveObjectStorageConfig(input.c.env);
	const localConfig = config ? null : resolveLocalAssetStorageConfig();
	// 未配置体积上限时保持原语义（no-op），但本地模式仍处理本机资产参考图。
	if (configuredMaxBytes === null && !localConfig) return input.extras;
	// Provider-hosted asset handles are already registered upstream and have no downloadable URL.
	const urls = [...new Set(input.urls)].filter((url) => {
		try {
			const protocol = new URL(url, "http://placeholder.invalid").protocol;
			return protocol !== "asset:" && protocol !== "data:";
		} catch {
			return false;
		}
	});
	if (!urls.length) return input.extras;
	if (!config && !localConfig) throw new Error("Video reference transport requires object storage or local asset storage");
	const mappings = new Map<string, string>();
	const receipts: Array<{ sourceHash: string; originalBytes: number; transportBytes: number; transportUrl: string }> = [];

	for (const url of urls) {
		let bytes: Buffer;
		let contentType: string;
		let localSourced = false;

		if (localConfig) {
			const localKey = resolveLocalAssetKey(input.c, url);
			if (localKey) {
				({ bytes, contentType } = await readLocalReferenceImage(localConfig, localKey));
				localSourced = true;
			} else if (isMuseMediaProxyUrl(input.c, url)) {
				const fetchUrl = resolveOwnAssetFetchUrl(input.c, url);
				const response = await fetch(fetchUrl, { signal: AbortSignal.timeout(30_000), redirect: "error" });
				({ bytes, contentType } = await readBoundedImage(response));
				localSourced = true;
			} else {
				if (configuredMaxBytes === null) continue;
				if (!parseSafePublicHttpUrl(url)) throw new AppError("视频参考图片必须使用公网 HTTP(S) 地址", { status: 400, code: "video_reference_transport_url_invalid" });
				const response = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: "error" });
				({ bytes, contentType } = await readBoundedImage(response));
			}
			if (!bytes.length) throw new Error("Video reference image is empty");
			const maxBytes = configuredMaxBytes ?? MAX_DOWNLOAD_BYTES;

			let transportBytes = bytes;
			let transportContentType = contentType;
			if (bytes.length > maxBytes) {
				const encoded = await encodeReferenceWithinLimit(bytes, maxBytes);
				transportBytes = encoded;
				transportContentType = "image/jpeg";
			}
			// 未配置对象存储时统一落盘 assets/public 并内联 data URI 转交给 muse2api：
			// 外部公网图避免上游二次抓取失败，本机资产避开回环/私有地址可达性限制。
			const key = `gen/reference-transport/video/${randomUUID()}.${extensionForImageContentType(transportContentType)}`;
			await writeLocalAssetBytes({
				config: localConfig,
				key,
				bytes: new Uint8Array(transportBytes),
			});
			const transportUrl = toInlineDataUrl(transportBytes, transportContentType);
			mappings.set(url, transportUrl);
			receipts.push({
				sourceHash: createHash("sha256").update(url).digest("hex"),
				originalBytes: bytes.length,
				transportBytes: transportBytes.length,
				transportUrl: describeTransportUrlForReceipt(transportUrl, transportContentType),
			});
			console.info("[video-reference-transport] local inline", {
				sourceHash: createHash("sha256").update(url).digest("hex"),
				localSourced,
				originalBytes: bytes.length,
				transportBytes: transportBytes.length,
				maxBytes,
			});
			continue;
		}

		const maxBytes = configuredMaxBytes ?? MAX_DOWNLOAD_BYTES;
		if (!parseSafePublicHttpUrl(url)) throw new AppError("视频参考图片必须使用公网 HTTP(S) 地址", { status: 400, code: "video_reference_transport_url_invalid" });
		const response = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: "error" });
		const downloaded = await readBoundedImage(response);
		bytes = downloaded.bytes;
		contentType = downloaded.contentType;
		if (bytes.length <= maxBytes) continue;
		const encoded = await encodeReferenceWithinLimit(bytes, maxBytes);
		const key = `gen/reference-transport/video/${randomUUID()}.jpg`;
		await putResponseToStorage({ client: createObjectStorageClientFromConfig(config!), bucket: config!.bucket, key,
			res: new Response(new Uint8Array(encoded), { headers: { "content-type": "image/jpeg" } }), contentType: "image/jpeg", contentLength: encoded.length });
		const transportUrl = `${config!.publicBase.replace(/\/+$/, "")}/${key}`;
		mappings.set(url, transportUrl);
		const receipt = { sourceHash: createHash("sha256").update(url).digest("hex"), originalBytes: bytes.length, transportBytes: encoded.length, transportUrl };
		receipts.push(receipt);
		console.info("[video-reference-transport] resized", { sourceHash: receipt.sourceHash, originalBytes: bytes.length, transportBytes: encoded.length, maxBytes });
		// 云存储分支保持既有行为：只记录 contentType 兼容未来解析。
		void contentType;
	}
	const mapped = replaceReferenceTransportUrls(input.extras, mappings) as Record<string, unknown>;
	return receipts.length ? { ...mapped, videoReferenceTransport: receipts } : mapped;
}
