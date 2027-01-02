import type { AppContext, WorkerEnv, PrismaClient } from "../../types";
import { AppError } from "../../middleware/error";
import {
	requireSufficientTeamCredits,
	settleTeamCreditsOnSuccess,
	releaseTeamCreditsOnFailure,
} from "../team/team.service";
import { tryReleaseTeamCreditsOnce, findDanglingChatReservations } from "../team/team.repo";
import { normalizeBillingModelKey } from "./billing.models";
import { getMusePricingSnapshot } from "./muse-pricing";
import { assertCapabilityEnabled, isCapabilityBillingEnabled } from "./capability-switches";

const CHAT_BILLING_TASK_KIND = "agents_chat";
const CHAT_BILLING_VENDOR = "muse_pool";

function readEnvString(env: WorkerEnv, key: string): string {
	const processEnv = globalThis.process?.env;
	const v = (env as Record<string, unknown>)?.[key];
	const pv = processEnv?.[key];
	const raw = typeof v === "string" ? v : typeof pv === "string" ? pv : "";
	return raw.trim();
}

function readEnvNumber(env: WorkerEnv, key: string, fallback: number): number {
	const raw = readEnvString(env, key);
	const n = Number(raw);
	return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** kill-switch：默认开启；TAP_CHAT_BILLING_ENABLED=false 时关闭(对话不计费，逐字回到旧行为)。 */
export function isChatBillingEnabled(env: WorkerEnv): boolean {
	return isCapabilityBillingEnabled(env, "chat");
}

/** AI 对话的优先冻结额度；余额不足目标值时会原子冻结全部可用余额。 */
export function chatReservationTargetCredits(env: WorkerEnv): number {
	return Math.max(
		1,
		Math.floor(readEnvNumber(env, "TAP_CHAT_RESERVATION_CREDITS", 500)),
	);
}

export type ChatBillingHandle = {
	/** Same logical effect identity used by continuation settlement markers. */
	effectId: string;
	reservationTaskId: string;
	/** 实际冻结的积分额，结算只使用派发前锁价。 */
	reservedCredits: number;
	lockedCredits?: number;
	modelKey: string | null;
};

export async function beginChatBilling(
	c: AppContext,
	userId: string,
	input: {
		modelKey: string | null;
		effectId: string;
		/** Only claim-fenced durable recovery may adopt a still-pending freeze. */
		allowExistingReservation?: boolean;
	},
): Promise<ChatBillingHandle | null> {
	assertCapabilityEnabled(c.env, "chat");
	if (!isChatBillingEnabled(c.env)) return null;
	const effectId = input.effectId.trim();
	if (!effectId) {
		throw new AppError("对话计费缺少 effectId", {
			status: 500,
			code: "chat_billing_effect_id_required",
		});
	}
	if (effectId.startsWith("refund:")) throw new AppError("保留任务前缀不可用于创作", { status: 400, code: "reserved_task_id" });
	const modelKey = normalizeBillingModelKey(input.modelKey);
	const snapshot = await getMusePricingSnapshot(c.env);
	const lockedCredits = snapshot.creditsByModelKey.get(modelKey);
	if (!lockedCredits || snapshot.disabledModelKeys.has(modelKey)) throw new AppError("模型未配置有效价格", { status: 503, code: "model_pricing_unavailable" });
	const reservation = await requireSufficientTeamCredits(c, userId, {
		required: lockedCredits,
		minimumRequired: lockedCredits,
		reservationTaskId: effectId,
		taskKind: CHAT_BILLING_TASK_KIND,
		vendor: CHAT_BILLING_VENDOR,
		modelKey: input.modelKey,
		allowExistingReservation: input.allowExistingReservation,
	});
	if (!reservation) return null;
	return {
		effectId,
		reservationTaskId: reservation.reservationTaskId,
		reservedCredits: reservation.amount,
		lockedCredits,
		modelKey: input.modelKey,
	};
}

/**
 * 对话成功结束：号池不回报 token 用量，按模型积分单价结算并释放多冻部分。
 * 结算不重新读取当前价格，也不按冻结上限收费。
 */
export async function settleChatBilling(
	c: AppContext,
	userId: string,
	handle: ChatBillingHandle | null,
): Promise<void> {
	if (!handle) return;
	const amount = handle.lockedCredits;
	if (!Number.isSafeInteger(amount) || !amount || amount > handle.reservedCredits) {
		await releaseChatBilling(c, userId, handle);
		throw new AppError("缺少有效锁价，已释放冻结", { status: 409, code: "chat_quote_missing" });
	}
	try {
		await settleTeamCreditsOnSuccess(c, userId, {
			taskId: handle.reservationTaskId,
			taskKind: CHAT_BILLING_TASK_KIND,
			amount,
			vendor: CHAT_BILLING_VENDOR,
			modelKey: handle.modelKey,
		});
	} catch (err) {
		// 结算本身异常：绝不能把用户积分永久冻死 → 兜底全额解冻（一次对话的损失上限可控，远好于卡死）。
		console.error("[chat-billing] settle failed; releasing freeze to avoid locking credits", err);
		await releaseChatBilling(c, userId, handle);
	}
}

/** 对话失败/中断：全额解冻。 */
export async function releaseChatBilling(
	c: AppContext,
	userId: string,
	handle: ChatBillingHandle | null,
): Promise<void> {
	if (!handle) return;
	try {
		await releaseTeamCreditsOnFailure(c, userId, {
			taskId: handle.reservationTaskId,
			taskKind: CHAT_BILLING_TASK_KIND,
			vendor: CHAT_BILLING_VENDOR,
			modelKey: handle.modelKey,
		});
	} catch (err) {
		console.error("[chat-billing] release failed", err);
	}
}

/**
 * 清理悬挂冻结：AI 对话计费的 reserve 若因异常未结算也未解冻，会把积分卡在冻结。扫出超过
 * minAgeMs(默认 30min，远超 agents-bridge 10min 回合上限)仍有未结算 allocation 的聊天 reserve，
 * 按剩余 allocation 逐条解冻。幂等(tryReleaseTeamCreditsOnce 按唯一任务键复用并追加)。由 main.ts 每小时调度。
 * 传 `taskKinds: null` 时覆盖全部 reserve 类型（生图/生视频/音频等），调用方应同时放宽 minAgeMs
 * 以免误释放在途长任务。
 */
export async function sweepDanglingChatReservations(
	db: PrismaClient,
	opts?: { minAgeMs?: number; limit?: number; nowMs?: number; taskKinds?: readonly string[] | null },
): Promise<{ scanned: number; released: number }> {
	const minAgeMs = opts?.minAgeMs ?? 30 * 60_000;
	const limit = opts?.limit ?? 500;
	const nowMs = opts?.nowMs ?? Date.now();
	const olderThanIso = new Date(nowMs - minAgeMs).toISOString();
	const nowIso = new Date(nowMs).toISOString();
	const dangling = await findDanglingChatReservations(db, { olderThanIso, limit, taskKinds: opts?.taskKinds });
	let released = 0;
	for (const d of dangling) {
		if (d.amount <= 0 || !d.actorUserId) continue;
		try {
			const res = await tryReleaseTeamCreditsOnce(db, {
				teamId: d.teamId,
				amount: d.amount,
				taskId: d.taskId,
				taskKind: d.taskKind,
				actorUserId: d.actorUserId,
				note: "sweeper:dangling-chat-reserve",
				nowIso,
			});
			if (res.released) released++;
		} catch (err) {
			console.error("[chat-billing] release dangling reservation failed", { taskId: d.taskId }, err);
		}
	}
	return { scanned: dangling.length, released };
}
