import type { WorkerEnv } from "../../types";
import { fetchMusePoolModels } from "../muse-pool/muse-pool.service";
import { normalizeBillingModelKey } from "./billing.models";
import { listModelCreditCosts } from "./billing.repo";

// 号池走网页免费额度，上游不发布价格；未在「积分定价矩阵」单独定价的号池模型
// 按此名义价计（沿用原 Muse 渠道登记的 1 积分/次）。
export const DEFAULT_POOL_MODEL_CREDITS = 1;

export type MusePricingSnapshot = {
	/** 模型单次基础价：已启用且大于 0 的定价行；号池模型缺价时取默认价。 */
	creditsByModelKey: Map<string, number>;
	/** 规格价，key = "modelKey:specKey"：已启用且大于 0 的规格定价行。 */
	specCreditsByModelSpecKey: Map<string, number>;
	/** 本地停用的模型（基础价 enabled=0）。 */
	disabledModelKeys: Set<string>;
};

export function resolveCreditsPerCny(env: WorkerEnv): number {
	const processEnv = globalThis.process?.env;
	const rawValue = typeof env.TAP_CREDITS_PER_CNY === "string"
		? env.TAP_CREDITS_PER_CNY
		: processEnv?.TAP_CREDITS_PER_CNY;
	const numeric = Number(String(rawValue ?? "").trim());
	return Number.isFinite(numeric) && numeric > 0 ? numeric : 100;
}

function positiveCredits(cost: number): number | null {
	return Number.isFinite(cost) && cost > 0 ? Math.ceil(cost) : null;
}

export async function getMusePricingSnapshot(env: WorkerEnv): Promise<MusePricingSnapshot> {
	const [rows, poolModels] = await Promise.all([
		listModelCreditCosts(env.DB),
		fetchMusePoolModels(env),
	]);
	const creditsByModelKey = new Map<string, number>();
	const specCreditsByModelSpecKey = new Map<string, number>();
	const disabledModelKeys = new Set<string>();
	for (const row of rows) {
		const modelKey = normalizeBillingModelKey(row.model_key);
		if (!modelKey) continue;
		const enabled = Number(row.enabled ?? 1) !== 0;
		const credits = positiveCredits(Number(row.cost));
		if (row.spec_key) {
			if (enabled && credits !== null) {
				specCreditsByModelSpecKey.set(`${modelKey}:${row.spec_key}`, credits);
			}
		} else {
			if (!enabled) disabledModelKeys.add(modelKey);
			if (enabled && credits !== null) creditsByModelKey.set(modelKey, credits);
		}
	}
	for (const model of poolModels) {
		const modelKey = normalizeBillingModelKey(model.id);
		if (!modelKey || disabledModelKeys.has(modelKey)) continue;
		creditsByModelKey.set(modelKey, creditsByModelKey.get(modelKey) ?? DEFAULT_POOL_MODEL_CREDITS);
	}
	return { creditsByModelKey, specCreditsByModelSpecKey, disabledModelKeys };
}
