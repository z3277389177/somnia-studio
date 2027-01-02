import type { AppContext } from "../../types";
import { resolveRequestOrigin } from "../../middleware/http-security";
import { resolvePublicAssetBaseUrl } from "./asset.publicBase";
import {
	LOCAL_ASSET_ROUTE_PREFIX,
	resolveLocalAssetFilePath,
	resolveLocalAssetStorageConfig,
	type LocalAssetStorageConfig,
} from "./local-asset-storage";
import { resolveObjectStorageConfig, type ObjectStorageConfig } from "./rustfs.client";

/**
 * 统一的资产存储视图：配置了对象存储就走 S3（cloud），否则在 Node 运行时走
 * `assets/public` + `/assets/local/<key>`（local）。所有读写方都经由这里选路，
 * 避免各处各写一套 `resolveObjectStorageConfig ?? 本地目录` 的分支。
 */
export type AssetIo =
	| {
			kind: "object";
			config: ObjectStorageConfig;
			publicBase: string;
	  }
	| {
			kind: "local";
			config: LocalAssetStorageConfig;
			publicBase: string;
	  };

type AssetIoContext = Pick<AppContext, "env"> & Partial<Pick<AppContext, "req">>;
type AssetIoContextInput = AssetIoContext | null | undefined;

function trimTrailingSlash(value: string): string {
	return value.trim().replace(/\/+$/, "");
}

function readEnvString(
	c: AssetIoContextInput,
	key: string,
): string {
	const env = c?.env as Record<string, unknown> | undefined;
	const raw = env?.[key];
	if (typeof raw === "string" && raw.trim()) return raw.trim();
	const processRaw = typeof process !== "undefined" ? process.env?.[key] : undefined;
	return typeof processRaw === "string" ? processRaw.trim() : "";
}

function configuredLocalAssetPublicBase(c: AssetIoContextInput): string {
	const raw = readEnvString(c, "LOCAL_ASSET_PUBLIC_BASE_URL");
	if (!raw) return "";
	try {
		const url = new URL(raw);
		if (url.protocol !== "http:" && url.protocol !== "https:") return "";
		return trimTrailingSlash(url.toString());
	} catch {
		return "";
	}
}

export function resolveAssetIo(c?: AssetIoContextInput): AssetIo | null {
	const env = c?.env as Record<string, unknown> | undefined;
	let objectConfig: ObjectStorageConfig | null = null;
	try {
		objectConfig = resolveObjectStorageConfig(env as never);
	} catch {
		objectConfig = null;
	}
	if (objectConfig) {
		return {
			kind: "object",
			config: objectConfig,
			publicBase: trimTrailingSlash(objectConfig.publicBase),
		};
	}
	const localConfig = resolveLocalAssetStorageConfig();
	if (!localConfig) return null;
	let publicBase = configuredLocalAssetPublicBase(c);
	if (!publicBase && c) {
		try {
			publicBase = trimTrailingSlash(
				resolvePublicAssetBaseUrl(c as Pick<AppContext, "env" | "req">),
			);
		} catch {
			publicBase = "";
		}
	}
	return {
		kind: "local",
		config: localConfig,
		publicBase: publicBase || LOCAL_ASSET_ROUTE_PREFIX,
	};
}

function safeDecodePathSegment(value: string): string | null {
	try {
		return decodeURIComponent(value);
	} catch {
		return null;
	}
}

/**
 * 识别本机资产地址（`LOCAL_ASSET_PUBLIC_BASE_URL` 前缀或路径 `/assets/local/<key>`），
 * 返回其在本地资产根目录下的 key；非本地资产返回 null。
 */
export function resolveLocalAssetKey(
	c: AssetIoContextInput,
	url: string,
): string | null {
	const raw = (url || "").trim();
	if (!raw) return null;
	const configuredBase = configuredLocalAssetPublicBase(c);
	if (configuredBase && raw.startsWith(`${configuredBase}/`)) {
		const suffix = raw.slice(configuredBase.length + 1).split(/[?#]/, 1)[0] ?? "";
		return suffix ? safeDecodePathSegment(suffix) : null;
	}

	let pathname = "";
	if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
		let parsed: URL;
		try {
			parsed = new URL(raw);
		} catch {
			return null;
		}
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
		pathname = parsed.pathname;
	} else if (raw.startsWith("/")) {
		pathname = raw.split(/[?#]/, 1)[0] ?? "";
	} else {
		return null;
	}

	if (configuredBase) {
		try {
			const basePath = new URL(configuredBase).pathname.replace(/\/+$/, "");
			if (basePath && (pathname === basePath || pathname.startsWith(`${basePath}/`))) {
				const suffix = pathname.slice(basePath.length).replace(/^\/+/, "");
				return suffix ? safeDecodePathSegment(suffix) : null;
			}
		} catch {
			// ignore malformed configured base
		}
	}

	if (
		pathname === LOCAL_ASSET_ROUTE_PREFIX ||
		pathname.startsWith(`${LOCAL_ASSET_ROUTE_PREFIX}/`)
	) {
		const suffix = pathname.slice(LOCAL_ASSET_ROUTE_PREFIX.length).replace(/^\/+/, "");
		return suffix ? safeDecodePathSegment(suffix) : null;
	}
	return null;
}

/** 命中本机资产地址时映射到 `assets/public` 下的真实文件路径；否则返回 null。 */
export function resolveReadableAssetFilePath(
	c: AssetIoContextInput,
	url: string,
): string | null {
	const key = resolveLocalAssetKey(c, url);
	if (!key) return null;
	const localConfig = resolveLocalAssetStorageConfig();
	if (!localConfig) return null;
	try {
		return resolveLocalAssetFilePath(localConfig, key);
	} catch {
		return null;
	}
}

/**
 * 服务端 / ffmpeg / ffprobe 直接可读的地址：本机资产映射为磁盘路径，避免绕
 * `127.0.0.1:5175` 或公网域名回环；其余地址原样返回。
 */
export function resolveReadableAssetUrl(
	c: AssetIoContextInput,
	url: string,
): string {
	return resolveReadableAssetFilePath(c, url) ?? url;
}

/** 把相对的同源资产/代理路径补成服务端可 fetch 的绝对地址。 */
export function resolveInternalAssetUrl(
	c: AssetIoContextInput,
	url: string,
): string {
	const raw = (url || "").trim();
	if (!raw) return raw;
	if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return raw;
	if (!raw.startsWith("/")) return raw;
	const bases: string[] = [];
	const internal = readEnvString(c, "TAPCANVAS_API_INTERNAL_BASE");
	if (internal) bases.push(internal);
	if (c?.req) {
		try {
			const origin = resolveRequestOrigin(c as Pick<AppContext, "req">);
			if (origin && !bases.includes(origin)) bases.push(origin);
		} catch {
			// ignore
		}
	}
	const localBase = configuredLocalAssetPublicBase(c);
	if (localBase) {
		try {
			const localOrigin = new URL(localBase).origin;
			if (!bases.includes(localOrigin)) bases.push(localOrigin);
		} catch {
			// ignore
		}
	}
	for (const base of bases) {
		try {
			return new URL(raw, `${base.replace(/\/+$/, "")}/`).toString();
		} catch {
			// try next base
		}
	}
	return raw;
}

/**
 * 服务端主动 fetch 自家路由（`/assets/local*`、`/assets/muse*`）时优先走 API 内部源站，
 * 避免按浏览器公开前缀绕到 web 开发端口（如 127.0.0.1:5175）形成回环。
 */
export function resolveOwnAssetFetchUrl(
	c: AssetIoContextInput,
	url: string,
): string {
	const raw = (url || "").trim();
	if (!raw) return raw;
	let pathname = "";
	let search = "";
	let absolute = false;
	try {
		if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
			const parsed = new URL(raw);
			if (parsed.protocol === "http:" || parsed.protocol === "https:") {
				pathname = parsed.pathname;
				search = parsed.search;
				absolute = true;
			}
		} else if (raw.startsWith("/")) {
			const parsed = new URL(raw, "http://placeholder.invalid");
			pathname = parsed.pathname;
			search = parsed.search;
		}
	} catch {
		return raw;
	}
	if (
		!pathname.startsWith("/assets/muse") &&
		!pathname.startsWith(LOCAL_ASSET_ROUTE_PREFIX)
	) {
		return resolveInternalAssetUrl(c, raw);
	}
	const bases: string[] = [];
	const internal = readEnvString(c, "TAPCANVAS_API_INTERNAL_BASE");
	if (internal) bases.push(internal);
	if (c?.req) {
		try {
			const origin = resolveRequestOrigin(c as Pick<AppContext, "req">);
			if (origin && !bases.includes(origin)) bases.push(origin);
		} catch {
			// ignore
		}
	}
	for (const base of bases) {
		try {
			return new URL(`${pathname}${search}`, `${base.replace(/\/+$/, "")}/`).toString();
		} catch {
			// try next base
		}
	}
	if (absolute) return raw;
	return resolveInternalAssetUrl(c, raw);
}

export function buildPublicAssetUrl(io: AssetIo, key: string): string {
	return io.publicBase ? `${io.publicBase}/${key}` : `/${key}`;
}
