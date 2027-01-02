/**
 * 登录 cookie 的写入。
 *
 * 单独成文件是为了打破循环依赖：auth.routes.ts 要挂载 wechat-official.routes.ts，
 * 而后者又需要 attachAuthCookies —— 若从 auth.routes.ts 导入就形成环。
 * 任何新的子路由需要写登录态时，都从这里导入，不要回头去 import auth.routes。
 */
import { deleteCookie, setCookie } from "hono/cookie";
import type { AppContext } from "../../types";

const DEFAULT_COOKIE_TTL_SECONDS = 7 * 24 * 60 * 60;
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type CookieRequestSecurity = {
	forwardedProto?: string;
	forwardedHost?: string;
	requestUrl?: string;
	nodeEnv?: string;
};

function firstHeaderValue(raw: string | undefined): string {
	return (raw || "").split(",")[0]?.trim().toLowerCase() || "";
}

function hostnameOfHostHeader(raw: string | undefined): string {
	const value = String(raw ?? "").trim().toLowerCase();
	if (!value) return "";
	if (value.startsWith("[")) {
		const end = value.indexOf("]");
		return end > 0 ? value.slice(0, end + 1) : value;
	}
	return value.split(":")[0] || "";
}

function isLoopbackHost(hostHeader: string | undefined): boolean {
	return LOOPBACK_HOSTNAMES.has(hostnameOfHostHeader(hostHeader));
}

function resolveRequestCookieSecurity(c: AppContext): CookieRequestSecurity {
	const envNodeEnv = (c.env as { NODE_ENV?: unknown } | undefined)?.NODE_ENV;
	return {
		forwardedProto: c.req.header("x-forwarded-proto"),
		forwardedHost: c.req.header("x-forwarded-host"),
		requestUrl: c.req.url,
		nodeEnv:
			typeof envNodeEnv === "string" && envNodeEnv.trim()
				? envNodeEnv
				: process.env.NODE_ENV,
	};
}

export function resolveCookieOptions(
	hostHeader?: string,
	maxAge = DEFAULT_COOKIE_TTL_SECONDS,
	security: CookieRequestSecurity = {},
) {
	const forwardedProto = firstHeaderValue(security.forwardedProto);
	const forwardedHost = firstHeaderValue(security.forwardedHost);
	const nodeEnv = String(security.nodeEnv ?? process.env.NODE_ENV ?? "").trim().toLowerCase();

	let isHttps = forwardedProto === "https";
	if (!forwardedProto && security.requestUrl) {
		try {
			isHttps = new URL(security.requestUrl).protocol === "https:";
		} catch {
			isHttps = false;
		}
	}

	// 仅当非生产环境、直连与转发 Host 均为回环地址且全程 HTTP 时才按本地开发处理，
	// 避免伪造 Host: localhost 或 X-Forwarded-Proto: https 时降级 Secure 属性。
	const localDevelopment =
		isLoopbackHost(hostHeader) &&
		(!forwardedHost || isLoopbackHost(forwardedHost)) &&
		!isHttps &&
		nodeEnv !== "production";

	if (localDevelopment) {
		// Dev 环境：不设置 domain，使用 Lax，允许 http
		return {
			path: "/",
			sameSite: "Lax" as const,
			secure: false,
			httpOnly: true,
			maxAge,
		};
	}

	return {
		path: "/",
		sameSite: "Lax" as const,
		secure: true,
		httpOnly: true,
		maxAge,
	};
}

function resolveSessionMarkerOptions(
	hostHeader: string | undefined,
	maxAge: number | undefined,
	security: CookieRequestSecurity,
) {
	return {
		...resolveCookieOptions(hostHeader, maxAge, security),
		httpOnly: false,
	};
}

function resolveRefreshCookieOptions(
	hostHeader: string | undefined,
	maxAge: number | undefined,
	security: CookieRequestSecurity,
) {
	return resolveCookieOptions(hostHeader, maxAge, security);
}

function requestHostHeader(c: AppContext): string | undefined {
	const hostHeader = c.req.header("host");
	if (hostHeader) return hostHeader;
	try {
		return new URL(c.req.url).host;
	} catch {
		return undefined;
	}
}

export function attachAuthCookies(
	c: AppContext,
	input: {
		accessToken: string;
		refreshToken: string;
		accessTokenExpiresInSeconds: number;
		refreshTokenExpiresInSeconds: number;
	},
) {
	const host = requestHostHeader(c);
	const security = resolveRequestCookieSecurity(c);
	setCookie(
		c,
		"tap_token",
		input.accessToken,
		resolveCookieOptions(host, input.accessTokenExpiresInSeconds, security),
	);
	setCookie(
		c,
		"tap_refresh_token",
		input.refreshToken,
		resolveRefreshCookieOptions(host, input.refreshTokenExpiresInSeconds, security),
	);
	setCookie(
		c,
		"tap_session_present",
		"1",
		resolveSessionMarkerOptions(host, input.refreshTokenExpiresInSeconds, security),
	);
}

export function clearAuthCookies(c: AppContext): void {
	const host = requestHostHeader(c);
	const security = resolveRequestCookieSecurity(c);
	deleteCookie(c, "tap_token", resolveCookieOptions(host, undefined, security));
	deleteCookie(c, "tap_refresh_token", resolveRefreshCookieOptions(host, undefined, security));
	deleteCookie(c, "tap_session_present", resolveSessionMarkerOptions(host, undefined, security));
}
