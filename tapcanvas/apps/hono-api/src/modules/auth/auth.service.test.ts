import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";

const {
	ensurePersonalBillingTeamOnLogin,
	signJwtHS256,
	resolveLocalDevRole,
	getConfig,
	fetchWithHttpDebugLog,
	createAuthSession,
	bindReferrerOnRegister,
	prisma,
} = vi.hoisted(() => ({
	ensurePersonalBillingTeamOnLogin: vi.fn(async () => undefined),
	signJwtHS256: vi.fn(async () => "mock-token"),
	resolveLocalDevRole: vi.fn((_c: AppContext, role: string | null) => role),
	getConfig: vi.fn(() => ({
		jwtSecret: "test-secret",
		githubClientId: "gh-client",
		githubClientSecret: "gh-secret",
	})),
	fetchWithHttpDebugLog: vi.fn(),
	createAuthSession: vi.fn(async () => ({
		id: "session-test-1",
		ttlSeconds: 7 * 24 * 60 * 60,
	})),
	bindReferrerOnRegister: vi.fn(async () => ({ bound: false, reason: "missing_ref_code" })),
	prisma: {
		users: {
			findFirst: vi.fn(),
			findMany: vi.fn(),
			findUnique: vi.fn(),
			create: vi.fn(),
			update: vi.fn(),
		},
	},
}));

vi.mock("../../platform/node/prisma", () => ({
	getPrismaClient: () => prisma,
}));

vi.mock("../team/team.service", () => ({
	ensurePersonalBillingTeamOnLogin,
}));

vi.mock("../../jwt", () => ({
	signJwtHS256,
}));

vi.mock("./local-admin", () => ({
	resolveLocalDevRole,
}));

vi.mock("../../config", () => ({
	getConfig,
}));

vi.mock("../../httpDebugLog", () => ({
	fetchWithHttpDebugLog,
	// EXP-84 P0-3.4：muse2apiFetch 委托需同源取 ID——补最小桩
	getOrCreateRequestId: () => "req-test",
}));

vi.mock("./auth-session.service", () => ({
	createAuthSession,
}));

vi.mock("../referral/referral.service", () => ({
	bindReferrerOnRegister,
}));
import {
	exchangeGithubCode,
	loginWithCredentials,
} from "./auth.service";
import { createPasswordRecord } from "./password";

function createContext(): AppContext {
	return {
		env: { JWT_SECRET: "test-secret" } as AppContext["env"],
		req: {
			header: () => undefined,
			url: "https://example.com/auth/test",
		} as unknown as AppContext["req"],
		json: (body: unknown, status?: number) =>
			new Response(JSON.stringify(body), { status: status ?? 200 }),
		get: () => undefined,
		set: () => undefined,
	} as unknown as AppContext;
}

function createJsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

describe("auth login bonus wiring", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		getConfig.mockReturnValue({
			jwtSecret: "test-secret",
			githubClientId: "gh-client",
			githubClientSecret: "gh-secret",
		});
		resolveLocalDevRole.mockImplementation((_c: AppContext, role: string | null) => role);
		signJwtHS256.mockResolvedValue("mock-token");
		createAuthSession.mockResolvedValue({
			id: "session-test-1",
			ttlSeconds: 7 * 24 * 60 * 60,
		});
		bindReferrerOnRegister.mockResolvedValue({ bound: false, reason: "missing_ref_code" });
		ensurePersonalBillingTeamOnLogin.mockResolvedValue(undefined);
		prisma.users.create.mockResolvedValue(undefined);
		prisma.users.update.mockResolvedValue(undefined);
		prisma.users.findFirst.mockResolvedValue(null);
	});

	it("grants signup bonus immediately when github login creates a user", async () => {
		fetchWithHttpDebugLog
			.mockResolvedValueOnce(createJsonResponse({ access_token: "gh-token" }))
			.mockResolvedValueOnce(
				createJsonResponse({
					id: 12345,
					login: "octocat",
					name: "The Octocat",
					avatar_url: "https://example.com/octocat.png",
				}),
			)
			.mockResolvedValueOnce(
				createJsonResponse([{ email: "octocat@github.test", primary: true }]),
			);
		prisma.users.findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ role: null });

		const result = await exchangeGithubCode(createContext(), "github-code");

		expect(fetchWithHttpDebugLog).toHaveBeenCalledTimes(3);
		expect(prisma.users.create).toHaveBeenCalledTimes(1);
		expect(ensurePersonalBillingTeamOnLogin).toHaveBeenCalledWith(
			expect.anything(),
			"12345",
		);
		expect(result).toMatchObject({
			token: "mock-token",
			user: expect.objectContaining({ login: "octocat" }),
		});
	});

	async function seedAccount(overrides: { id: string; login: string; email?: string | null; password: string }) {
		const record = await createPasswordRecord(overrides.password);
		return {
			id: overrides.id,
			login: overrides.login,
			name: overrides.login,
			avatar_url: null,
			email: overrides.email ?? null,
			phone: null,
			guest: 0,
			disabled: 0,
			password_hash: record.hash,
			password_salt: record.salt,
		};
	}

	it("supports username password login when password is configured", async () => {
		prisma.users.findMany.mockResolvedValue([await seedAccount({ id: "tapcanvas_admin", login: "admin", password: "123456" })]);
		prisma.users.findUnique.mockResolvedValue({ role: "admin", password_hash: "hash" });

		const result = await loginWithCredentials(createContext(), "admin", "123456");

		expect(prisma.users.update).toHaveBeenCalled();
		expect(result).toMatchObject({
			token: "mock-token",
			user: expect.objectContaining({ login: "admin", hasPassword: true, role: "admin" }),
		});
	});

	it("matches the account or the email without regard to letter case", async () => {
		const account = await seedAccount({ id: "user-1", login: "Creator", email: "creator@example.com", password: "secret-1" });
		prisma.users.findMany.mockResolvedValue([account]);
		prisma.users.findUnique.mockResolvedValue({ role: null, password_hash: account.password_hash });

		const result = await loginWithCredentials(createContext(), "  CREATOR@EXAMPLE.COM ", "secret-1");

		expect(prisma.users.findMany).toHaveBeenCalledWith(expect.objectContaining({
			where: {
				deleted_at: null,
				OR: [
					{ login: { equals: "CREATOR@EXAMPLE.COM", mode: "insensitive" } },
					{ email: { equals: "CREATOR@EXAMPLE.COM", mode: "insensitive" } },
				],
			},
		}));
		expect(result).toMatchObject({ token: "mock-token", user: expect.objectContaining({ login: "Creator" }) });
	});

	it("prefers the exact-case account when legacy accounts differ only by case", async () => {
		const upper = await seedAccount({ id: "user-upper", login: "Tom", password: "upper-pass" });
		const lower = await seedAccount({ id: "user-lower", login: "tom", password: "lower-pass" });
		prisma.users.findMany.mockResolvedValue([upper, lower]);
		prisma.users.findUnique.mockResolvedValue({ role: null, password_hash: lower.password_hash });

		const result = await loginWithCredentials(createContext(), "tom", "lower-pass");

		expect(result).toMatchObject({ user: expect.objectContaining({ sub: "user-lower" }) });
	});

	it("rejects an ambiguous login instead of guessing between accounts", async () => {
		const upper = await seedAccount({ id: "user-upper", login: "Tom", password: "upper-pass" });
		const lower = await seedAccount({ id: "user-lower", login: "tom", password: "lower-pass" });
		prisma.users.findMany.mockResolvedValue([upper, lower]);

		const response = (await loginWithCredentials(createContext(), "TOM", "lower-pass")) as Response;

		expect(response.status).toBe(409);
		expect(await response.json()).toMatchObject({ code: "login_not_unique" });
	});

	it("still rejects a wrong password for a case-insensitive match", async () => {
		prisma.users.findMany.mockResolvedValue([await seedAccount({ id: "user-1", login: "Admin", password: "right-pass" })]);

		const response = (await loginWithCredentials(createContext(), "admin", "wrong-pass")) as Response;

		expect(response.status).toBe(401);
	});

});
