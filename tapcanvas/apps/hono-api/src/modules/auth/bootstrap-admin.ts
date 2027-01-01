import type { PrismaClient } from "@prisma/client";
import { grantTeamCreditsInTransaction } from "../team/team-credit-batch.service";
import { createPasswordRecord } from "./password";

export const DEFAULT_TAPCANVAS_ADMIN_USERNAME = "admin";
// 仅限本地开发/测试环境的兜底口令；NODE_ENV=production 下会被拒绝。
export const DEFAULT_TAPCANVAS_ADMIN_PASSWORD = "123456";
export const DEFAULT_TAPCANVAS_ADMIN_CREDITS = 100_000;
export const BOOTSTRAP_ADMIN_USER_ID = "tapcanvas_admin";

const WEAK_ADMIN_PASSWORDS = new Set([
	"123456",
	"change-me-admin-password",
	"change_me_admin_password",
	"admin",
	"password",
]);
const MIN_PRODUCTION_ADMIN_PASSWORD_LENGTH = 8;

type BootstrapAdminCredentials = {
	username: string;
	password: string;
};

function isProductionEnvironment(env: NodeJS.ProcessEnv): boolean {
	return String(env.NODE_ENV ?? "").trim().toLowerCase() === "production";
}

export function resolveBootstrapAdminCredentials(
	env: NodeJS.ProcessEnv = process.env,
): BootstrapAdminCredentials {
	const production = isProductionEnvironment(env);
	const username = String(
		env.TAPCANVAS_ADMIN_USERNAME ?? DEFAULT_TAPCANVAS_ADMIN_USERNAME,
	).trim();
	const rawPassword = env.TAPCANVAS_ADMIN_PASSWORD;
	const password =
		rawPassword === undefined
			? production
				? ""
				: DEFAULT_TAPCANVAS_ADMIN_PASSWORD
			: String(rawPassword);
	if (!/^[A-Za-z0-9_.-]{1,64}$/.test(username)) {
		throw new Error(
			"TAPCANVAS_ADMIN_USERNAME must contain 1-64 letters, digits, dots, underscores, or hyphens",
		);
	}
	if (production) {
		const normalized = password.trim().toLowerCase();
		if (
			!normalized ||
			WEAK_ADMIN_PASSWORDS.has(normalized) ||
			normalized.startsWith("change-me") ||
			normalized.startsWith("change_me") ||
			password.length < MIN_PRODUCTION_ADMIN_PASSWORD_LENGTH
		) {
			throw new Error(
				`TAPCANVAS_ADMIN_PASSWORD must be a non-default password of at least ${MIN_PRODUCTION_ADMIN_PASSWORD_LENGTH} characters when NODE_ENV=production`,
			);
		}
	}
	if (password.length < 6 || password.length > 128) {
		throw new Error("TAPCANVAS_ADMIN_PASSWORD must contain 6-128 characters");
	}
	return { username, password };
}

/**
 * Creates the documented administrator only for a fresh database. Existing
 * credentials are never rewritten during startup.
 */
export async function ensureBootstrapAdmin(
	prisma: PrismaClient,
	credentials = resolveBootstrapAdminCredentials(),
): Promise<string> {
	const matches = await prisma.users.findMany({
		where: { login: credentials.username },
		select: {
			id: true,
			role: true,
			disabled: true,
			deleted_at: true,
			password_hash: true,
			password_salt: true,
		},
		take: 2,
	});
	if (matches.length > 1) {
		throw new Error(
			`TapCanvas bootstrap administrator login ${JSON.stringify(credentials.username)} is not unique`,
		);
	}
	const existing = matches[0];
	if (existing) {
		if (
			existing.role !== "admin" ||
			Number(existing.disabled ?? 0) !== 0 ||
			existing.deleted_at !== null ||
			!existing.password_hash ||
			!existing.password_salt
		) {
			throw new Error(
				`TapCanvas bootstrap login ${JSON.stringify(credentials.username)} already belongs to an unavailable, passwordless, or non-admin account`,
			);
		}
		return existing.id;
	}

	const { hash, salt } = await createPasswordRecord(credentials.password);
	const nowIso = new Date().toISOString();
	await prisma.$transaction(async (tx) => {
		await tx.users.create({
			data: {
				id: BOOTSTRAP_ADMIN_USER_ID,
				login: credentials.username,
				name: "Somnia Studio Admin",
				password_hash: hash,
				password_salt: salt,
				password_updated_at: nowIso,
				role: "admin",
				disabled: 0,
				guest: 0,
				created_at: nowIso,
				updated_at: nowIso,
			},
		});
		const teamId = `personal_${BOOTSTRAP_ADMIN_USER_ID}`;
		await tx.teams.create({
			data: {
				id: teamId,
				name: `${credentials.username} 的个人账户`,
				credits: 0,
				credits_frozen: 0,
				max_members: 1,
				created_at: nowIso,
				updated_at: nowIso,
			},
		});
		await grantTeamCreditsInTransaction(tx, {
			teamId,
			amount: DEFAULT_TAPCANVAS_ADMIN_CREDITS,
			entryType: "topup",
			taskId: "bootstrap-admin-initial-credits",
			sourceType: "bootstrap_admin",
			sourceKey: BOOTSTRAP_ADMIN_USER_ID,
			actorUserId: BOOTSTRAP_ADMIN_USER_ID,
			note: "管理员账号首次创建赠送积分",
			nowIso,
		});
	});
	return BOOTSTRAP_ADMIN_USER_ID;
}
