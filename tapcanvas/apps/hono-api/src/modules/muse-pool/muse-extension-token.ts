import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "../../middleware/error";
import type { AppContext } from "../../types";
import { normalizedHttpOrigin, resolveRequestOrigin } from "../../middleware/http-security";

// 浏览器扩展导入令牌（CESH-110）：`<base64url(claims)>.<base64url(HMAC-SHA256)>` 两段式，
// 与登录 JWT（三段式）结构互不兼容，不能互相当作对方使用。15 分钟有效，仅限扩展导入接口。

export const MUSE_EXTENSION_TOKEN_TTL_SECONDS = 15 * 60;
const MUSE_EXTENSION_TOKEN_PURPOSE = "muse_pool_extension_import";
export const MUSE_EXTENSION_CONNECT_CODE_PREFIX = "somnia-ext:";
// 与 JWT 共用 jwtSecret，但签名输入带域前缀，两类令牌互不可验。
const SIGNING_CONTEXT = "somnia-muse-ext:v1";
const IMPORT_URL_PATH = `/api/admin/muse-pool/extension/import`;

export type MuseExtensionTokenClaims = {
	purpose: typeof MUSE_EXTENSION_TOKEN_PURPOSE;
	sub: string;
	iat: number;
	exp: number;
	jti: string;
};

function signPayload(payload: string, secret: string): string {
	return createHmac("sha256", secret).update(`${SIGNING_CONTEXT}:${payload}`).digest("base64url");
}

export function signMuseExtensionToken(
	adminUserId: string,
	secret: string,
	now: number = Date.now(),
): { token: string; expiresAt: string } {
	const iat = Math.floor(now / 1000);
	const exp = iat + MUSE_EXTENSION_TOKEN_TTL_SECONDS;
	const claims: MuseExtensionTokenClaims = {
		purpose: MUSE_EXTENSION_TOKEN_PURPOSE,
		sub: adminUserId,
		iat,
		exp,
		jti: randomBytes(16).toString("base64url"),
	};
	const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
	return { token: `${payload}.${signPayload(payload, secret)}`, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyMuseExtensionToken(
	token: string,
	secret: string,
	now: number = Date.now(),
): MuseExtensionTokenClaims | null {
	const [payload, signature, extra] = token.split(".");
	if (!payload || !signature || extra !== undefined) return null;
	if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
	const expected = Buffer.from(signPayload(payload, secret), "utf8");
	const received = Buffer.from(signature, "utf8");
	if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

	let claims: Partial<MuseExtensionTokenClaims>;
	try {
		claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
	} catch {
		return null;
	}
	if (claims.purpose !== MUSE_EXTENSION_TOKEN_PURPOSE || typeof claims.sub !== "string" || !claims.sub) return null;
	if (typeof claims.exp !== "number" || claims.exp <= Math.floor(now / 1000)) return null;
	return claims as MuseExtensionTokenClaims;
}

export function buildMuseExtensionConnectCode(input: { importUrl: string; token: string; expiresAt: string }): string {
	return MUSE_EXTENSION_CONNECT_CODE_PREFIX
		+ Buffer.from(JSON.stringify(input), "utf8").toString("base64url");
}

/** 导入地址 = 管理端 Origin + /api/admin/muse-pool/extension/import；显式 origin 优先，否则取请求来源。 */
export function resolveMuseExtensionImportUrl(c: AppContext, explicitOrigin?: string): string {
	const origin = explicitOrigin ? normalizedHttpOrigin(explicitOrigin) : resolveRequestOrigin(c);
	if (!origin) {
		throw new AppError("无法确定管理端地址，请在请求体显式传入 origin", {
			status: 400, code: "muse_pool_extension_origin_invalid",
		});
	}
	return `${origin}${IMPORT_URL_PATH}`;
}
