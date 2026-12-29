import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerEnv } from "../../types";
import { createFakeAuthPrisma } from "../../test-utils/fake-auth-prisma";

const state = vi.hoisted(() => ({
	prisma: null as unknown as Record<string, unknown>,
	tables: null as unknown as Record<string, Array<Record<string, unknown>>>,
	grantTeamCreditsInTransaction: vi.fn(),
	bindReferrerOnRegister: vi.fn(),
	createAuthSession: vi.fn(),
	issueBrowserAuthTokens: vi.fn(),
}));

vi.mock("../../platform/node/prisma", () => ({ getPrismaClient: () => state.prisma }));
vi.mock("../team/team-credit-batch.service", () => ({
	grantTeamCreditsInTransaction: state.grantTeamCreditsInTransaction,
}));
vi.mock("../team/team.service", () => ({
	getPersonalBillingTeamId: (userId: string) => `personal_${userId}`,
	ensurePersonalBillingTeamOnLogin: vi.fn(),
}));
vi.mock("../referral/referral.service", () => ({ bindReferrerOnRegister: state.bindReferrerOnRegister }));
vi.mock("./auth-session.service", () => ({ createAuthSession: state.createAuthSession }));
vi.mock("./auth-token.service", () => ({ issueBrowserAuthTokens: state.issueBrowserAuthTokens }));
vi.mock("./jwt", () => ({ signJwtHS256: vi.fn(async () => "mock-token") }));
vi.mock("../../httpDebugLog", () => ({ fetchWithHttpDebugLog: vi.fn(), getOrCreateRequestId: () => "req-test" }));

import { authRouter } from "./auth.routes";
import { createPasswordRecord, verifyPasswordRecord } from "./password";
import { requestEmailCode } from "./auth.email-code";
import { isPasswordRegistrationEnabled, registerEmailAccount } from "./auth.registration";

const EMAIL = "new@example.com";
const OPEN_ENV: WorkerEnv = {
	DB: {} as WorkerEnv["DB"],
	JWT_SECRET: "test-secret",
	NODE_ENV: "test",
	AUTH_PASSWORD_REGISTRATION_ENABLED: "1",
	AUTH_EMAIL_DEV_ECHO: "1",
} as WorkerEnv;

function createContext(env: Record<string, string> = {}, headers: Record<string, string> = {}): Parameters<typeof registerEmailAccount>[0] {
	return {
		env: { ...OPEN_ENV, ...env } as unknown as Parameters<typeof registerEmailAccount>[0]["env"],
		req: { header: (name: string) => headers[name] ?? undefined },
		json: (body: unknown, status?: number) => new Response(JSON.stringify(body), { status: status ?? 200 }),
	} as unknown as Parameters<typeof registerEmailAccount>[0];
}

async function issueRegisterCode(email = EMAIL): Promise<string> {
	const result = await requestEmailCode(createContext() as never, { email, purpose: "register" });
	if (result instanceof Response) throw new Error("register code request failed");
	return String(result.devCode);
}

// authRouter 在 app 中挂载于 /auth 之下，这里按挂载后的路径描述、按路由内路径请求。
function request(path: string, init: RequestInit = {}, env: WorkerEnv = OPEN_ENV): Promise<Response> {
	return Promise.resolve(authRouter.request(path.slice("/auth".length), {
		...init,
		headers: { host: "localhost:8788", "content-type": "application/json", origin: "http://localhost:5175", ...(init.headers ?? {}) },
	}, env));
}

describe("email registration", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
		const fake = createFakeAuthPrisma();
		state.prisma = fake.prisma;
		state.tables = fake.tables;
		state.bindReferrerOnRegister.mockResolvedValue(undefined);
		state.grantTeamCreditsInTransaction.mockImplementation(async (_tx: unknown, input: { teamId: string; amount: number; taskId: string }) => {
			const team = state.tables.teams.find((row) => row.id === input.teamId);
			if (team) team.credits = Number(team.credits) + input.amount;
			return { granted: true, ledgerEntryId: `ledger:${input.taskId}` };
		});
		state.createAuthSession.mockResolvedValue({ id: "session-1", ttlSeconds: 7 * 24 * 60 * 60 });
		state.issueBrowserAuthTokens.mockResolvedValue({
			accessToken: "access-token",
			refreshToken: "refresh-token",
			accessTokenExpiresInSeconds: 30 * 60,
			refreshTokenExpiresInSeconds: 7 * 24 * 60 * 60,
		});
	});

	it("creates the account with the email as login, its billing team and a 50 credit welcome grant", async () => {
		const code = await issueRegisterCode();

		const result = await registerEmailAccount(createContext() as never, { email: EMAIL, code, password: "pass123" });

		expect(result).toMatchObject({ login: EMAIL, name: "new", email: EMAIL, welcomeCreditsGranted: 50 });
		const user = state.tables.users[0];
		expect(user).toMatchObject({ id: expect.any(String), login: EMAIL, email: EMAIL, guest: 0 });
		await expect(verifyPasswordRecord({ password: "pass123", hash: String(user.password_hash), salt: String(user.password_salt) })).resolves.toBe(true);
		expect(state.tables.teams).toHaveLength(1);
		expect(state.tables.teams[0]).toMatchObject({ id: `personal_${user.id}`, name: `${EMAIL} 的个人账户` });
		expect(state.grantTeamCreditsInTransaction).toHaveBeenCalledTimes(1);
		expect(state.grantTeamCreditsInTransaction.mock.calls[0][1]).toMatchObject({
			teamId: `personal_${user.id}`,
			amount: 50,
			entryType: "register_welcome",
			taskId: `register_welcome:${user.id}`,
			taskKind: "register_welcome",
			actorUserId: user.id,
			sourceType: "register_welcome",
			sourceKey: `register_welcome:${user.id}`,
		});
		expect(state.tables.teams[0].credits).toBe(50);
		expect(state.bindReferrerOnRegister).toHaveBeenCalledWith(expect.anything(), user.id, null, null, null);
	});

	it("uses a validated custom username as the account login and display name", async () => {
		const code = await issueRegisterCode();

		const result = await registerEmailAccount(createContext() as never, { email: EMAIL, code, password: "pass123", username: "Dreamer_01" });

		expect(result).toMatchObject({ login: "Dreamer_01", name: "Dreamer_01", email: EMAIL });
		expect(state.tables.teams[0].name).toBe("Dreamer_01 的个人账户");
	});

	it("serialises concurrent registrations of the same email or username with sorted advisory locks", async () => {
		const code = await issueRegisterCode();

		await registerEmailAccount(createContext() as never, { email: EMAIL, code, password: "pass123", username: "Alpha" });

		expect((state.prisma.$executeRaw as ReturnType<typeof vi.fn>).mock.calls.flatMap((call) => call.slice(1))).toEqual([
			"somnia:register:alpha",
			"somnia:register:new@example.com",
		]);
	});

	it("binds the invite code from the request header", async () => {
		const code = await issueRegisterCode();

		await registerEmailAccount(
			createContext({}, { "x-tapcanvas-ref-code": "ABC234", "x-forwarded-for": "203.0.113.9" }) as never,
			{ email: EMAIL, code, password: "pass123" },
		);

		expect(state.bindReferrerOnRegister).toHaveBeenCalledWith(
			expect.anything(),
			expect.any(String),
			"ABC234",
			"203.0.113.9",
			null,
		);
	});

	it("refuses an email or username that is already taken regardless of letter case", async () => {
		// 验证码发出后、注册提交前，邮箱或账号名被别人占用。
		const firstCode = await issueRegisterCode(EMAIL);
		state.tables.users.push({ id: "user-1", login: "someone", email: "NEW@EXAMPLE.COM", deleted_at: null });
		const takenEmail = (await registerEmailAccount(createContext() as never, { email: EMAIL, code: firstCode, password: "pass123" })) as Response;

		const secondCode = await issueRegisterCode("second@example.com");
		state.tables.users.push({ id: "user-2", login: "Creator", email: null, deleted_at: null });
		const takenUsername = (await registerEmailAccount(createContext() as never, { email: "second@example.com", code: secondCode, password: "pass123", username: "CREATOR" })) as Response;

		expect([takenEmail.status, takenUsername.status]).toEqual([409, 409]);
		expect(await takenEmail.json()).toMatchObject({ code: "email_already_registered" });
		expect(state.tables.users).toHaveLength(2);
		expect(state.tables.teams).toHaveLength(0);
		expect(state.grantTeamCreditsInTransaction).not.toHaveBeenCalled();
	});

	it("does not grant credits when the welcome amount is configured as 0", async () => {
		const code = await issueRegisterCode();

		const result = await registerEmailAccount(
			createContext({ AUTH_REGISTER_WELCOME_CREDITS: "0" }) as never,
			{ email: EMAIL, code, password: "pass123" },
		);

		expect(result).toMatchObject({ welcomeCreditsGranted: 0 });
		expect(state.tables.teams[0].credits).toBe(0);
		expect(state.grantTeamCreditsInTransaction).not.toHaveBeenCalled();
	});

	it("rejects a wrong or reused code without creating anything", async () => {
		const code = await issueRegisterCode();
		const wrong = (await registerEmailAccount(createContext() as never, { email: EMAIL, code: "000000", password: "pass123" })) as Response;
		const reused = await registerEmailAccount(createContext() as never, { email: EMAIL, code, password: "pass123" });
		const again = (await registerEmailAccount(createContext() as never, { email: EMAIL, code, password: "pass123" })) as Response;

		expect(wrong.status).toBe(401);
		expect(reused).toMatchObject({ login: EMAIL, welcomeCreditsGranted: 50 });
		expect(again.status).toBe(401);
		expect(await again.json()).toMatchObject({ code: "email_code_invalid" });
		expect(state.tables.users).toHaveLength(1);
		expect(state.grantTeamCreditsInTransaction).toHaveBeenCalledTimes(1);
	});
});

describe("auth routes", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "log").mockImplementation(() => {});
		const fake = createFakeAuthPrisma();
		state.prisma = fake.prisma;
		state.tables = fake.tables;
		state.bindReferrerOnRegister.mockResolvedValue(undefined);
		state.grantTeamCreditsInTransaction.mockResolvedValue({ granted: true, ledgerEntryId: "ledger-1" });
		state.createAuthSession.mockResolvedValue({ id: "session-1", ttlSeconds: 7 * 24 * 60 * 60 });
		state.issueBrowserAuthTokens.mockResolvedValue({
			accessToken: "access-token",
			refreshToken: "refresh-token",
			accessTokenExpiresInSeconds: 30 * 60,
			refreshTokenExpiresInSeconds: 7 * 24 * 60 * 60,
		});
	});

	it("advertises only the capabilities that are configured", async () => {
		const closed = await (await request("/auth/providers", {}, { ...OPEN_ENV, AUTH_PASSWORD_REGISTRATION_ENABLED: undefined } as WorkerEnv)).json();
		expect(closed).toEqual({
			passwordLogin: true,
			emailRegistration: false,
			emailCodeLogin: true,
			passwordReset: true,
			wechatOfficial: false,
			github: false,
			welcomeCredits: 50,
		});

		const open = await (
			await request("/auth/providers", {}, {
				...OPEN_ENV,
				AUTH_PASSWORD_REGISTRATION_ENABLED: "1",
				AUTH_EMAIL_DEV_ECHO: undefined,
				SMTP_HOST: "smtp.qq.com",
				SMTP_FROM: "user@qq.com",
				GITHUB_CLIENT_ID: "gh-id",
				GITHUB_CLIENT_SECRET: "gh-secret",
				WECHAT_OFFICIAL_APP_ID: "wx-app",
				WECHAT_OFFICIAL_APP_SECRET: "wx-secret",
				WECHAT_OFFICIAL_TOKEN: "wx-token",
				AUTH_REGISTER_WELCOME_CREDITS: "80",
			} as WorkerEnv)
		).json();
		expect(open).toEqual({
			passwordLogin: true,
			emailRegistration: true,
			emailCodeLogin: true,
			passwordReset: true,
			wechatOfficial: true,
			github: true,
			welcomeCredits: 80,
		});

		const offline = await (await request("/auth/providers", {}, { ...OPEN_ENV, AUTH_EMAIL_DEV_ECHO: undefined } as WorkerEnv)).json();
		expect(offline).toMatchObject({ emailRegistration: false, emailCodeLogin: false, passwordReset: false });

		expect(await (await request("/auth/registration")).json()).toEqual({ enabled: true });
	});

	it("registers with an email code, signs the account in and reports the welcome credits", async () => {
		const code = await issueRegisterCode();

		const response = await request("/auth/register", { method: "POST", body: JSON.stringify({ email: " New@Example.com ", code, password: "pass123" }) });
		const payload = (await response.json()) as Record<string, unknown>;

		expect(response.status).toBe(201);
		expect(payload).toMatchObject({
			authenticated: true,
			welcomeCreditsGranted: 50,
			user: { login: "new@example.com", email: "new@example.com", hasPassword: true },
		});
		const cookies = response.headers.getSetCookie();
		expect(cookies.some((value) => value.includes("tap_token=access-token") && value.includes("HttpOnly"))).toBe(true);
		expect(cookies.some((value) => value.includes("tap_session_present=1") && !value.includes("HttpOnly"))).toBe(true);
		expect(isPasswordRegistrationEnabled({ ...OPEN_ENV, AUTH_PASSWORD_REGISTRATION_ENABLED: "0" })).toBe(false);
	});

	it("keeps registration closed until the switch is on", async () => {
		const response = await request("/auth/register", {
			method: "POST",
			body: JSON.stringify({ email: EMAIL, code: "123456", password: "pass123" }),
		}, { ...OPEN_ENV, AUTH_PASSWORD_REGISTRATION_ENABLED: undefined } as WorkerEnv);

		expect(response.status).toBe(403);
		expect(await response.json()).toMatchObject({ code: "registration_disabled" });
	});

	it("validates the registration payload at the boundary", async () => {
		const shortPassword = await request("/auth/register", { method: "POST", body: JSON.stringify({ email: EMAIL, code: "123456", password: "12345" }) });
		const badCode = await request("/auth/register", { method: "POST", body: JSON.stringify({ email: EMAIL, code: "12ab56", password: "pass123" }) });
		const badEmail = await request("/auth/register", { method: "POST", body: JSON.stringify({ email: "not-an-email", code: "123456", password: "pass123" }) });
		const badUsername = await request("/auth/register", { method: "POST", body: JSON.stringify({ email: EMAIL, code: "123456", password: "pass123", username: "a" }) });

		expect([shortPassword.status, badCode.status, badEmail.status, badUsername.status]).toEqual([400, 400, 400, 400]);
		expect(((await shortPassword.json()) as { error: string }).error).toBe("密码至少 6 位");
		expect(((await badCode.json()) as { error: string }).error).toBe("验证码需为 6 位数字");
		expect(state.tables.users).toHaveLength(0);
	});

	it("sends codes on the new and the legacy path and reports cooldowns", async () => {
		state.tables.users.push({ id: "user-1", login: "creator", email: "creator@example.com", deleted_at: null });

		const first = await request("/auth/email/request", { method: "POST", body: JSON.stringify({ email: "creator@example.com" }) });
		const second = await request("/auth/email/code", { method: "POST", body: JSON.stringify({ email: "creator@example.com", purpose: "login" }) });
		const unknown = await request("/auth/email/code", { method: "POST", body: JSON.stringify({ email: "nobody@example.com", purpose: "reset_password" }) });
		const closed = await request("/auth/email/code", { method: "POST", body: JSON.stringify({ email: EMAIL, purpose: "register" }) }, { ...OPEN_ENV, AUTH_PASSWORD_REGISTRATION_ENABLED: "0" } as WorkerEnv);
		const invalid = await request("/auth/email/code", { method: "POST", body: "nope" });

		expect(first.status).toBe(200);
		expect(await first.json()).toMatchObject({ sent: true, expiresInSeconds: 600, devCode: expect.stringMatching(/^\d{6}$/) });
		expect(second.status).toBe(429);
		expect(await second.json()).toMatchObject({ code: "email_code_cooldown", retryAfterSeconds: expect.any(Number) });
		expect(unknown.status).toBe(404);
		expect(closed.status).toBe(403);
		expect(invalid.status).toBe(400);
		expect(state.tables.email_login_codes).toHaveLength(1);
		expect(state.tables.email_login_codes[0].purpose).toBe("login");
	});

	it("signs in with the email code and resets a forgotten password over HTTP", async () => {
		const old = await createPasswordRecord("old-password");
		state.tables.users.push({ id: "user-1", login: "creator", name: "Creator", email: "creator@example.com", password_hash: old.hash, password_salt: old.salt, guest: 0, disabled: 0, deleted_at: null });
		state.tables.auth_sessions.push({ id: "session-1", user_id: "user-1", revoked_at: null });

		const loginCode = String((await (await request("/auth/email/code", { method: "POST", body: JSON.stringify({ email: "creator@example.com", purpose: "login" }) })).json()).devCode);
		const login = await request("/auth/email/verify", { method: "POST", body: JSON.stringify({ email: "creator@example.com", code: loginCode }) });
		const resetCode = String((await (await request("/auth/email/code", { method: "POST", body: JSON.stringify({ email: "creator@example.com", purpose: "reset_password" }) })).json()).devCode);
		const reset = await request("/auth/password/reset", { method: "POST", body: JSON.stringify({ email: "creator@example.com", code: resetCode, newPassword: "fresh-pass" }) });
		const tooShort = await request("/auth/password/reset", { method: "POST", body: JSON.stringify({ email: "creator@example.com", code: "000000", newPassword: "123" }) });

		expect(login.status).toBe(200);
		expect(login.headers.getSetCookie().some((value) => value.includes("tap_token=access-token"))).toBe(true);
		expect(reset.status).toBe(200);
		expect(await reset.json()).toEqual({ success: true });
		expect(tooShort.status).toBe(400);
		const user = state.tables.users[0];
		await expect(verifyPasswordRecord({ password: "fresh-pass", hash: String(user.password_hash), salt: String(user.password_salt) })).resolves.toBe(true);
		expect(state.tables.auth_sessions[0].revoked_reason).toBe("password_reset");
	});

	it("accepts the administrator name or an account email on the login route", async () => {
		const record = await createPasswordRecord("123456");
		state.tables.users.push({ id: "tapcanvas_admin", login: "admin", name: "超级管理员", avatar_url: null, email: null, phone: null, role: "admin", guest: 0, disabled: 0, deleted_at: null, password_hash: record.hash, password_salt: record.salt });

		const byName = await request("/auth/login", { method: "POST", body: JSON.stringify({ username: "admin", password: "123456" }) });
		const byUpperName = await request("/auth/login", { method: "POST", body: JSON.stringify({ username: "ADMIN", password: "123456" }) });
		const wrongPassword = await request("/auth/login", { method: "POST", body: JSON.stringify({ username: "admin", password: "654321" }) });

		expect(byName.status).toBe(200);
		expect(byName.headers.getSetCookie().some((value) => value.includes("tap_token=access-token") && value.includes("HttpOnly"))).toBe(true);
		expect(await byUpperName.json()).toMatchObject({ authenticated: true, user: { login: "admin" } });
		expect(wrongPassword.status).toBe(401);
		expect(await wrongPassword.json()).toEqual({ success: false, error: "账号或密码错误" });
	});

	it("reports malformed login credentials as a wrong account or password instead of exposing validation rules", async () => {
		const accountLookup = vi.spyOn(state.prisma.users as { findMany: (...args: unknown[]) => unknown }, "findMany");

		const shortPassword = await request("/auth/login", { method: "POST", body: JSON.stringify({ username: "admin", password: "12345" }) });
		const overlongPassword = await request("/auth/login", { method: "POST", body: JSON.stringify({ username: "admin", password: "x".repeat(129) }) });

		expect(shortPassword.status).toBe(401);
		expect(await shortPassword.json()).toEqual({ success: false, error: "账号或密码错误" });
		expect(overlongPassword.status).toBe(401);
		expect(await overlongPassword.json()).toEqual({ success: false, error: "账号或密码错误" });
		expect(accountLookup).not.toHaveBeenCalled();
	});

	it("asks for the missing account or password when a login request leaves them blank", async () => {
		const responses = await Promise.all([
			request("/auth/login", { method: "POST", body: JSON.stringify({ username: "admin", password: "" }) }),
			request("/auth/login", { method: "POST", body: JSON.stringify({ username: "  ", password: "123456" }) }),
			request("/auth/login", { method: "POST", body: JSON.stringify({}) }),
		]);

		for (const response of responses) {
			expect(response.status).toBe(400);
			expect(await response.json()).toEqual({ success: false, error: "请输入账号和密码", code: "login_credentials_required" });
		}
	});
});
