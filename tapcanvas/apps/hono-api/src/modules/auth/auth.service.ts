import { getConfig } from "../../config";
import type { AppContext } from "../../types";
import { createAuthSession } from "./auth-session.service";
import { issueBrowserAuthTokens } from "./auth-token.service";
import { resolveLocalDevRole } from "./local-admin";
import { fetchWithHttpDebugLog } from "../../httpDebugLog";
import { getPrismaClient } from "../../platform/node/prisma";
import type { UserPayload } from "./auth.schemas";
import { ensurePersonalBillingTeamOnLogin } from "../team/team.service";
import {
	hasPasswordConfigured,
	verifyPasswordRecord,
} from "./password";

type PersistLoginUserInput = {
	id: string;
	login: string;
	name: string;
	avatarUrl: string | null;
	email: string | null;
	phone: string | null;
	guest: boolean;
	role: string | null;
	nowIso: string;
};

type IssueAuthPayloadInput = {
	userId: string;
	login: string;
	name: string;
	avatarUrl: string | null;
	email: string | null;
	phone: string | null;
	guest: boolean;
};

export async function persistLoginUser(
	c: AppContext,
	input: PersistLoginUserInput,
): Promise<{ created: boolean; role: string | null }> {
	const prisma = getPrismaClient();
	const existing = await prisma.users.findUnique({
		where: { id: input.id },
		select: { id: true, role: true },
	});
	if (existing) {
		const persistedRole = input.role ?? existing.role ?? null;
		await prisma.users.update({
			where: { id: input.id },
			data: {
				login: input.login,
				name: input.name,
				avatar_url: input.avatarUrl,
				email: input.email,
				phone: input.phone,
				role: persistedRole,
				guest: input.guest ? 1 : 0,
				last_seen_at: input.nowIso,
				updated_at: input.nowIso,
			},
		});
		if (!input.guest) {
			await ensurePersonalBillingTeamOnLogin(c, input.id);
		}
		return { created: false, role: persistedRole };
	}

	try {
		await prisma.users.create({
			data: {
				id: input.id,
				login: input.login,
				name: input.name,
				avatar_url: input.avatarUrl,
				email: input.email,
				phone: input.phone,
				role: input.role,
				guest: input.guest ? 1 : 0,
				last_seen_at: input.nowIso,
				created_at: input.nowIso,
				updated_at: input.nowIso,
			},
		});
		if (!input.guest) {
			await ensurePersonalBillingTeamOnLogin(c, input.id);
			const refCode = c.req.header("x-tapcanvas-ref-code") ?? null;
			const clientIp =
				c.req.header("cf-connecting-ip") ??
				c.req.header("x-forwarded-for") ??
				null;
			const { bindReferrerOnRegister } = await import(
				"../referral/referral.service"
			);
			await bindReferrerOnRegister(c, input.id, refCode, clientIp, null);
		}
		return { created: true, role: input.role };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (!/unique|constraint|duplicate/i.test(message)) {
			throw error;
		}
		const reread = await prisma.users.findUnique({
			where: { id: input.id },
			select: { role: true },
		});
		const persistedRole = input.role ?? reread?.role ?? null;
		await prisma.users.update({
			where: { id: input.id },
			data: {
				login: input.login,
				name: input.name,
				avatar_url: input.avatarUrl,
				email: input.email,
				phone: input.phone,
				role: persistedRole,
				guest: input.guest ? 1 : 0,
				last_seen_at: input.nowIso,
				updated_at: input.nowIso,
			},
		});
		if (!input.guest) {
			await ensurePersonalBillingTeamOnLogin(c, input.id);
		}
		return { created: false, role: persistedRole };
	}
}

export async function issueAuthPayload(
	c: AppContext,
	input: IssueAuthPayloadInput,
): Promise<{
	token: string;
	refreshToken: string;
	accessTokenExpiresInSeconds: number;
	refreshTokenExpiresInSeconds: number;
	user: UserPayload;
}> {
	const userRow = await getPrismaClient().users.findUnique({
		where: { id: input.userId },
		select: {
			role: true,
			password_hash: true,
		},
	});

	const payload: UserPayload = {
		sub: input.userId,
		login: input.login,
		name: input.name,
		avatarUrl: input.avatarUrl,
		email: input.email,
		phone: input.phone,
		hasPassword: hasPasswordConfigured(userRow?.password_hash),
		role: resolveLocalDevRole(c, userRow?.role ?? null),
		guest: input.guest,
	};
	const session = await createAuthSession(c, input.userId);
	const tokens = await issueBrowserAuthTokens(
		c,
		payload,
		session.id,
		session.ttlSeconds,
	);

	return {
		token: tokens.accessToken,
		refreshToken: tokens.refreshToken,
		accessTokenExpiresInSeconds: tokens.accessTokenExpiresInSeconds,
		refreshTokenExpiresInSeconds: tokens.refreshTokenExpiresInSeconds,
		user: payload,
	};
}

export async function exchangeGithubCode(c: AppContext, code: string) {
	const config = getConfig(c.env);

	if (!config.githubClientId || !config.githubClientSecret) {
		return c.json(
			{
				success: false,
				error: "GitHub OAuth is not configured",
				code: "github_oauth_not_configured",
				missing: {
					GITHUB_CLIENT_ID: !config.githubClientId,
					GITHUB_CLIENT_SECRET: !config.githubClientSecret,
				},
			},
			501,
		);
	}

	const tokenResp = await fetchWithHttpDebugLog(
		c,
		"https://github.com/login/oauth/access_token",
		{
			method: "POST",
			headers: {
				Accept: "application/json",
				"Content-Type": "application/json",
				"User-Agent": "SomniaStudio/1.0",
			},
			body: JSON.stringify({
				client_id: config.githubClientId,
				client_secret: config.githubClientSecret,
				code,
			}),
		},
		{ tag: "github:oauth" },
	);

	if (!tokenResp.ok) {
		const text = await tokenResp.text().catch(() => "");
		console.error("[auth/github] token exchange failed", {
			status: tokenResp.status,
			statusText: tokenResp.statusText,
			bodySnippet: text.slice(0, 500),
		});
		return c.json(
			{
				success: false,
				error:
					"Failed to exchange GitHub code: " +
					(tokenResp.statusText || text),
			},
			502,
		);
	}

	const tokenJson = (await tokenResp.json()) as {
		access_token?: string;
	};
	const accessToken = tokenJson.access_token;

	if (!accessToken) {
		return c.json(
			{
				success: false,
				error: "No access token from GitHub",
			},
			502,
		);
	}

	const userResp = await fetchWithHttpDebugLog(
		c,
		"https://api.github.com/user",
		{
			headers: {
				Authorization: `Bearer ${accessToken}`,
				Accept: "application/vnd.github+json",
				"User-Agent": "SomniaStudio/1.0",
			},
		},
		{ tag: "github:user" },
	);

	if (!userResp.ok) {
		const text = await userResp.text().catch(() => "");
		console.error("[auth/github] fetch user failed", {
			status: userResp.status,
			statusText: userResp.statusText,
			bodySnippet: text.slice(0, 500),
		});
		return c.json(
			{
				success: false,
				error:
					"Failed to fetch GitHub user: " +
					(userResp.statusText || text),
			},
			502,
		);
	}

	const user = (await userResp.json()) as {
		id: number | string;
		login: string;
		name?: string | null;
		avatar_url?: string | null;
	};

	let primaryEmail: string | undefined;
	try {
		const emailResp = await fetchWithHttpDebugLog(
			c,
			"https://api.github.com/user/emails",
			{
				headers: {
					Authorization: `Bearer ${accessToken}`,
					Accept: "application/vnd.github+json",
					"User-Agent": "SomniaStudio/1.0",
				},
			},
			{ tag: "github:emails" },
		);
		if (emailResp.ok) {
			const emailData = (await emailResp.json()) as any[];
			if (Array.isArray(emailData) && emailData.length > 0) {
				const primary =
					emailData.find((e: any) => e.primary) ?? emailData[0];
				if (primary?.email && typeof primary.email === "string") {
					primaryEmail = primary.email;
				}
			}
		}
	} catch {
		// ignore email errors, keep primaryEmail undefined
	}

	const payload: UserPayload = {
		sub: String(user.id),
		login: user.login,
		name: user.name || user.login,
		avatarUrl: user.avatar_url ?? null,
		email: primaryEmail ?? null,
		phone: null,
		hasPassword: false,
		role: resolveLocalDevRole(c, null),
		guest: false,
	};
	const persistedRole = resolveLocalDevRole(c, null);

	const nowIso = new Date().toISOString();
	await persistLoginUser(c, {
		id: payload.sub,
		login: payload.login,
		name: payload.name ?? payload.login,
		avatarUrl: payload.avatarUrl ?? null,
		email: payload.email ?? null,
		phone: null,
		guest: false,
		role: persistedRole,
		nowIso,
	});
	return issueAuthPayload(c, {
		userId: payload.sub,
		login: payload.login,
		name: payload.name ?? payload.login,
		avatarUrl: payload.avatarUrl ?? null,
		email: payload.email ?? null,
		phone: null,
		guest: false,
	});
}

export async function createGuestUser(c: AppContext, nickname?: string) {
	const id = crypto.randomUUID();
	const trimmed =
		typeof nickname === "string" ? nickname.trim().slice(0, 32) : "";
	const normalizedLogin = trimmed
		? trimmed.replace(/[^\w-]/g, "").toLowerCase()
		: "";
	const login = normalizedLogin || `guest_${id.slice(0, 8)}`;
	const name = trimmed || `Guest ${id.slice(0, 4).toUpperCase()}`;

	const nowIso = new Date().toISOString();
	await persistLoginUser(c, {
		id,
		login,
		name,
		avatarUrl: null,
		email: null,
		phone: null,
		guest: true,
		role: resolveLocalDevRole(c, null),
		nowIso,
	});

	return issueAuthPayload(c, {
		userId: id,
		login,
		name,
		avatarUrl: null,
		email: null,
		phone: null,
		guest: true,
	});
}

export async function loginWithCredentials(
	c: AppContext,
	username: string,
	password: string,
) {
	const identifier = username.trim();
	const candidates = await getPrismaClient().users.findMany({
		where: {
			deleted_at: null,
			OR: [
				{ login: { equals: identifier, mode: "insensitive" } },
				{ email: { equals: identifier, mode: "insensitive" } },
			],
		},
		select: {
			id: true,
			login: true,
			name: true,
			avatar_url: true,
			email: true,
			phone: true,
			guest: true,
			disabled: true,
			password_hash: true,
			password_salt: true,
		},
		take: 5,
	});
	// 历史数据允许仅大小写不同的账号并存：有完全匹配的账号时优先，否则才按忽略大小写匹配。
	const exact = candidates.filter((row) => row.login === identifier || row.email === identifier);
	const matchingUsers = exact.length > 0 ? exact : candidates;
	if (matchingUsers.length > 1) {
		return c.json(
			{ success: false, error: "账号数据不唯一，请联系管理员", code: "login_not_unique" },
			409,
		);
	}
	const userRow = matchingUsers[0];

	if (!userRow) {
		return c.json({ success: false, error: "账号或密码错误" }, 401);
	}
	if (Number(userRow.disabled ?? 0) !== 0) {
		return c.json({ success: false, error: "账号已被禁用", code: "user_disabled" }, 403);
	}
	if (!hasPasswordConfigured(userRow.password_hash) || !userRow.password_salt) {
		return c.json(
			{ success: false, error: "该账号尚未设置密码", code: "password_not_set" },
			401,
		);
	}

	const matched = await verifyPasswordRecord({
		password,
		hash: userRow.password_hash ?? "",
		salt: userRow.password_salt,
	});
	if (!matched) {
		return c.json({ success: false, error: "账号或密码错误" }, 401);
	}

	const nowIso = new Date().toISOString();
	await getPrismaClient().users.update({
		where: { id: userRow.id },
		data: { last_seen_at: nowIso, updated_at: nowIso },
	});
	if (Number(userRow.guest ?? 0) === 0) {
		await ensurePersonalBillingTeamOnLogin(c, userRow.id);
	}

	return issueAuthPayload(c, {
		userId: userRow.id,
		login: userRow.login,
		name: userRow.name || userRow.login,
		avatarUrl: userRow.avatar_url ?? null,
		email: userRow.email ?? null,
		phone: userRow.phone ?? null,
		guest: Number(userRow.guest ?? 0) !== 0,
	});
}
