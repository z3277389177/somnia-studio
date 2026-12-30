import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";

const state = vi.hoisted(() => ({
	referrer: { id: "referrer-1", phone: null as string | null } as { id: string; phone: string | null } | null,
	me: { id: "invitee-1", phone: null as string | null, referrer_user_id: null as string | null } as {
		id: string;
		phone: string | null;
		referrer_user_id: string | null;
	} | null,
	executes: [] as Array<{ sql: string; bindings: unknown[] }>,
	grants: [] as Array<Record<string, unknown>>,
	rewards: {
		referralEnabled: true,
		referralStartAt: "",
		referralEndAt: "",
		referralTitle: "邀请有礼",
		referralBody: "",
		referralCtaText: "",
		referralPosterUrl: "",
		referralAntiSelfCheck: true,
		referralAntiSelfWindowDays: 30,
		inviteeExtraCredits: 50,
		referrerRewardCredits: 20,
		referralDailyLimitPerUser: 5,
		referralTotalLimitPerUser: 20,
		referralBudgetCredits: 1000,
		referralAnomalyFreeze: true,
	},
}));

vi.mock("../../db/db", () => ({
	execute: vi.fn(async (_db: unknown, sql: string, bindings: unknown[] = []) => {
		state.executes.push({ sql, bindings });
	}),
	queryOne: vi.fn(async (_db: unknown, sql: string) => {
		if (sql.includes("FROM reward_budgets")) return { campaign_id: "referral:legacy", cap_credits: 1000, granted_credits: 0 };
		if (sql.includes("SELECT event_key FROM reward_events")) return null;
		if (sql.includes("SELECT id,phone,referrer_user_id FROM users")) return state.me;
		if (sql.includes("count(*)::int AS n FROM reward_events")) return { n: 0 };
		return null;
	}),
	queryAll: vi.fn(async () => []),
}));

vi.mock("../commercial/settings.service", () => ({
	effective: vi.fn(async () => ({ version: 1, values: state.rewards })),
}));
vi.mock("../commercial/settings-schema", () => ({
	schemas: { rewards: { parse: (value: unknown) => value } },
}));
vi.mock("./referral.repo", () => ({
	findUserByInviteCode: vi.fn(async () => state.referrer),
	getReferralConfig: vi.fn(async () => null),
	getUserInviteCode: vi.fn(),
	setUserInviteCode: vi.fn(),
	countInviteesByReferrer: vi.fn(),
	sumGrantedCreditsByReferrer: vi.fn(),
	updateReferralConfig: vi.fn(),
}));
vi.mock("../team/team-credit-batch.service", () => ({
	grantTeamCreditsInTransaction: vi.fn(async (_tx: unknown, input: Record<string, unknown>) => {
		state.grants.push(input);
		return { granted: true, ledgerEntryId: `ledger:${String(input.taskId)}` };
	}),
}));
vi.mock("../team/team.repo", () => ({ topUpTeamCredits: vi.fn() }));

import { bindReferrerOnRegister } from "./referral.service";

function createContext(): AppContext {
	const tx = {
		$executeRawUnsafe: vi.fn(async (sql: string, ...bindings: unknown[]) => {
			state.executes.push({ sql, bindings });
		}),
	};
	const db = {
		$executeRawUnsafe: vi.fn(async (sql: string, ...bindings: unknown[]) => {
			state.executes.push({ sql, bindings });
		}),
		$transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
	};
	return { env: { DB: db } } as unknown as AppContext;
}

describe("bindReferrerOnRegister", () => {
	beforeEach(() => {
		state.referrer = { id: "referrer-1", phone: null };
		state.me = { id: "invitee-1", phone: null, referrer_user_id: null };
		state.executes = [];
		state.grants = [];
		state.rewards.referralEnabled = true;
		state.rewards.inviteeExtraCredits = 50;
		state.rewards.referrerRewardCredits = 20;
	});

	it("binds a valid invite code and grants both invitee and referrer credits", async () => {
		const c = createContext();

		await bindReferrerOnRegister(c, "invitee-1", " abc234 ", null, null);

		const bind = state.executes.find(entry => entry.sql.includes("UPDATE users SET referrer_user_id"));
		expect(bind?.bindings.slice(0, 4)).toEqual(["referrer-1", expect.any(String), expect.any(String), "invitee-1"]);
		expect(state.grants.map(grant => [grant.teamId, grant.amount, grant.taskKind])).toEqual([
			["personal_invitee-1", 50, "referral_invitee_extra"],
			["personal_referrer-1", 20, "referral_referrer_reward"],
		]);
	});

	it("never binds a user to their own invite code", async () => {
		state.referrer = { id: "invitee-1", phone: null };
		const c = createContext();

		await bindReferrerOnRegister(c, "invitee-1", "ABC234", null, null);

		expect(state.executes).toHaveLength(0);
		expect(state.grants).toHaveLength(0);
	});

	it("keeps the existing binding idempotent when the user already has a referrer", async () => {
		state.me = { id: "invitee-1", phone: null, referrer_user_id: "existing-referrer" };
		const c = createContext();

		await bindReferrerOnRegister(c, "invitee-1", "ABC234", null, null);

		expect(state.executes).toHaveLength(0);
		expect(state.grants).toHaveLength(0);
	});

	it("ignores malformed codes and disabled campaigns", async () => {
		const c = createContext();
		await bindReferrerOnRegister(c, "invitee-1", "bad", null, null);
		expect(state.executes).toHaveLength(0);

		state.rewards.referralEnabled = false;
		await bindReferrerOnRegister(c, "invitee-1", "ABC234", null, null);
		expect(state.executes).toHaveLength(0);
		expect(state.grants).toHaveLength(0);
	});
});
