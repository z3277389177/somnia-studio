import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";
import { createFakeAuthPrisma, sha256Hex } from "../../test-utils/fake-auth-prisma";

const state = vi.hoisted(() => ({
	prisma: null as unknown as Record<string, unknown>,
	tables: null as unknown as Record<string, Array<Record<string, unknown>>>,
	sendAuthEmail: vi.fn(),
	resolveEmailChannel: vi.fn(),
	ensurePersonalBillingTeamOnLogin: vi.fn(),
	createAuthSession: vi.fn(),
	issueBrowserAuthTokens: vi.fn(),
}));

vi.mock("../../platform/node/prisma", () => ({ getPrismaClient: () => state.prisma }));
vi.mock("./email-channel", () => ({
	sendAuthEmail: state.sendAuthEmail,
	resolveEmailChannel: state.resolveEmailChannel,
}));
vi.mock("../team/team.service", async (importOriginal) => {
	const original = await importOriginal<typeof import("../team/team.service")>();
	return { ...original, ensurePersonalBillingTeamOnLogin: state.ensurePersonalBillingTeamOnLogin };
});
vi.mock("./auth-session.service", () => ({ createAuthSession: state.createAuthSession }));
vi.mock("./auth-token.service", () => ({ issueBrowserAuthTokens: state.issueBrowserAuthTokens }));
vi.mock("./jwt", () => ({ signJwtHS256: vi.fn(async () => "mock-token") }));

import {
	consumeEmailCode,
	EMAIL_CODE_MAX_ATTEMPTS,
	EMAIL_CODE_RESEND_COOLDOWN_SECONDS,
	loginWithEmailCode,
	requestEmailCode,
	resetPasswordWithEmailCode,
} from "./auth.email-code";
import { createPasswordRecord, verifyPasswordRecord } from "./password";

function createContext(env: Record<string, string> = {}, headers: Record<string, string> = {}): AppContext {
	return {
		env: { JWT_SECRET: "test-secret", DB: {}, NODE_ENV: "test", ...env },
		req: { header: (name: string) => headers[name] ?? undefined },
		json: (body: unknown, status?: number) => new Response(JSON.stringify(body), { status: status ?? 200 }),
	} as unknown as AppContext;
}

async function expectStatus(result: Response | object, status: number, code: string): Promise<Record<string, unknown>> {
	expect(result).toBeInstanceOf(Response);
	const response = result as Response;
	expect(response.status).toBe(status);
	const body = (await response.json()) as Record<string, unknown>;
	expect(body.code).toBe(code);
	return body;
}

function seedUser(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	const user = {
		id: "user-1",
		login: "creator",
		name: "Creator",
		avatar_url: null,
		email: "creator@example.com",
		phone: null,
		guest: 0,
		disabled: 0,
		deleted_at: null,
		...overrides,
	};
	state.tables.users.push(user);
	return user;
}

async function issueCode(email: string, purpose: "register" | "login" | "reset_password") {
	const result = await requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1" }), { email, purpose });
	if (result instanceof Response) throw new Error("code request failed");
	return String(result.devCode);
}

describe("email code request", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
		const fake = createFakeAuthPrisma();
		state.prisma = fake.prisma;
		state.tables = fake.tables;
		state.resolveEmailChannel.mockReturnValue(null);
		state.sendAuthEmail.mockResolvedValue(undefined);
	});

	it("issues a hashed 10-minute code for registration and echoes it in development", async () => {
		const result = await requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1" }), {
			email: "new@example.com",
			purpose: "register",
		});

		expect(result).toMatchObject({ sent: true, expiresInSeconds: 600, devCode: expect.stringMatching(/^\d{6}$/) });
		const row = state.tables.email_login_codes[0];
		expect(row).toMatchObject({ email: "new@example.com", purpose: "register", used_at: null, attempts: 0 });
		expect(Date.parse(String(row.expires_at)) - Date.parse(String(row.created_at))).toBe(10 * 60 * 1000);
		expect(row.code_hash).toBe(await sha256Hex(`${row.code_salt}:${(result as { devCode: string }).devCode}`));
	});

	it("rejects an already registered email for registration and an unknown email for login and reset", async () => {
		seedUser();

		await expectStatus(
			await requestEmailCode(createContext(), { email: "CREATOR@example.com", purpose: "register" }),
			409,
			"email_already_registered",
		);
		await expectStatus(
			await requestEmailCode(createContext(), { email: "nobody@example.com", purpose: "login" }),
			404,
			"email_not_registered",
		);
		await expectStatus(
			await requestEmailCode(createContext(), { email: "nobody@example.com", purpose: "reset_password" }),
			404,
			"email_not_registered",
		);
		expect(state.tables.email_login_codes).toHaveLength(0);
	});

	it("enforces a 60 second cooldown per email and purpose", async () => {
		seedUser();
		await requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1" }), { email: "creator@example.com", purpose: "login" });

		const body = await expectStatus(
			await requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1" }), { email: "creator@example.com", purpose: "login" }),
			429,
			"email_code_cooldown",
		);
		expect(body.retryAfterSeconds).toBeLessThanOrEqual(EMAIL_CODE_RESEND_COOLDOWN_SECONDS);
		expect(body.retryAfterSeconds).toBeGreaterThan(0);
		expect(state.tables.email_login_codes).toHaveLength(1);

		// 另一用途不受冷却影响
		await expect(
			requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1" }), { email: "creator@example.com", purpose: "reset_password" }),
		).resolves.toMatchObject({ sent: true });
	});

	it("allows a new code once the cooldown window has passed", async () => {
		seedUser();
		await requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1" }), { email: "creator@example.com", purpose: "login" });
		state.tables.email_login_codes[0].created_at = new Date(Date.now() - 61_000).toISOString();

		await expect(
			requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1" }), { email: "creator@example.com", purpose: "login" }),
		).resolves.toMatchObject({ sent: true });
	});

	it("returns 503 when neither a mail channel nor the development echo is configured", async () => {
		seedUser();
		await expectStatus(
			await requestEmailCode(createContext(), { email: "creator@example.com", purpose: "login" }),
			503,
			"email_service_not_configured",
		);
	});

	it("sends both login bodies through the configured channel and never echoes the code", async () => {
		seedUser();
		state.resolveEmailChannel.mockReturnValue("smtp");

		const result = await requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1" }), {
			email: "creator@example.com",
			purpose: "login",
		});

		expect(result).toEqual({ sent: true, expiresInSeconds: 600 });
		expect(state.sendAuthEmail).toHaveBeenCalledTimes(1);
		const mail = state.sendAuthEmail.mock.calls[0][1];
		expect(mail).toMatchObject({
			to: "creator@example.com",
			subject: "Somnia Studio · 登录验证码",
		});
		const code = /登录验证码：(\d{6})/.exec(mail.text)?.[1];
		expect(code).toBeDefined();
		const row = state.tables.email_login_codes[0];
		expect(row.code_hash).toBe(await sha256Hex(`${row.code_salt}:${code}`));
		expect(mail.html).toContain(`>${code}</td>`);
		for (const body of [mail.text, mail.html]) {
			expect(body).toContain("10 分钟内有效");
			expect(body).not.toContain("积分");
		}
	});

	it.each(["0", "82"])("uses %s configured welcome credits in both registration bodies", async (credits) => {
		state.resolveEmailChannel.mockReturnValue("resend");
		const context = createContext({ AUTH_REGISTER_WELCOME_CREDITS: credits });
		await requestEmailCode(context, { email: "new@example.com", purpose: "register" });

		const mail = state.sendAuthEmail.mock.calls[0][1];
		expect(mail.subject).toBe("Somnia Studio · 注册验证码");
		for (const body of [mail.text, mail.html]) {
			if (credits === "0") expect(body).not.toContain("积分");
			else expect(body).toContain(`完成注册即赠 ${credits} 积分`);
		}
	});

	it("only logs the code when the development echo is enabled in production", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});

		const result = await requestEmailCode(createContext({ AUTH_EMAIL_DEV_ECHO: "1", NODE_ENV: "production" }), {
			email: "new@example.com",
			purpose: "register",
		});

		expect(result).toEqual({ sent: true, expiresInSeconds: 600 });
		expect(log).toHaveBeenCalledWith(expect.stringMatching(/^\[auth\/email\] dev echo register code for new@example\.com: \d{6}$/));
		log.mockRestore();
	});

	it("voids the code and returns 502 when the mail cannot be sent", async () => {
		seedUser();
		state.resolveEmailChannel.mockReturnValue("resend");
		state.sendAuthEmail.mockRejectedValue(new Error("smtp down"));
		const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

		await expectStatus(
			await requestEmailCode(createContext(), { email: "creator@example.com", purpose: "login" }),
			502,
			"email_send_failed",
		);
		expect(state.tables.email_login_codes[0].used_at).toBeTruthy();
		errorLog.mockRestore();
	});
});

describe("email code consumption", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
		const fake = createFakeAuthPrisma();
		state.prisma = fake.prisma;
		state.tables = fake.tables;
		state.resolveEmailChannel.mockReturnValue(null);
		state.sendAuthEmail.mockResolvedValue(undefined);
	});

	it("consumes a valid code exactly once", async () => {
		const code = await issueCode("new@example.com", "register");

		await expect(consumeEmailCode(createContext(), { email: "new@example.com", purpose: "register", code })).resolves.toEqual({ ok: true });
		expect(state.tables.email_login_codes[0].used_at).toBeTruthy();
		await expectStatus(
			await consumeEmailCode(createContext(), { email: "new@example.com", purpose: "register", code }),
			401,
			"email_code_invalid",
		);
	});

	it("keeps purposes apart", async () => {
		const registerCode = await issueCode("new@example.com", "register");

		await expectStatus(
			await consumeEmailCode(createContext(), { email: "new@example.com", purpose: "reset_password", code: registerCode }),
			401,
			"email_code_invalid",
		);
		await expect(consumeEmailCode(createContext(), { email: "new@example.com", purpose: "register", code: registerCode })).resolves.toEqual({
			ok: true,
		});
	});

	it("invalidates the code after five wrong attempts and rejects the right one afterwards", async () => {
		const code = await issueCode("new@example.com", "register");

		for (let attempt = 1; attempt <= EMAIL_CODE_MAX_ATTEMPTS; attempt += 1) {
			await expectStatus(
				await consumeEmailCode(createContext(), { email: "new@example.com", purpose: "register", code: "000000" }),
				401,
				"email_code_invalid",
			);
		}
		expect(state.tables.email_login_codes[0].attempts).toBe(EMAIL_CODE_MAX_ATTEMPTS);
		await expectStatus(
			await consumeEmailCode(createContext(), { email: "new@example.com", purpose: "register", code }),
			401,
			"email_code_invalid",
		);
	});

	it("rejects an expired code", async () => {
		const code = await issueCode("new@example.com", "register");
		state.tables.email_login_codes[0].expires_at = new Date(Date.now() - 1000).toISOString();

		await expectStatus(
			await consumeEmailCode(createContext(), { email: "new@example.com", purpose: "register", code }),
			401,
			"email_code_invalid",
		);
	});

	it("only honours the newest code for an email and purpose", async () => {
		const older = await issueCode("new@example.com", "register");
		state.tables.email_login_codes[0].created_at = new Date(Date.now() - 61_000).toISOString();
		const newest = await issueCode("new@example.com", "register");
		expect(newest).not.toBe(older);

		await expectStatus(
			await consumeEmailCode(createContext(), { email: "new@example.com", purpose: "register", code: older }),
			401,
			"email_code_invalid",
		);
		await expect(consumeEmailCode(createContext(), { email: "new@example.com", purpose: "register", code: newest })).resolves.toEqual({
			ok: true,
		});
	});
});

describe("email code login", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
		const fake = createFakeAuthPrisma();
		state.prisma = fake.prisma;
		state.tables = fake.tables;
		state.resolveEmailChannel.mockReturnValue(null);
		state.sendAuthEmail.mockResolvedValue(undefined);
		state.createAuthSession.mockResolvedValue({ id: "session-1", ttlSeconds: 7 * 24 * 60 * 60 });
		state.issueBrowserAuthTokens.mockResolvedValue({
			accessToken: "access-token",
			refreshToken: "refresh-token",
			accessTokenExpiresInSeconds: 30 * 60,
			refreshTokenExpiresInSeconds: 7 * 24 * 60 * 60,
		});
	});

	it("signs the account in with a valid login code", async () => {
		seedUser();
		const code = await issueCode("creator@example.com", "login");

		const result = await loginWithEmailCode(createContext(), "creator@example.com", code);

		expect(result).toMatchObject({
			token: "access-token",
			refreshToken: "refresh-token",
			user: { sub: "user-1", login: "creator", email: "creator@example.com", hasPassword: false },
		});
		expect(state.tables.users[0].last_seen_at).toBeTruthy();
		expect(state.ensurePersonalBillingTeamOnLogin).toHaveBeenCalledWith(expect.anything(), "user-1");
	});

	it("rejects the login when the code is wrong", async () => {
		seedUser();
		await issueCode("creator@example.com", "login");

		await expectStatus(await loginWithEmailCode(createContext(), "creator@example.com", "000000"), 401, "email_code_invalid");
		expect(state.createAuthSession).not.toHaveBeenCalled();
	});

	it("refuses a disabled account", async () => {
		seedUser({ disabled: 1 });
		const code = await issueCode("creator@example.com", "login");

		await expectStatus(await loginWithEmailCode(createContext(), "creator@example.com", code), 403, "user_disabled");
		expect(state.createAuthSession).not.toHaveBeenCalled();
	});
});

describe("password reset", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
		const fake = createFakeAuthPrisma();
		state.prisma = fake.prisma;
		state.tables = fake.tables;
		state.resolveEmailChannel.mockReturnValue(null);
		state.sendAuthEmail.mockResolvedValue(undefined);
	});

	it("replaces the password hash and revokes existing sessions", async () => {
		const old = await createPasswordRecord("old-password");
		seedUser({ password_hash: old.hash, password_salt: old.salt });
		state.tables.auth_sessions.push(
			{ id: "session-1", user_id: "user-1", revoked_at: null },
			{ id: "session-2", user_id: "user-1", revoked_at: null },
			{ id: "session-3", user_id: "user-2", revoked_at: null },
		);
		const code = await issueCode("creator@example.com", "reset_password");

		await expect(
			resetPasswordWithEmailCode(createContext(), { email: "creator@example.com", code, newPassword: "fresh-pass" }),
		).resolves.toEqual({ success: true });

		const user = state.tables.users[0];
		await expect(verifyPasswordRecord({ password: "fresh-pass", hash: String(user.password_hash), salt: String(user.password_salt) })).resolves.toBe(true);
		await expect(verifyPasswordRecord({ password: "old-password", hash: String(user.password_hash), salt: String(user.password_salt) })).resolves.toBe(false);
		expect(user.password_updated_at).toBeTruthy();
		expect(state.tables.auth_sessions.map((row) => [row.id, row.revoked_reason ?? null])).toEqual([
			["session-1", "password_reset"],
			["session-2", "password_reset"],
			["session-3", null],
		]);
	});

	it("leaves the password untouched when the code is wrong", async () => {
		const old = await createPasswordRecord("old-password");
		seedUser({ password_hash: old.hash, password_salt: old.salt });
		await issueCode("creator@example.com", "reset_password");

		await expectStatus(
			await resetPasswordWithEmailCode(createContext(), { email: "creator@example.com", code: "000000", newPassword: "fresh-pass" }),
			401,
			"email_code_invalid",
		);
		expect(state.tables.users[0].password_hash).toBe(old.hash);
	});
});
