import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";

import type { S3Client } from "@aws-sdk/client-s3";

import { AppError } from "../../middleware/error";
import type { AppContext } from "../../types";
import { putResponseToStorage } from "../asset/asset.hosting.stream-upload";
import { resolveLocalAssetKey, resolveOwnAssetFetchUrl } from "../asset/asset.io";
import {
	detectLocalAssetContentType,
	resolveLocalAssetFilePath,
	resolveLocalAssetStorageConfig,
	writeLocalAssetBytes,
	type LocalAssetStorageConfig,
} from "../asset/local-asset-storage";
import { isMuseMediaProxyUrl } from "../asset/muse-media-proxy";
import {
	createObjectStorageClientFromConfig,
	extractObjectStorageObjectKey,
	resolveObjectStorageConfig,
	type ObjectStorageConfig,
} from "../asset/rustfs.client";

const MAX_REFERENCE_IMAGE_BYTES = 64 * 1024 * 1024;

export type ImageReferenceTransportMapping = {
	sourceUrl: string;
	transportUrl: string;
	hosted: boolean;
};

type ImageReferenceHostingDependencies = {
	fetch: typeof fetch;
	createClient: (config: ObjectStorageConfig) => S3Client;
	upload: typeof putResponseToStorage;
	randomId: () => string;
};

const defaultDependencies: ImageReferenceHostingDependencies = {
	fetch,
	createClient: createObjectStorageClientFromConfig,
	upload: putResponseToStorage,
	randomId: randomUUID,
};

type DownloadedReference = {
	bytes: Uint8Array<ArrayBuffer>;
	contentType: string;
};

/** Hosts a validated reference image and returns the public URL the upstream model fetches. */
type ReferenceHost = {
	/** Public URL already served by this host, or null when the bytes must be copied. */
	canonicalUrl: (sourceUrl: string) => string | null;
	store: (reference: DownloadedReference) => Promise<string>;
};

function safeUserSegment(userId: string): string {
	return (userId.trim() || "anon").replace(/[^a-zA-Z0-9_-]/g, "_");
}

function extensionForContentType(contentType: string): string {
	const extensions: Record<string, string> = {
		"image/avif": "avif",
		"image/gif": "gif",
		"image/jpeg": "jpg",
		"image/png": "png",
		"image/webp": "webp",
	};
	return extensions[contentType] ?? "img";
}

function normalizeContentType(value: string | null): string {
	return (value ?? "").split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function requireHttpUrl(rawUrl: string): string {
	const value = rawUrl.trim();
	let parsed: URL;
	try {
		parsed = new URL(value);
	} catch {
		throw new AppError("图片参考资产 URL 无效，禁止提交上游生成任务", {
			status: 400,
			code: "image_reference_transport_url_invalid",
			details: { sourceUrl: value },
		});
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new AppError("图片参考资产必须是可下载的 http(s) URL", {
			status: 400,
			code: "image_reference_transport_url_invalid",
			details: { sourceUrl: value, protocol: parsed.protocol },
		});
	}
	return parsed.toString();
}

function redactUrlForLog(rawUrl: string): string {
	if (/^data:/i.test(rawUrl)) {
		return rawUrl.replace(/^(data:[^;,]*)(;[^,]*)?,.*$/i, "$1$2,<inline>");
	}
	try {
		const parsed = new URL(rawUrl);
		parsed.search = "";
		parsed.hash = "";
		return parsed.toString();
	} catch {
		return rawUrl;
	}
}

function toDataUri(reference: DownloadedReference): string {
	return `data:${reference.contentType};base64,${Buffer.from(reference.bytes).toString("base64")}`;
}

async function readLocalReference(input: {
	config: LocalAssetStorageConfig;
	key: string;
	sourceUrl: string;
}): Promise<DownloadedReference> {
	let filePath: string;
	try {
		filePath = resolveLocalAssetFilePath(input.config, input.key);
	} catch {
		throw new AppError("图片参考资产 URL 无效，禁止提交上游生成任务", {
			status: 400,
			code: "image_reference_transport_url_invalid",
			details: { sourceUrl: input.sourceUrl },
		});
	}
	let fileStat: Awaited<ReturnType<typeof stat>>;
	try {
		fileStat = await stat(filePath);
	} catch {
		throw new AppError("图片参考资产不可访问，未提交上游生成任务", {
			status: 409,
			code: "image_reference_transport_download_failed",
			details: { sourceUrl: input.sourceUrl, reason: "local_file_missing" },
		});
	}
	if (!fileStat.isFile()) {
		throw new AppError("图片参考资产不可访问，未提交上游生成任务", {
			status: 409,
			code: "image_reference_transport_download_failed",
			details: { sourceUrl: input.sourceUrl, reason: "not_a_file" },
		});
	}
	const contentType = normalizeContentType(detectLocalAssetContentType(filePath));
	if (!contentType.startsWith("image/")) {
		throw new AppError("图片参考资产响应不是图片，未提交上游生成任务", {
			status: 409,
			code: "image_reference_transport_content_type_invalid",
			details: { sourceUrl: input.sourceUrl, contentType: contentType || null },
		});
	}
	if (fileStat.size === 0) {
		throw new AppError("图片参考资产响应为空，未提交上游生成任务", {
			status: 409,
			code: "image_reference_transport_empty",
			details: { sourceUrl: input.sourceUrl },
		});
	}
	if (fileStat.size > MAX_REFERENCE_IMAGE_BYTES) {
		throw new AppError("图片参考资产超过传输上限，未提交上游生成任务", {
			status: 413,
			code: "image_reference_transport_too_large",
			details: {
				sourceUrl: input.sourceUrl,
				bytes: fileStat.size,
				maxBytes: MAX_REFERENCE_IMAGE_BYTES,
			},
		});
	}
	const bytes = new Uint8Array(await readFile(filePath));
	return { bytes, contentType };
}

function buildReferenceObjectKey(input: {
	userId: string;
	contentType: string;
	randomId: string;
}): string {
	const now = new Date();
	const day = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(
		now.getUTCDate(),
	).padStart(2, "0")}`;
	return `gen/reference-transport/${safeUserSegment(input.userId)}/${day}/${input.randomId}.${extensionForContentType(input.contentType)}`;
}

async function downloadReference(
	sourceUrl: string,
	dependencies: ImageReferenceHostingDependencies,
): Promise<DownloadedReference> {
	let response: Response;
	try {
		response = await dependencies.fetch(sourceUrl, {
			redirect: "follow",
			signal: AbortSignal.timeout(30_000),
		});
	} catch (error) {
		throw new AppError("图片参考资产下载失败，未提交上游生成任务", {
			status: 409,
			code: "image_reference_transport_download_failed",
			details: {
				sourceUrl,
				reason: error instanceof Error ? error.message : String(error),
			},
		});
	}
	if (!response.ok) {
		throw new AppError("图片参考资产不可访问，未提交上游生成任务", {
			status: 409,
			code: "image_reference_transport_download_failed",
			details: { sourceUrl, httpStatus: response.status },
		});
	}
	const contentType = normalizeContentType(response.headers.get("content-type"));
	if (!contentType.startsWith("image/")) {
		throw new AppError("图片参考资产响应不是图片，未提交上游生成任务", {
			status: 409,
			code: "image_reference_transport_content_type_invalid",
			details: { sourceUrl, contentType: contentType || null },
		});
	}
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength === 0) {
		throw new AppError("图片参考资产响应为空，未提交上游生成任务", {
			status: 409,
			code: "image_reference_transport_empty",
			details: { sourceUrl },
		});
	}
	if (bytes.byteLength > MAX_REFERENCE_IMAGE_BYTES) {
		throw new AppError("图片参考资产超过传输上限，未提交上游生成任务", {
			status: 413,
			code: "image_reference_transport_too_large",
			details: {
				sourceUrl,
				bytes: bytes.byteLength,
				maxBytes: MAX_REFERENCE_IMAGE_BYTES,
			},
		});
	}
	return { bytes, contentType };
}

function objectStorageReferenceHost(input: {
	config: ObjectStorageConfig;
	userId: string;
	dependencies: ImageReferenceHostingDependencies;
}): ReferenceHost {
	const client = input.dependencies.createClient(input.config);
	const publicBase = input.config.publicBase.replace(/\/+$/, "");
	return {
		canonicalUrl: (sourceUrl) => {
			const existingKey = extractObjectStorageObjectKey(input.config, sourceUrl);
			return existingKey ? `${publicBase}/${existingKey}` : null;
		},
		store: async ({ bytes, contentType }) => {
			const key = buildReferenceObjectKey({
				userId: input.userId,
				contentType,
				randomId: input.dependencies.randomId(),
			});
			await input.dependencies.upload({
				client,
				bucket: input.config.bucket,
				key,
				res: new Response(bytes, { headers: { "content-type": contentType } }),
				contentType,
				contentLength: bytes.byteLength,
			});
			return `${publicBase}/${key}`;
		},
	};
}

async function hostExternalReference(input: {
	host: ReferenceHost;
	sourceUrl: string;
	dependencies: ImageReferenceHostingDependencies;
}): Promise<ImageReferenceTransportMapping> {
	const reference = await downloadReference(input.sourceUrl, input.dependencies);
	let transportUrl: string;
	try {
		transportUrl = await input.host.store(reference);
	} catch (error) {
		throw new AppError("图片参考资产转存失败，未提交上游生成任务", {
			status: 502,
			code: "image_reference_transport_upload_failed",
			details: {
				sourceUrl: input.sourceUrl,
				reason: error instanceof Error ? error.message : String(error),
			},
		});
	}
	return { sourceUrl: input.sourceUrl, transportUrl, hosted: true };
}

/**
 * Normalizes every image reference before a paid upstream submission. References
 * already on the object storage host keep
 * their bytes and canonical public URL; all other images are downloaded,
 * validated and copied to a new immutable public URL.
 */
export async function prepareImageReferenceTransport(input: {
	c: AppContext;
	userId: string;
	urls: string[];
	dependencies?: Partial<ImageReferenceHostingDependencies>;
}): Promise<ImageReferenceTransportMapping[]> {
	const urls = [...new Set(input.urls.map((url) => url.trim()).filter(Boolean))];
	if (urls.length === 0) return [];
	const dependencies: ImageReferenceHostingDependencies = {
		...defaultDependencies,
		...input.dependencies,
	};
	const config = resolveObjectStorageConfig(input.c.env);
	if (config) {
		return prepareObjectStorageImageReferenceTransport({
			userId: input.userId,
			urls,
			config,
			dependencies,
		});
	}
	const localConfig = resolveLocalAssetStorageConfig();
	if (!localConfig) {
		throw new AppError("图片参考资产传输需要对象存储或本地资产存储配置", {
			status: 500,
			code: "image_reference_transport_storage_unavailable",
		});
	}
	return prepareLocalImageReferenceTransport({
		c: input.c,
		userId: input.userId,
		urls,
		localConfig,
		dependencies,
	});
}

async function prepareObjectStorageImageReferenceTransport(input: {
	userId: string;
	urls: string[];
	config: ObjectStorageConfig;
	dependencies: ImageReferenceHostingDependencies;
}): Promise<ImageReferenceTransportMapping[]> {
	const host = objectStorageReferenceHost({
		config: input.config,
		userId: input.userId,
		dependencies: input.dependencies,
	});
	const cache = new Map<string, ImageReferenceTransportMapping>();
	const mappings: ImageReferenceTransportMapping[] = [];
	for (const rawUrl of input.urls) {
		const sourceUrl = requireHttpUrl(rawUrl);
		const cached = cache.get(sourceUrl);
		if (cached) {
			mappings.push(cached);
			continue;
		}
		const canonicalUrl = host.canonicalUrl(sourceUrl);
		const mapping = canonicalUrl
			? { sourceUrl, transportUrl: canonicalUrl, hosted: false }
			: await hostExternalReference({
					host,
					sourceUrl,
					dependencies: input.dependencies,
				});
		cache.set(sourceUrl, mapping);
		mappings.push(mapping);
		console.info(
			"[image-reference-transport]",
			JSON.stringify({
				sourceUrl: redactUrlForLog(mapping.sourceUrl),
				transportUrl: redactUrlForLog(mapping.transportUrl),
				hosted: mapping.hosted,
				host: "object_storage",
			}),
		);
	}
	return mappings;
}

/**
 * 本地模式（未配置对象存储）：muse2api 无法可靠访问本机回环地址，因此
 * - `/assets/local/*`：直接读本机文件校验后内联为 `data:` URI；
 * - `/assets/muse/*`：经同源代理读取校验后内联为 `data:` URI；
 * - 外部图：下载并校验大小与 MIME 后落盘 `assets/public`，再内联转交。
 */
async function prepareLocalImageReferenceTransport(input: {
	c: AppContext;
	userId: string;
	urls: string[];
	localConfig: LocalAssetStorageConfig;
	dependencies: ImageReferenceHostingDependencies;
}): Promise<ImageReferenceTransportMapping[]> {
	const cache = new Map<string, ImageReferenceTransportMapping>();
	const mappings: ImageReferenceTransportMapping[] = [];
	for (const rawUrl of input.urls) {
		const cached = cache.get(rawUrl);
		if (cached) {
			mappings.push(cached);
			continue;
		}
		let mapping: ImageReferenceTransportMapping;
		if (/^data:image\//i.test(rawUrl)) {
			mapping = { sourceUrl: rawUrl, transportUrl: rawUrl, hosted: false };
		} else if (isMuseMediaProxyUrl(input.c, rawUrl)) {
			const fetchUrl = resolveOwnAssetFetchUrl(input.c, rawUrl);
			const reference = await downloadReference(fetchUrl, input.dependencies);
			mapping = {
				sourceUrl: rawUrl,
				transportUrl: toDataUri(reference),
				hosted: false,
			};
		} else {
			const localKey = resolveLocalAssetKey(input.c, rawUrl);
			if (localKey) {
				const reference = await readLocalReference({
					config: input.localConfig,
					key: localKey,
					sourceUrl: rawUrl,
				});
				mapping = {
					sourceUrl: rawUrl,
					transportUrl: toDataUri(reference),
					hosted: false,
				};
			} else {
				const sourceUrl = requireHttpUrl(rawUrl);
				const reference = await downloadReference(sourceUrl, input.dependencies);
				const key = buildReferenceObjectKey({
					userId: input.userId,
					contentType: reference.contentType,
					randomId: input.dependencies.randomId(),
				});
				try {
					await writeLocalAssetBytes({
						config: input.localConfig,
						key,
						bytes: reference.bytes,
					});
				} catch (error) {
					throw new AppError("图片参考资产转存失败，未提交上游生成任务", {
						status: 502,
						code: "image_reference_transport_upload_failed",
						details: {
							sourceUrl,
							reason: error instanceof Error ? error.message : String(error),
						},
					});
				}
				mapping = {
					sourceUrl,
					transportUrl: toDataUri(reference),
					hosted: true,
				};
			}
		}
		cache.set(rawUrl, mapping);
		mappings.push(mapping);
		console.info(
			"[image-reference-transport]",
			JSON.stringify({
				sourceUrl: redactUrlForLog(mapping.sourceUrl),
				transportUrl: redactUrlForLog(mapping.transportUrl),
				hosted: mapping.hosted,
				host: "local_storage",
			}),
		);
	}
	return mappings;
}
