import type { AppContext } from "../../types";
import {
	ModelCatalogModelSchema,
	type ModelCatalogModelDto,
} from "./model-catalog.schemas";
import {
	listCatalogModels,
} from "./model-catalog.repo";
import {
	listModelCreditCosts as listBillingModelCreditCosts,
	type ModelCreditCostRow,
} from "../billing/billing.repo";
import { normalizeBillingModelKey } from "../billing/billing.models";


function safeJsonParse(value: string | null): unknown | undefined {
	if (!value) return undefined;
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

function normalizeKey(value: string): string {
	return String(value || "").trim().toLowerCase();
}

function normalizeOptionalString(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed ? trimmed : null;
}


function defaultPricingCostByKind(kind: string): number {
	if (kind === "image") return 1;
	if (kind === "video") return 10;
	return 0;
}

function normalizePricingSpecKey(value: string): string {
	return value.trim();
}

function buildPricingByModelKey(
	costRows: ModelCreditCostRow[],
): Map<
	string,
	{
		cost: number;
		enabled: boolean;
		createdAt?: string;
		updatedAt?: string;
		specCosts: Array<{
			specKey: string;
			cost: number;
			enabled: boolean;
			createdAt?: string;
			updatedAt?: string;
		}>;
	}
> {
	const pricingMap = new Map<
		string,
		{
			cost: number;
			enabled: boolean;
			createdAt?: string;
			updatedAt?: string;
			specCosts: Array<{
				specKey: string;
				cost: number;
				enabled: boolean;
				createdAt?: string;
				updatedAt?: string;
			}>;
		}
	>();

	for (const row of costRows) {
		const modelKey = normalizeBillingModelKey(String(row.model_key || ""));
		if (!modelKey) continue;
		const specKey = normalizePricingSpecKey(String(row.spec_key || ""));
		const existing = pricingMap.get(modelKey) ?? {
			cost: 0,
			enabled: true,
			specCosts: [],
		};

		if (!specKey) {
			pricingMap.set(modelKey, {
				...existing,
				cost: Math.max(0, Math.floor(Number(row.cost ?? 0) || 0)),
				enabled: Number(row.enabled ?? 1) !== 0,
				createdAt: String(row.created_at || ""),
				updatedAt: String(row.updated_at || ""),
			});
			continue;
		}

		existing.specCosts.push({
			specKey,
			cost: Math.max(0, Math.floor(Number(row.cost ?? 0) || 0)),
			enabled: Number(row.enabled ?? 1) !== 0,
			createdAt: String(row.created_at || ""),
			updatedAt: String(row.updated_at || ""),
		});
		pricingMap.set(modelKey, existing);
	}

	for (const [, pricing] of pricingMap) {
		pricing.specCosts.sort((a, b) => a.specKey.localeCompare(b.specKey));
	}

	return pricingMap;
}


function mapModel(
	row: any,
	pricingMap?: Map<
		string,
		{
			cost: number;
			enabled: boolean;
			createdAt?: string;
			updatedAt?: string;
			specCosts: Array<{
				specKey: string;
				cost: number;
				enabled: boolean;
				createdAt?: string;
				updatedAt?: string;
			}>;
		}
	>,
): ModelCatalogModelDto {
	const modelKey = String(row.model_key || "").trim();
	const normalizedModelKey = normalizeBillingModelKey(modelKey);
	const pricing = pricingMap?.get(normalizedModelKey);
	const kind = String(row.kind || "").trim();

	return ModelCatalogModelSchema.parse({
		modelKey,
		vendorKey: row.vendor_key,
		modelAlias: normalizeOptionalString(row.model_alias ?? null),
		labelZh: row.label_zh,
		kind,
		enabled: Number(row.enabled ?? 1) !== 0,
		meta: safeJsonParse(row.meta ?? null),
		pricing: {
			cost: pricing?.cost ?? defaultPricingCostByKind(kind),
			enabled: pricing?.enabled ?? true,
			...(pricing?.createdAt ? { createdAt: pricing.createdAt } : {}),
			...(pricing?.updatedAt ? { updatedAt: pricing.updatedAt } : {}),
			specCosts: pricing?.specCosts ?? [],
		},
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	});
}


export async function listModelCatalogModels(
	c: AppContext,
	filter?: { vendorKey?: string; kind?: string; enabled?: boolean },
): Promise<ModelCatalogModelDto[]> {
	const [rows, costRows] = await Promise.all([
		listCatalogModels(c.env.DB, {
			vendorKey: filter?.vendorKey ? normalizeKey(filter.vendorKey) : undefined,
			kind: filter?.kind ? String(filter.kind).trim() : undefined,
			enabled: filter?.enabled,
		}),
		listBillingModelCreditCosts(c.env.DB),
	]);
	const pricingMap = buildPricingByModelKey(costRows);
	return rows.map((row) => mapModel(row, pricingMap));
}

