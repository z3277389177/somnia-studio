import { AppError } from "../../middleware/error";
import type { AppContext } from "../../types";
import { isAdminRequest } from "../team/team.service";
import {
	normalizeBillingModelKey,
	type BillingModelKind,
} from "./billing.models";
import {
	deleteModelCreditCost,
	getModelCreditCost,
	listModelCreditCosts,
	upsertModelCreditCost,
} from "./billing.repo";
import { listCatalogModels } from "../model-catalog/model-catalog.repo";
import { getMusePricingSnapshot } from "./muse-pricing";
import { listMuseModels } from "../muse-pool/muse-models.service";
import { MUSE_POOL_VENDOR } from "../task/task.vendor";

function requireAdmin(c: AppContext): void {
	if (!isAdminRequest(c)) {
		throw new AppError("Forbidden", { status: 403, code: "forbidden" });
	}
}

async function resolveConfiguredCredits(
	c: AppContext,
	input: { modelKey: string; specKey?: string | null },
): Promise<number | null> {
	const row = await getModelCreditCost(c.env.DB, input.modelKey, input.specKey);
	if (!row) return null;
	const isSpecPrice = Boolean(input.specKey);
	if (row.enabled !== 1) {
		throw new AppError(isSpecPrice ? "模型规格积分价格已禁用" : "模型积分价格已禁用", {
			status: 503,
			code: isSpecPrice ? "model_spec_pricing_disabled" : "model_pricing_disabled",
			details: {
				modelKey: input.modelKey,
				specKey: input.specKey ?? null,
				pricingSource: "system_model_management",
			},
		});
	}
	if (!Number.isFinite(row.cost) || row.cost <= 0) {
		throw new AppError(isSpecPrice ? "模型规格积分价格配置无效" : "模型积分价格配置无效", {
			status: 503,
			code: isSpecPrice ? "model_spec_pricing_invalid" : "model_pricing_invalid",
			details: {
				modelKey: input.modelKey,
				specKey: input.specKey ?? null,
				pricingSource: "system_model_management",
				configuredCost: row.cost,
			},
		});
	}
	return Math.ceil(row.cost);
}

/**
 * 积分价只来自 hono 自有定价（管理端「积分定价矩阵」）：先取规格价，再取模型基础价；
 * 号池模型未单独定价时取默认名义价。
 */
export async function resolveTeamCreditsCostForTask(c: AppContext, input: {
	taskKind: string | null | undefined;
	modelKey?: string | null | undefined;
	specKey?: string | null | undefined;
	outputDurationSeconds?: number | null | undefined;
	referenceVideoDurationSeconds?: number | null | undefined;
}): Promise<number> {
	const normalizedModelKey = normalizeBillingModelKey(input.modelKey);
	if (!normalizedModelKey) {
		throw new AppError("模型计价必须提供 modelKey", {
			status: 400,
			code: "model_key_required_for_pricing",
			details: { taskKind: input.taskKind ?? null, specKey: input.specKey ?? null },
		});
	}

	const explicitSpec = typeof input.specKey === "string" ? input.specKey.trim() : "";
	const configuredCredits = await resolveConfiguredCredits(c, {
		modelKey: normalizedModelKey,
		...(explicitSpec ? { specKey: explicitSpec } : {}),
	});
	if (configuredCredits !== null) {
		return scaleVideoCreditsByBillableDuration(configuredCredits, input);
	}

	const snapshot = await getMusePricingSnapshot(c.env);
	const specCredits = explicitSpec
		? snapshot.specCreditsByModelSpecKey.get(`${normalizedModelKey}:${explicitSpec}`)
			?? snapshot.specCreditsByModelSpecKey.get(`${normalizedModelKey}:${explicitSpec.toLowerCase()}`)
		: undefined;
	const credits = specCredits ?? snapshot.creditsByModelKey.get(normalizedModelKey);
	if (credits !== undefined) {
		return scaleVideoCreditsByBillableDuration(credits, input);
	}

	if (explicitSpec) {
		throw new AppError("模型规格积分价格未配置", {
			status: 503,
			code: "model_spec_pricing_unavailable",
			details: {
				modelKey: normalizedModelKey,
				taskKind: input.taskKind ?? null,
				specKey: explicitSpec,
			},
		});
	}
	throw new AppError("模型积分价格未配置", {
		status: 503,
		code: "model_pricing_unavailable",
		details: {
			modelKey: normalizedModelKey,
			taskKind: input.taskKind ?? null,
			specKey: null,
		},
	});
}

function scaleVideoCreditsByBillableDuration(
	outputCredits: number,
	input: {
		outputDurationSeconds?: number | null | undefined;
		referenceVideoDurationSeconds?: number | null | undefined;
	},
): number {
	const referenceDuration = input.referenceVideoDurationSeconds;
	if (referenceDuration == null) return outputCredits;
	const outputDuration = input.outputDurationSeconds;
	if (!Number.isFinite(outputDuration) || Number(outputDuration) <= 0) {
		throw new AppError("视频计费缺少有效的预计输出时长", {
			status: 400,
			code: "video_output_duration_required_for_pricing",
			details: { outputDurationSeconds: outputDuration ?? null },
		});
	}
	if (!Number.isFinite(referenceDuration) || referenceDuration <= 0) {
		throw new AppError("参考视频时长缺失，无法计费", {
			status: 400,
			code: "reference_video_duration_required_for_pricing",
			details: { referenceVideoDurationSeconds: referenceDuration },
		});
	}
	const billedReferenceDuration = Math.ceil(referenceDuration);
	return Math.ceil(outputCredits * ((Number(outputDuration) + billedReferenceDuration) / Number(outputDuration)));
}

export async function listBillingModelCatalog(c: AppContext) {
	requireAdmin(c);
	const merged = new Map<
		string,
		{ modelKey: string; labelZh: string; kind: BillingModelKind; vendor?: string }
	>();

	const stripLabelOrientation = (label: string): string => {
		const raw = String(label || "").trim();
		if (!raw) return raw;
		// Remove explicit orientation markers in labels.
		return raw
			.replace(/（\s*横屏\s*）/g, "")
			.replace(/（\s*竖屏\s*）/g, "")
			.replace(/\(\s*横屏\s*\)/g, "")
			.replace(/\(\s*竖屏\s*\)/g, "")
			// Within bracketed label parts like "（横屏 10s）" -> "（10s）"
			.replace(/（\s*(横屏|竖屏)\s+/g, "（")
			.replace(/\(\s*(横屏|竖屏)\s+/g, "(")
			.replace(/\s{2,}/g, " ")
			.trim();
	};

	// Dynamic model list from system model catalog.
	// IMPORTANT: include all configured modelKey regardless of enabled status.
	const dynamic = await listCatalogModels(c.env.DB);
	for (const row of dynamic) {
		if (!row) continue;
		const canonicalKey = normalizeBillingModelKey(row.model_key);
		if (!canonicalKey) continue;
		const kindRaw = typeof row.kind === "string" ? row.kind.trim() : "";
		if (kindRaw !== "text" && kindRaw !== "image" && kindRaw !== "video") continue;
		const labelZh = stripLabelOrientation(
			String(row.label_zh || "").trim() || canonicalKey,
		);
		const vendor =
			typeof row.vendor_key === "string" && row.vendor_key.trim()
				? row.vendor_key.trim()
				: undefined;
		if (!merged.has(canonicalKey)) {
			merged.set(canonicalKey, {
				modelKey: canonicalKey,
				labelZh,
				kind: kindRaw as BillingModelKind,
				...(vendor ? { vendor } : {}),
			});
		}
	}

	// 号池实时目录里的模型始终可选，便于直接为其定价或启停。
	for (const model of await listMuseModels(c.env)) {
		const canonicalKey = normalizeBillingModelKey(model.requestModelKey);
		if (!canonicalKey || merged.has(canonicalKey)) continue;
		if (model.kind !== "text" && model.kind !== "image" && model.kind !== "video") continue;
		merged.set(canonicalKey, {
			modelKey: canonicalKey,
			labelZh: canonicalKey,
			kind: model.kind,
			vendor: MUSE_POOL_VENDOR,
		});
	}

	// Preserve keys that already exist in billing cost table even if they are
	// not present in current model catalog rows.
	const existingCosts = await listModelCreditCosts(c.env.DB);
	for (const row of existingCosts) {
		const canonicalKey = normalizeBillingModelKey(row.model_key);
		if (!canonicalKey || merged.has(canonicalKey)) continue;
		merged.set(canonicalKey, {
			modelKey: canonicalKey,
			labelZh: canonicalKey,
			kind: "text",
		});
	}

	return Array.from(merged.values()).map(({ modelKey, labelZh, kind, vendor }) => ({
		modelKey,
		labelZh,
		kind,
		...(vendor ? { vendor } : {}),
	}));
}

export async function listModelCreditCostsForAdmin(c: AppContext) {
	requireAdmin(c);
	return listModelCreditCosts(c.env.DB);
}

export async function upsertModelCreditCostForAdmin(
	c: AppContext,
	input: { modelKey: string; specKey?: string; cost: number; enabled?: boolean },
) {
	requireAdmin(c);
	const nowIso = new Date().toISOString();
	return upsertModelCreditCost(c.env.DB, {
		modelKey: input.modelKey,
		specKey: input.specKey,
		cost: input.cost,
		enabled: typeof input.enabled === "boolean" ? input.enabled : true,
		nowIso,
	});
}

export async function deleteModelCreditCostForAdmin(c: AppContext, modelKey: string, specKey?: string) {
	requireAdmin(c);
	await deleteModelCreditCost(c.env.DB, modelKey, specKey);
}
