import type { WorkerEnv } from "./types";

export const DEFAULT_REGISTER_WELCOME_CREDITS = 50;

export type AppConfig = {
	jwtSecret: string;
	githubClientId: string | null;
	githubClientSecret: string | null;
	loginUrl: string | null;
	resendApiKey: string | null;
	resendFrom: string | null;
	authEmailDevEcho: boolean;
	registerWelcomeCredits: number;
	aliyunEmailAccessKeyId: string | null;
	aliyunEmailAccessKeySecret: string | null;
	aliyunEmailFrom: string | null;
	aliyunEmailFromAlias: string | null;
	smtpHost: string | null;
	smtpPort: number | null;
	smtpSecure: boolean;
	smtpUser: string | null;
	smtpPass: string | null;
	smtpFrom: string | null;
};

function text(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

export function parseRegisterWelcomeCredits(raw: unknown): number {
	const value = text(raw);
	if (!value) return DEFAULT_REGISTER_WELCOME_CREDITS;
	const credits = Math.floor(Number(value));
	return Number.isFinite(credits) && credits > 0 ? credits : 0;
}

export function getConfig(env: WorkerEnv): AppConfig {
	const smtpPort = Number(text(env.SMTP_PORT));
	return {
		jwtSecret: env.JWT_SECRET || "dev-secret",
		githubClientId: env.GITHUB_CLIENT_ID ?? null,
		githubClientSecret: env.GITHUB_CLIENT_SECRET ?? null,
		loginUrl: env.LOGIN_URL ?? null,
		resendApiKey: text(env.RESEND_API_KEY) || null,
		resendFrom: text(env.RESEND_FROM) || null,
		authEmailDevEcho: text(env.AUTH_EMAIL_DEV_ECHO) === "1",
		registerWelcomeCredits: parseRegisterWelcomeCredits(env.AUTH_REGISTER_WELCOME_CREDITS),
		aliyunEmailAccessKeyId: text(env.ALIYUN_EMAIL_ACCESS_KEY_ID) || null,
		aliyunEmailAccessKeySecret: text(env.ALIYUN_EMAIL_ACCESS_KEY_SECRET) || null,
		aliyunEmailFrom: text(env.ALIYUN_EMAIL_FROM) || null,
		aliyunEmailFromAlias: text(env.ALIYUN_EMAIL_FROM_ALIAS) || "Somnia Studio",
		smtpHost: text(env.SMTP_HOST) || null,
		smtpPort: Number.isInteger(smtpPort) && smtpPort > 0 ? smtpPort : null,
		smtpSecure: ["1", "true"].includes(text(env.SMTP_SECURE).toLowerCase()),
		smtpUser: text(env.SMTP_USER) || null,
		smtpPass: typeof env.SMTP_PASS === "string" && env.SMTP_PASS ? env.SMTP_PASS : null,
		smtpFrom: text(env.SMTP_FROM) || null,
	};
}
