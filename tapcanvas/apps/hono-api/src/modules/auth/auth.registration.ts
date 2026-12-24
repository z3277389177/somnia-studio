import type { AppContext, WorkerEnv } from "../../types";
import { getConfig } from "../../config";
import { getPrismaClient } from "../../platform/node/prisma";
import { grantTeamCreditsInTransaction } from "../team/team-credit-batch.service";
import { getPersonalBillingTeamId } from "../team/team.service";
import { consumeEmailCode } from "./auth.email-code";
import { createPasswordRecord } from "./password";

export function isPasswordRegistrationEnabled(env: WorkerEnv): boolean {
	return env.AUTH_PASSWORD_REGISTRATION_ENABLED?.trim() === "1";
}

export type EmailRegistrationInput = {
	email: string;
	code: string;
	password: string;
	username?: string | undefined;
};

export type EmailRegistrationResult = {
	userId: string;
	login: string;
	name: string;
	email: string;
	welcomeCreditsGranted: number;
};

export async function registerEmailAccount(
	c: AppContext,
	input: EmailRegistrationInput,
): Promise<EmailRegistrationResult | Response> {
	const consumed = await consumeEmailCode(c, { email: input.email, purpose: "register", code: input.code });
	if (consumed instanceof Response) return consumed;

	const login = input.username ?? input.email;
	const name = input.username ?? input.email.slice(0, input.email.indexOf("@"));
	const userId = crypto.randomUUID();
	const teamId = getPersonalBillingTeamId(userId);
	const welcomeCredits = getConfig(c.env).registerWelcomeCredits;
	const { hash, salt } = await createPasswordRecord(input.password);
	const nowIso = new Date().toISOString();

	const registered = await getPrismaClient().$transaction(async (tx) => {
		// 同邮箱或同账号名的并发注册串行化；按键排序加锁，避免两次注册相互等待。
		for (const key of [...new Set([input.email, login.toLowerCase()])].sort()) {
			await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`somnia:register:${key}`}))`;
		}
		const existing = await tx.users.findFirst({
			where: {
				OR: [
					{ login: { equals: login, mode: "insensitive" } },
					{ email: { equals: input.email, mode: "insensitive" } },
				],
			},
			select: { id: true },
		});
		if (existing) return false;
		await tx.users.create({
			data: {
				id: userId,
				login,
				name,
				email: input.email,
				password_hash: hash,
				password_salt: salt,
				password_updated_at: nowIso,
				created_at: nowIso,
				updated_at: nowIso,
			},
			select: { id: true },
		});
		await tx.teams.create({
			data: {
				id: teamId,
				name: `${login} 的个人账户`,
				credits: 0,
				credits_frozen: 0,
				max_members: 1,
				created_at: nowIso,
				updated_at: nowIso,
			},
			select: { id: true },
		});
		if (welcomeCredits > 0) {
			// 账户随用户在同一事务内创建，幂等键再兜一层，保证同一用户只入账一次。
			await grantTeamCreditsInTransaction(tx, {
				teamId,
				amount: welcomeCredits,
				entryType: "register_welcome",
				taskId: `register_welcome:${userId}`,
				taskKind: "register_welcome",
				actorUserId: userId,
				note: "新用户注册赠送",
				nowIso,
				sourceType: "register_welcome",
				sourceKey: `register_welcome:${userId}`,
			});
		}
		return true;
	});
	if (!registered) {
		return c.json({ error: "该邮箱或账号名已被使用，请直接登录", code: "email_already_registered" }, 409);
	}

	const refCode = c.req.header("x-tapcanvas-ref-code") ?? null;
	const clientIp = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? null;
	const { bindReferrerOnRegister } = await import("../referral/referral.service");
	await bindReferrerOnRegister(c, userId, refCode, clientIp, null);

	return { userId, login, name, email: input.email, welcomeCreditsGranted: welcomeCredits };
}
