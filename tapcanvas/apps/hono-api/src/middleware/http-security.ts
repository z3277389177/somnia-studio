import type { Next } from "hono";
import type { AppContext, WorkerEnv } from "../types";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function normalizedHttpOrigin(raw: string): string | null {
	try {
		const url = new URL(raw);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		return url.origin;
	} catch {
		return null;
	}
}

function firstHeaderValue(raw: string | undefined): string {
	return (raw || "").split(",")[0]?.trim().toLowerCase() || "";
}

export function hostnameOfHostHeader(raw: string | undefined | null): string {
	const value = String(raw ?? "").trim().toLowerCase();
	if (!value) return "";
	if (value.startsWith("[")) {
		const end = value.indexOf("]");
		return end > 0 ? value.slice(0, end + 1) : value;
	}
	return value.split(":")[0] || "";
}

function isLoopbackHostname(hostname: string): boolean {
	return LOOPBACK_HOSTNAMES.has(hostname);
}

// Docker Compose 内部服务名（api / web / async-image-worker 等）不含点号；
// 只有直连 Host 缺失或为内网/回环服务名时才允许用 X-Forwarded-Host 还原对外 Host。
function isInternalServiceHostname(hostname: string): boolean {
	if (!hostname) return true;
	if (isLoopbackHostname(hostname)) return true;
	return !hostname.includes(".") && !hostname.includes(":");
}

function runtimeNodeEnv(c: Pick<AppContext, "env" | "req">): string {
	const fromEnv = (c as { env?: Record<string, unknown> }).env?.NODE_ENV;
	if (typeof fromEnv === "string" && fromEnv.trim()) return fromEnv.trim().toLowerCase();
	const fromProcess = typeof process !== "undefined" ? process.env?.NODE_ENV : undefined;
	return String(fromProcess ?? "").trim().toLowerCase();
}

function rawRequestHost(c: Pick<AppContext, "req">): string {
	const hostHeader = c.req.header("host")?.trim();
	if (hostHeader) return hostHeader;
	try {
		return new URL(c.req.url).host;
	} catch {
		return "";
	}
}

function rawRequestHostname(c: Pick<AppContext, "req">): string {
	const hostHeader = hostnameOfHostHeader(c.req.header("host"));
	if (hostHeader) return hostHeader;
	try {
		return new URL(c.req.url).hostname.toLowerCase();
	} catch {
		return "";
	}
}

function configuredOrigins(env: WorkerEnv): Set<string> {
	const raw = typeof env.CORS_ALLOWED_ORIGINS === "string"
		? env.CORS_ALLOWED_ORIGINS
		: "";
	return new Set(
		raw
			.split(",")
			.map((value) => normalizedHttpOrigin(value.trim()))
			.filter((value): value is string => Boolean(value)),
	);
}

export function resolveRequestOrigin(c: Pick<AppContext, "req">): string | null {
	const rawHost = rawRequestHost(c);
	const forwardedHost = c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || "";
	const forwardedProto = firstHeaderValue(c.req.header("x-forwarded-proto"));
	const effectiveHost =
		forwardedHost && isInternalServiceHostname(hostnameOfHostHeader(rawHost))
			? forwardedHost
			: rawHost || forwardedHost;
	if (effectiveHost && forwardedProto) {
		return normalizedHttpOrigin(`${forwardedProto}://${effectiveHost}`);
	}
	return normalizedHttpOrigin(c.req.url);
}

function hasSameRequestHost(origin: string, currentRequestOrigin: string | null): boolean {
	if (!currentRequestOrigin) return false;
	try {
		return new URL(origin).host === new URL(currentRequestOrigin).host;
	} catch {
		return false;
	}
}

function isApprovedLocalDevelopmentOrigin(origin: string): boolean {
	return origin === "http://localhost:5175" || origin === "http://127.0.0.1:5175";
}

// 本地开发边界：必须非生产环境、直连 Host 与（若有）转发 Host 均为回环地址、且未走 HTTPS。
// 避免外部请求伪造 Host: localhost 或 X-Forwarded-Host: localhost 绕过安全分支。
function isLocalDevelopmentRequest(c: AppContext): boolean {
	if (runtimeNodeEnv(c) === "production") return false;
	const rawHostname = rawRequestHostname(c);
	if (!isLoopbackHostname(rawHostname)) return false;
	const forwardedHostname = hostnameOfHostHeader(firstHeaderValue(c.req.header("x-forwarded-host")));
	if (forwardedHostname && !isLoopbackHostname(forwardedHostname)) return false;
	if (firstHeaderValue(c.req.header("x-forwarded-proto")) === "https") return false;
	try {
		if (new URL(c.req.url).protocol === "https:") return false;
	} catch {
		return false;
	}
	return true;
}

export function resolveAllowedCorsOrigin(
	origin: string,
	c: AppContext,
): string | null {
	const normalized = normalizedHttpOrigin(origin);
	if (!normalized) return null;
	const currentRequestOrigin = resolveRequestOrigin(c);
	// A TLS terminator can leave the internal request URL as http:// while the
	// browser Origin is https://. The host is still the same public host, so
	// treat this as same-origin after the proxy has normalized the request host.
	if (normalized === currentRequestOrigin || hasSameRequestHost(normalized, currentRequestOrigin)) {
		return normalized;
	}
	if (isLocalDevelopmentRequest(c) && isApprovedLocalDevelopmentOrigin(normalized)) {
		return normalized;
	}
	return configuredOrigins(c.env).has(normalized) ? normalized : null;
}

function hasCookieSession(c: AppContext): boolean {
	const cookie = c.req.header("cookie") || "";
	return cookie
		.split(";")
		.map((entry) => entry.trim())
		.some(
			(entry) =>
				entry.startsWith("tap_token=") ||
				entry.startsWith("tap_refresh_token="),
		);
}

export async function browserOriginGuard(c: AppContext, next: Next) {
	const origin = c.req.header("origin");
	if (origin && !resolveAllowedCorsOrigin(origin, c)) {
		return c.json({ error: "Origin not allowed", code: "origin_not_allowed" }, 403);
	}
	if (!SAFE_METHODS.has(c.req.method.toUpperCase()) && hasCookieSession(c) && !origin) {
		return c.json({ error: "Origin required", code: "origin_required" }, 403);
	}
	return next();
}
