import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppContext, AppEnv } from "../../types";
import {
	AuthResponseSchema,
	BrowserAuthResponseSchema,
	EmailCodeRequestSchema,
	EmailCodeVerifySchema,
	EmailRegistrationRequestSchema,
	GithubExchangeRequestSchema,
	CredentialLoginRequestSchema,
	PasswordResetRequestSchema,
} from "./auth.schemas";
import {
	exchangeGithubCode,
	issueAuthPayload,
	loginWithCredentials,
} from "./auth.service";
import { getConfig } from "../../config";
import { authMiddleware, resolveAuth } from "../../middleware/auth";
import { getPrismaClient } from "../../platform/node/prisma";
import {
	parseUserGenerationPrefs,
	resolveEffectiveUserGenerationPrefs,
	sanitizeUserGenerationPrefs,
} from "./generation-prefs";
import { agentsCliAuthRouter } from "./agents-cli-auth.routes";
import { attachAuthCookies, clearAuthCookies } from "./auth.cookies";
import { refreshBrowserAuthSession } from "./auth-token.service";
import { AppError } from "../../middleware/error";
import { isPasswordRegistrationEnabled, registerEmailAccount } from "./auth.registration";
import { loginWithEmailCode, requestEmailCode, resetPasswordWithEmailCode } from "./auth.email-code";
import { resolveEmailChannel } from "./email-channel";
import { isWechatOfficialEnabled } from "./wechat-official.service";
import { wechatOfficialRouter } from "./wechat-official.routes";

export const authRouter = new Hono<AppEnv>();

authRouter.route("/agents-cli", agentsCliAuthRouter);
authRouter.route("/wechat-official", wechatOfficialRouter);

const authBodyLimit = bodyLimit({
	maxSize: 2048,
	onError: (c) => c.json({ error: "请求体过大" }, 413),
});

// 前端按这组能力位渲染登录层：未配置的通道与第三方登录对应位为 false，入口自动隐藏。
function readAuthProviders(c: AppContext) {
	const config = getConfig(c.env);
	const emailReady = Boolean(resolveEmailChannel(config)) || config.authEmailDevEcho;
	return {
		passwordLogin: true,
		emailRegistration: isPasswordRegistrationEnabled(c.env) && emailReady,
		emailCodeLogin: emailReady,
		passwordReset: emailReady,
		wechatOfficial: isWechatOfficialEnabled(c.env),
		github: Boolean(config.githubClientId && config.githubClientSecret),
		welcomeCredits: config.registerWelcomeCredits,
	};
}

function normalizeRedirectTarget(
	raw: string | null,
	base?: string | null,
	allowedOriginsRaw?: string,
): string | null {
	if (!raw) return null;
	try {
		const candidate = base ? new URL(raw, base) : new URL(raw);
		if (candidate.protocol !== "http:" && candidate.protocol !== "https:") return null;
		const baseOrigin = base ? new URL(base).origin : null;
		const allowedOrigins = new Set(
			String(allowedOriginsRaw || "")
				.split(",")
				.map((value) => value.trim())
				.filter(Boolean)
				.map((value) => new URL(value).origin),
		);
		if (candidate.origin === baseOrigin || allowedOrigins.has(candidate.origin)) {
			return candidate.toString();
		}
		return null;
	} catch {
		return null;
	}
}

function buildLoginRedirectUrl(
	loginUrl: string | null,
	redirectTarget: string | null,
): string | null {
	if (!loginUrl) return null;
	try {
		const url = new URL(loginUrl);
		if (redirectTarget) {
			url.searchParams.set("redirect", redirectTarget);
		}
		return url.toString();
	} catch {
		if (!redirectTarget) return loginUrl;
		const separator = loginUrl.includes("?") ? "&" : "?";
		return `${loginUrl}${separator}redirect=${encodeURIComponent(
			redirectTarget,
		)}`;
	}
}

function browserAuthResponse(input: { user: unknown }) {
	return BrowserAuthResponseSchema.parse({
		authenticated: true,
		user: input.user,
	});
}

function attachValidatedAuthCookies(
	c: Parameters<typeof attachAuthCookies>[0],
	input: ReturnType<typeof AuthResponseSchema.parse>,
): void {
	attachAuthCookies(c, {
		accessToken: input.token,
		refreshToken: input.refreshToken,
		accessTokenExpiresInSeconds: input.accessTokenExpiresInSeconds,
		refreshTokenExpiresInSeconds: input.refreshTokenExpiresInSeconds,
	});
}

authRouter.get("/session", async (c) => {
	const config = getConfig(c.env);
	const requestedRedirect =
		c.req.query("redirect") || c.req.query("redirect_uri") || null;
	const normalizedRedirect = normalizeRedirectTarget(
		requestedRedirect,
		config.loginUrl ?? c.req.url,
		typeof c.env.CORS_ALLOWED_ORIGINS === "string" ? c.env.CORS_ALLOWED_ORIGINS : undefined,
	);

	const resolved = await resolveAuth(c);

	if (resolved) {
		if (normalizedRedirect) {
			return c.redirect(normalizedRedirect, 302);
		}
		return c.json(browserAuthResponse({ user: resolved.payload }));
	}

	const loginRedirect = buildLoginRedirectUrl(
		config.loginUrl,
		normalizedRedirect,
	);

	if (loginRedirect && normalizedRedirect) {
		return c.redirect(loginRedirect, 302);
	}

	if (loginRedirect) {
		return c.json(
			{
				authenticated: false,
				error: "Unauthorized",
				loginUrl: loginRedirect,
			},
			401,
		);
	}

	return c.json({ authenticated: false, error: "Unauthorized" }, 401);
});

authRouter.post("/refresh", async (c) => {
	try {
		const refreshed = await refreshBrowserAuthSession(c);
		attachAuthCookies(c, refreshed.tokens);
		return c.json(browserAuthResponse({ user: refreshed.user }));
	} catch (error: unknown) {
		if (error instanceof AppError && (error.status === 401 || error.status === 403)) {
			clearAuthCookies(c);
			return c.json(
				{ error: error.message, code: error.code },
				error.status === 403 ? 403 : 401,
			);
		}
		throw error;
	}
});

authRouter.post("/github/exchange", async (c) => {
	const body = await c.req.json().catch(() => ({}));
	const parsed = GithubExchangeRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json(
			{ error: "Invalid request body", issues: parsed.error.issues },
			400,
		);
	}

	const result = await exchangeGithubCode(c, parsed.data.code);

	// exchangeGithubCode may return a Hono Response on error
	if (result instanceof Response) {
		return result;
	}

	const validated = AuthResponseSchema.parse(result);
	attachValidatedAuthCookies(c, validated);
	return c.json(browserAuthResponse(validated));
});

function validationError(c: AppContext, error: { issues: { message: string }[] }): Response {
	return c.json({ error: error.issues[0]?.message ?? "请求参数不合法" }, 400);
}

authRouter.get("/providers", (c) => {
	c.header("Cache-Control", "no-store");
	return c.json(readAuthProviders(c));
});

// 兼容旧客户端：只返回注册开关。
authRouter.get("/registration", (c) => {
	c.header("Cache-Control", "no-store");
	return c.json({ enabled: readAuthProviders(c).emailRegistration });
});

const sendEmailCode = async (c: AppContext): Promise<Response> => {
	const body: unknown = await c.req.json().catch(() => null);
	const parsed = EmailCodeRequestSchema.safeParse(body);
	if (!parsed.success) return validationError(c, parsed.error);
	if (parsed.data.purpose === "register" && !isPasswordRegistrationEnabled(c.env)) {
		return c.json({ error: "当前未开放注册，请联系管理员", code: "registration_disabled" }, 403);
	}
	const result = await requestEmailCode(c, parsed.data);
	return result instanceof Response ? result : c.json(result);
};
authRouter.post("/email/code", authBodyLimit, sendEmailCode);
authRouter.post("/email/request", authBodyLimit, sendEmailCode);

authRouter.post("/email/verify", authBodyLimit, async (c) => {
	const body: unknown = await c.req.json().catch(() => null);
	const parsed = EmailCodeVerifySchema.safeParse(body);
	if (!parsed.success) return validationError(c, parsed.error);
	const result = await loginWithEmailCode(c, parsed.data.email, parsed.data.code);
	if (result instanceof Response) return result;
	const validated = AuthResponseSchema.parse(result);
	attachValidatedAuthCookies(c, validated);
	return c.json(browserAuthResponse({ user: validated.user }));
});

authRouter.post("/register", authBodyLimit, async (c) => {
	if (!isPasswordRegistrationEnabled(c.env)) {
		return c.json({ error: "当前未开放注册，请联系管理员", code: "registration_disabled" }, 403);
	}
	const body: unknown = await c.req.json().catch(() => null);
	const parsed = EmailRegistrationRequestSchema.safeParse(body);
	if (!parsed.success) return validationError(c, parsed.error);

	const registered = await registerEmailAccount(c, parsed.data);
	if (registered instanceof Response) return registered;

	// 注册即登录：直接下发 HttpOnly 会话 Cookie。
	const validated = AuthResponseSchema.parse(
		await issueAuthPayload(c, {
			userId: registered.userId,
			login: registered.login,
			name: registered.name,
			avatarUrl: null,
			email: registered.email,
			phone: null,
			guest: false,
		}),
	);
	attachValidatedAuthCookies(c, validated);
	return c.json(
		{ authenticated: true, user: validated.user, welcomeCreditsGranted: registered.welcomeCreditsGranted },
		201,
	);
});

authRouter.post("/password/reset", authBodyLimit, async (c) => {
	const body: unknown = await c.req.json().catch(() => null);
	const parsed = PasswordResetRequestSchema.safeParse(body);
	if (!parsed.success) return validationError(c, parsed.error);
	const result = await resetPasswordWithEmailCode(c, parsed.data);
	return result instanceof Response ? result : c.json(result);
});

// 登录参数不合规时不向用户暴露校验规则：账号或密码没填单独提示，
// 其余（长度、格式不符）与校验不通过一样按「账号或密码错误」处理。
function rejectLoginRequest(c: AppContext, body: unknown): Response {
	const credentials = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
	const missing = [credentials.username, credentials.password].some(
		(value) => typeof value !== "string" || !value.trim(),
	);
	return missing
		? c.json({ success: false, error: "请输入账号和密码", code: "login_credentials_required" }, 400)
		: c.json({ success: false, error: "账号或密码错误" }, 401);
}

authRouter.post("/login", async (c) => {
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = CredentialLoginRequestSchema.safeParse(body);
	if (!parsed.success) return rejectLoginRequest(c, body);

	const result = await loginWithCredentials(
		c,
		parsed.data.username,
		parsed.data.password,
	);
	if (result instanceof Response) return result;

	const validated = AuthResponseSchema.parse(result);
	attachValidatedAuthCookies(c, validated);
	return c.json(browserAuthResponse(validated));
});

authRouter.get("/notification-preferences", authMiddleware, async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);

	const user = await getPrismaClient().users.findUnique({
		where: { id: userId },
		select: { email_marketing_opt_out: true },
	});
	if (!user) return c.json({ error: "User not found" }, 404);

	return c.json({ emailMarketing: user.email_marketing_opt_out === 0 });
});

authRouter.put("/notification-preferences", authMiddleware, async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);

	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const emailMarketing = typeof body.emailMarketing === "boolean" ? body.emailMarketing : null;
	if (emailMarketing === null) {
		return c.json({ error: "Invalid request body: emailMarketing must be boolean" }, 400);
	}

	await getPrismaClient().users.update({
		where: { id: userId },
		data: { email_marketing_opt_out: emailMarketing ? 0 : 1 },
	});

	return c.json({ emailMarketing });
});

// 用户账号生成偏好（最近一次明确选择的生图/视频模型与规格）。
// GET 返回补齐新账号初始值后的有效偏好；PUT 合并本次明确变更，未提交字段保持不变。
authRouter.get("/generation-preferences", authMiddleware, async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const user = await getPrismaClient().users.findUnique({
		where: { id: userId },
		select: { generation_prefs: true },
	});
	if (!user) return c.json({ error: "User not found" }, 404);
	return c.json({
		prefs: resolveEffectiveUserGenerationPrefs(
			parseUserGenerationPrefs(user.generation_prefs),
		),
	});
});

authRouter.put("/generation-preferences", authMiddleware, async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => null)) as unknown;
	if (!body || typeof body !== "object" || Array.isArray(body)) {
		return c.json({ error: "Invalid request body" }, 400);
	}
	const patch = sanitizeUserGenerationPrefs(body);
	if (!patch) {
		return c.json({ error: "Invalid request body: at least one generation preference is required" }, 400);
	}
	const user = await getPrismaClient().users.findUnique({
		where: { id: userId },
		select: { generation_prefs: true },
	});
	if (!user) return c.json({ error: "User not found" }, 404);
	const prefs = resolveEffectiveUserGenerationPrefs({
		...(parseUserGenerationPrefs(user.generation_prefs) ?? {}),
		...patch,
	});
	await getPrismaClient().users.update({
		where: { id: userId },
		data: { generation_prefs: JSON.stringify(prefs) },
	});
	return c.json({ prefs });
});
