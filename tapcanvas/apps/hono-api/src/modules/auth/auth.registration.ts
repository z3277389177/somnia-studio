import type { WorkerEnv } from "../../types";
import { getPrismaClient } from "../../platform/node/prisma";
import { resolveBootstrapAdminCredentials } from "./bootstrap-admin";
import { createPasswordRecord } from "./password";

export function isPasswordRegistrationEnabled(env: WorkerEnv): boolean {
	return env.AUTH_PASSWORD_REGISTRATION_ENABLED?.trim() === "1";
}

export async function registerPasswordAccount(input: { username: string; password: string }) {
	const login = input.username;
	const normalized = login.toLowerCase();
	if (normalized === resolveBootstrapAdminCredentials().username.toLowerCase()) return null;

	const { hash, salt } = await createPasswordRecord(input.password);
	const now = new Date().toISOString();
	return getPrismaClient().$transaction(async (tx) => {
		// 历史账号目录允许重复 login。序列化同名自助注册，不改写历史记录。
		await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`somnia:register:${normalized}`}))`;
		const existing = await tx.$queryRaw<{ id: string }[]>`
			SELECT id FROM users WHERE lower(login) = ${normalized} LIMIT 1
		`;
		if (existing.length) return null;
		return tx.users.create({
			data: {
				id: crypto.randomUUID(),
				login,
				name: login,
				password_hash: hash,
				password_salt: salt,
				password_updated_at: now,
				created_at: now,
				updated_at: now,
			},
			select: { login: true },
		});
	});
}
