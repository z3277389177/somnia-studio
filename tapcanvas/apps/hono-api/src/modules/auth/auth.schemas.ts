import { z } from "zod";

export const UserPayloadSchema = z.object({
	sub: z.string(),
	login: z.string(),
	name: z.string().optional(),
	avatarUrl: z.string().nullable().optional(),
	email: z.string().nullable().optional(),
	phone: z.string().nullable().optional(),
	hasPassword: z.boolean().default(false),
	role: z.string().nullable().optional(),
	guest: z.boolean().default(false),
});

export type UserPayload = z.infer<typeof UserPayloadSchema>;

export const GithubExchangeRequestSchema = z.object({
	code: z.string(),
});

export const AuthResponseSchema = z.object({
	token: z.string(),
	refreshToken: z.string(),
	accessTokenExpiresInSeconds: z.number().int().positive(),
	refreshTokenExpiresInSeconds: z.number().int().positive(),
	user: UserPayloadSchema,
});

export const BrowserAuthResponseSchema = z.object({
	authenticated: z.literal(true),
	user: UserPayloadSchema,
});

export const GuestLoginRequestSchema = z.object({
	nickname: z.string().optional(),
});

const normalizedEmail = z
	.string()
	.trim()
	.toLowerCase()
	.email("邮箱格式不正确")
	.max(254, "邮箱过长");

const emailCode = z
	.string()
	.trim()
	.regex(/^\d{6}$/, "验证码需为 6 位数字");

const password = z
	.string()
	.min(6, "密码至少 6 位")
	.max(128, "密码最多 128 位");

export const EmailCodePurposeSchema = z.enum(["register", "login", "reset_password"]);

export const EmailCodeRequestSchema = z.object({
	email: normalizedEmail,
	purpose: EmailCodePurposeSchema.default("login"),
});

export const EmailCodeVerifySchema = z.object({
	email: normalizedEmail,
	code: emailCode,
});

export const CredentialLoginRequestSchema = z.object({
	username: z
		.string()
		.trim()
		.min(1, "请输入账号")
		.max(254, "账号过长"),
	password,
});

export const EmailRegistrationRequestSchema = z.object({
	email: normalizedEmail,
	code: emailCode,
	password,
	username: z
		.string()
		.trim()
		.regex(/^[a-zA-Z0-9_.-]{3,64}$/, "账号需为 3–64 位字母、数字、点、下划线或短横线")
		.optional(),
});

export const PasswordResetRequestSchema = z.object({
	email: normalizedEmail,
	code: emailCode,
	newPassword: password,
});
