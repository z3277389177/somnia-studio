import { describe, it, expect, vi, beforeEach } from "vitest";

const { requireSufficientTeamCredits, settleTeamCreditsOnSuccess, releaseTeamCreditsOnFailure, getMusePricingSnapshot } =
	vi.hoisted(() => ({
		requireSufficientTeamCredits: vi.fn(),
		settleTeamCreditsOnSuccess: vi.fn(),
		releaseTeamCreditsOnFailure: vi.fn(),
		getMusePricingSnapshot: vi.fn(),
	}));
vi.mock("../team/team.service", () => ({
	requireSufficientTeamCredits,
	settleTeamCreditsOnSuccess,
	releaseTeamCreditsOnFailure,
}));
vi.mock("./muse-pricing", () => ({ getMusePricingSnapshot }));

import {
	isChatBillingEnabled,
	chatReservationTargetCredits,
	beginChatBilling,
	releaseChatBilling,
	settleChatBilling,
} from "./chat-billing";
import type { WorkerEnv } from "../../types";

const env = (over: Record<string, unknown> = {}) => over as unknown as WorkerEnv;
const context = () => ({ env: env(), get: (() => undefined) as never, req: {} as never }) as never;

describe("isChatBillingEnabled", () => {
	it("默认开启", () => {
		expect(isChatBillingEnabled(env())).toBe(true);
		expect(isChatBillingEnabled(env({ TAP_CHAT_BILLING_ENABLED: "true" }))).toBe(true);
	});
	it("仅 'false' 关闭（kill-switch，大小写不敏感）", () => {
		expect(isChatBillingEnabled(env({ TAP_CHAT_BILLING_ENABLED: "false" }))).toBe(false);
		expect(isChatBillingEnabled(env({ TAP_CHAT_BILLING_ENABLED: "FALSE" }))).toBe(false);
	});
});

describe("chatReservationTargetCredits", () => {
	it("默认优先冻结 500", () => {
		expect(chatReservationTargetCredits(env())).toBe(500);
	});
	it("env 覆盖", () => {
		expect(chatReservationTargetCredits(env({ TAP_CHAT_RESERVATION_CREDITS: "100" }))).toBe(100);
	});
	it("非法值回退默认", () => {
		expect(chatReservationTargetCredits(env({ TAP_CHAT_RESERVATION_CREDITS: "abc" }))).toBe(500);
	});
});

describe("beginChatBilling", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("以同一 effectId 创建可结算的 reservation handle", async () => {
		requireSufficientTeamCredits.mockResolvedValueOnce({
			teamId: "team-1",
			reservationTaskId: "turn-1",
			amount: 500,
			taskKind: "agents_chat",
		});
		const handle = await beginChatBilling(context(), "user-1", {
			modelKey: "muse-spark",
			effectId: "turn-1",
		});
		expect(requireSufficientTeamCredits).toHaveBeenCalledWith(
			expect.anything(),
			"user-1",
			expect.objectContaining({
				required: 500,
				minimumRequired: 1,
				reservationTaskId: "turn-1",
				taskKind: "agents_chat",
				vendor: "muse_pool",
			}),
		);
		expect(handle).toEqual({
			effectId: "turn-1",
			reservationTaskId: "turn-1",
			reservedCredits: 500,
			modelKey: "muse-spark",
		});
	});

	it("preserves a partial reservation amount in the settlement handle", async () => {
		requireSufficientTeamCredits.mockResolvedValueOnce({
			teamId: "team-1",
			reservationTaskId: "turn-low-balance",
			amount: 3,
			taskKind: "agents_chat",
		});

		const handle = await beginChatBilling(context(), "user-1", {
			modelKey: "muse-spark",
			effectId: "turn-low-balance",
		});

		expect(handle?.reservedCredits).toBe(3);
	});

	it("only requests existing-freeze adoption when durable recovery explicitly enables it", async () => {
		requireSufficientTeamCredits.mockResolvedValueOnce({
			teamId: "team-1",
			reservationTaskId: "recovered-run",
			amount: 81,
			taskKind: "agents_chat",
		});

		const handle = await beginChatBilling(context(), "user-1", {
			modelKey: "muse-spark",
			effectId: "recovered-run",
			allowExistingReservation: true,
		});

		expect(handle?.reservedCredits).toBe(81);
		expect(requireSufficientTeamCredits).toHaveBeenCalledWith(
			expect.anything(),
			"user-1",
			expect.objectContaining({ allowExistingReservation: true }),
		);
	});

	it("kill-switch 关闭时不冻结", async () => {
		const handle = await beginChatBilling(
			{ env: env({ TAP_CHAT_BILLING_ENABLED: "false" }) } as never,
			"user-1",
			{ modelKey: "muse-spark", effectId: "turn-1" },
		);
		expect(handle).toBeNull();
		expect(requireSufficientTeamCredits).not.toHaveBeenCalled();
	});
});

describe("settleChatBilling", () => {
	const handle = {
		effectId: "turn-1",
		reservationTaskId: "turn-1",
		reservedCredits: 500,
		modelKey: "muse-spark",
	};

	beforeEach(() => {
		vi.clearAllMocks();
		settleTeamCreditsOnSuccess.mockResolvedValue(undefined);
		releaseTeamCreditsOnFailure.mockResolvedValue(undefined);
	});

	it("按模型积分单价结算并释放多冻部分", async () => {
		getMusePricingSnapshot.mockResolvedValue({
			creditsByModelKey: new Map([["muse-spark", 3]]),
			specCreditsByModelSpecKey: new Map(),
			disabledModelKeys: new Set(),
		});

		await settleChatBilling(context(), "user-1", handle);

		expect(settleTeamCreditsOnSuccess).toHaveBeenCalledWith(
			expect.anything(),
			"user-1",
			expect.objectContaining({ taskId: "turn-1", taskKind: "agents_chat", amount: 3, vendor: "muse_pool" }),
		);
	});

	it("模型未定价时按冻结额结算（不资损）", async () => {
		getMusePricingSnapshot.mockResolvedValue({
			creditsByModelKey: new Map(),
			specCreditsByModelSpecKey: new Map(),
			disabledModelKeys: new Set(),
		});

		await settleChatBilling(context(), "user-1", handle);

		expect(settleTeamCreditsOnSuccess).toHaveBeenCalledWith(
			expect.anything(),
			"user-1",
			expect.objectContaining({ amount: 500 }),
		);
	});

	it("取价失败（号池不可用）时按冻结额结算", async () => {
		getMusePricingSnapshot.mockRejectedValue(new Error("pool unreachable"));
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		await settleChatBilling(context(), "user-1", handle);

		expect(settleTeamCreditsOnSuccess).toHaveBeenCalledWith(
			expect.anything(),
			"user-1",
			expect.objectContaining({ amount: 500 }),
		);
		warn.mockRestore();
	});

	it("结算异常时全额解冻，避免积分永久冻结", async () => {
		getMusePricingSnapshot.mockResolvedValue({
			creditsByModelKey: new Map([["muse-spark", 3]]),
			specCreditsByModelSpecKey: new Map(),
			disabledModelKeys: new Set(),
		});
		settleTeamCreditsOnSuccess.mockRejectedValueOnce(new Error("db down"));
		const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

		await settleChatBilling(context(), "user-1", handle);

		expect(releaseTeamCreditsOnFailure).toHaveBeenCalledWith(
			expect.anything(),
			"user-1",
			expect.objectContaining({ taskId: "turn-1", taskKind: "agents_chat", vendor: "muse_pool" }),
		);
		error.mockRestore();
	});

	it("无 handle 时不产生任何结算动作", async () => {
		await settleChatBilling(context(), "user-1", null);
		await releaseChatBilling(context(), "user-1", null);
		expect(settleTeamCreditsOnSuccess).not.toHaveBeenCalled();
		expect(releaseTeamCreditsOnFailure).not.toHaveBeenCalled();
	});
});
