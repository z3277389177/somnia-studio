// 邮箱验证码：发码、核销，以及依赖验证码的登录与密码重置。
import type { AppContext } from "../../types";
import { getConfig } from "../../config";
import { getPrismaClient } from "../../platform/node/prisma";
import { ensurePersonalBillingTeamOnLogin } from "../team/team.service";
import { resolveEmailChannel, sendAuthEmail } from "./email-channel";
import { renderAuthCodeEmail } from "./email-templates";
import { issueAuthPayload } from "./auth.service";
import { createPasswordRecord } from "./password";

export const EMAIL_CODE_PURPOSES = ["register", "login", "reset_password"] as const;
export type EmailCodePurpose = (typeof EMAIL_CODE_PURPOSES)[number];

export const EMAIL_CODE_TTL_SECONDS = 10 * 60;
export const EMAIL_CODE_RESEND_COOLDOWN_SECONDS = 60;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;

function randomDigits(length: number): string {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (byte) => byte % 10).join("");
}

async function sha256Hex(input: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function findActiveUserByEmail(email: string) {
	return getPrismaClient().users.findFirst({
		where: { email: { equals: email, mode: "insensitive" }, deleted_at: null },
		select: {
			id: true,
			login: true,
			name: true,
			avatar_url: true,
			email: true,
			phone: true,
			guest: true,
			disabled: true,
		},
	});
}

export type EmailCodeRequestResult = { sent: true; expiresInSeconds: number; devCode?: string };

export async function requestEmailCode(
	c: AppContext,
	input: { email: string; purpose: EmailCodePurpose },
): Promise<EmailCodeRequestResult | Response> {
	const { email, purpose } = input;
	const registered = Boolean(await findActiveUserByEmail(email));
	if (purpose === "register" && registered) {
		return c.json({ error: "该邮箱已注册，请直接登录", code: "email_already_registered" }, 409);
	}
	if (purpose !== "register" && !registered) {
		return c.json({ error: "该邮箱尚未注册，请先注册", code: "email_not_registered" }, 404);
	}

	const prisma = getPrismaClient();
	const now = Date.now();
	const recent = await prisma.email_login_codes.findFirst({
		where: {
			email,
			purpose,
			created_at: { gt: new Date(now - EMAIL_CODE_RESEND_COOLDOWN_SECONDS * 1000).toISOString() },
		},
		orderBy: { created_at: "desc" },
		select: { created_at: true },
	});
	if (recent) {
		const retryAfterSeconds = Math.max(
			1,
			Math.ceil((Date.parse(recent.created_at) + EMAIL_CODE_RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000),
		);
		return c.json(
			{ error: `发送过于频繁，请 ${retryAfterSeconds} 秒后再试`, code: "email_code_cooldown", retryAfterSeconds },
			429,
		);
	}

	const config = getConfig(c.env);
	const channel = resolveEmailChannel(config);
	const devEcho = !channel && config.authEmailDevEcho;
	if (!channel && !devEcho) {
		return c.json({ error: "邮件服务未配置", code: "email_service_not_configured" }, 503);
	}

	const nowIso = new Date(now).toISOString();
	const code = randomDigits(6);
	const salt = crypto.randomUUID();
	const row = await prisma.email_login_codes.create({
		data: {
			id: crypto.randomUUID(),
			email,
			purpose,
			code_salt: salt,
			code_hash: await sha256Hex(`${salt}:${code}`),
			expires_at: new Date(now + EMAIL_CODE_TTL_SECONDS * 1000).toISOString(),
			used_at: null,
			created_at: nowIso,
			updated_at: nowIso,
		},
		select: { id: true },
	});

	if (devEcho) {
		console.log(`[auth/email] dev echo ${purpose} code for ${email}: ${code}`);
	} else {
		try {
			await sendAuthEmail(c, {
				to: email,
				...renderAuthCodeEmail({
					purpose,
					code,
					expiresInMinutes: EMAIL_CODE_TTL_SECONDS / 60,
					welcomeCredits: purpose === "register" ? config.registerWelcomeCredits : undefined,
				}),
			});
		} catch (error: unknown) {
			console.error("[auth/email] send failed", {
				channel,
				message: error instanceof Error ? error.message : String(error),
			});
			// 发送失败即作废这条记录，否则冷却期会把用户锁住。
			await prisma.email_login_codes.update({
				where: { id: row.id },
				data: { used_at: nowIso, updated_at: nowIso },
			});
			return c.json({ error: "验证码发送失败，请稍后再试", code: "email_send_failed" }, 502);
		}
	}

	return {
		sent: true,
		expiresInSeconds: EMAIL_CODE_TTL_SECONDS,
		...(devEcho && c.env.NODE_ENV !== "production" ? { devCode: code } : {}),
	};
}

/** 只认该邮箱该用途最新一条验证码：未使用、未过期、错误次数未用尽，且比对通过后原子核销。 */
export async function consumeEmailCode(
	c: AppContext,
	input: { email: string; purpose: EmailCodePurpose; code: string },
): Promise<{ ok: true } | Response> {
	const invalid = (): Response =>
		c.json({ error: "验证码不正确或已过期", code: "email_code_invalid" }, 401);
	const prisma = getPrismaClient();
	const nowIso = new Date().toISOString();
	const row = await prisma.email_login_codes.findFirst({
		where: { email: input.email, purpose: input.purpose },
		orderBy: { created_at: "desc" },
		select: { id: true, code_salt: true, code_hash: true, expires_at: true, used_at: true, attempts: true },
	});
	if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now() || row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
		return invalid();
	}
	if ((await sha256Hex(`${row.code_salt}:${input.code}`)) !== row.code_hash) {
		await prisma.email_login_codes.update({
			where: { id: row.id },
			data: { attempts: { increment: 1 }, updated_at: nowIso },
		});
		return invalid();
	}
	const consumed = await prisma.email_login_codes.updateMany({
		where: { id: row.id, used_at: null },
		data: { used_at: nowIso, updated_at: nowIso },
	});
	return consumed.count === 1 ? { ok: true } : invalid();
}

export async function loginWithEmailCode(
	c: AppContext,
	email: string,
	code: string,
) {
	const consumed = await consumeEmailCode(c, { email, purpose: "login", code });
	if (consumed instanceof Response) return consumed;

	const user = await findActiveUserByEmail(email);
	if (!user) return c.json({ error: "该邮箱尚未注册，请先注册", code: "email_not_registered" }, 404);
	if (Number(user.disabled ?? 0) !== 0) {
		return c.json({ success: false, error: "账号已被禁用", code: "user_disabled" }, 403);
	}

	const nowIso = new Date().toISOString();
	await getPrismaClient().users.update({
		where: { id: user.id },
		data: { last_seen_at: nowIso, updated_at: nowIso },
	});
	if (Number(user.guest ?? 0) === 0) {
		await ensurePersonalBillingTeamOnLogin(c, user.id);
	}

	return issueAuthPayload(c, {
		userId: user.id,
		login: user.login,
		name: user.name || user.login,
		avatarUrl: user.avatar_url ?? null,
		email: user.email ?? null,
		phone: user.phone ?? null,
		guest: Number(user.guest ?? 0) !== 0,
	});
}

export async function resetPasswordWithEmailCode(
	c: AppContext,
	input: { email: string; code: string; newPassword: string },
): Promise<{ success: true } | Response> {
	const consumed = await consumeEmailCode(c, { email: input.email, purpose: "reset_password", code: input.code });
	if (consumed instanceof Response) return consumed;

	const user = await findActiveUserByEmail(input.email);
	if (!user) return c.json({ error: "该邮箱尚未注册，请先注册", code: "email_not_registered" }, 404);

	const { hash, salt } = await createPasswordRecord(input.newPassword);
	const nowIso = new Date().toISOString();
	await getPrismaClient().$transaction(async (tx) => {
		await tx.users.update({
			where: { id: user.id },
			data: { password_hash: hash, password_salt: salt, password_updated_at: nowIso, updated_at: nowIso },
		});
		await tx.auth_sessions.updateMany({
			where: { user_id: user.id, revoked_at: null },
			data: { revoked_at: nowIso, revoked_reason: "password_reset" },
		});
	});
	return { success: true };
}
