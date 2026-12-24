import type { PrismaClient } from "../../types";
import { getPrismaClient } from "../../platform/node/prisma";


export type ModelCatalogModelRow = {
	model_key: string;
	vendor_key: string;
	model_alias: string | null;
	label_zh: string;
	kind: string;
	enabled: number;
	meta: string | null;
	created_at: string;
	updated_at: string;
};


let schemaEnsured = false;
let schemaEnsuring: Promise<void> | null = null;


function modelToRow(v: {
	model_key: string;
	vendor_key: string;
	model_alias: string | null;
	label_zh: string;
	kind: string;
	enabled: number;
	meta: string | null;
	created_at: string;
	updated_at: string;
}): ModelCatalogModelRow {
	return {
		model_key: v.model_key,
		vendor_key: v.vendor_key,
		model_alias: v.model_alias,
		label_zh: v.label_zh,
		kind: v.kind,
		enabled: Number(v.enabled ?? 0),
		meta: v.meta,
		created_at: v.created_at,
		updated_at: v.updated_at,
	};
}


async function backfillModelAliasByModelKey(): Promise<void> {
	const prisma = getPrismaClient();
	const rows = await prisma.model_catalog_models.findMany({
		where: {
			OR: [{ model_alias: null }, { model_alias: "" }],
		},
		select: {
			model_key: true,
			vendor_key: true,
			kind: true,
		},
	});
	for (const row of rows) {
		const conflict = await prisma.model_catalog_models.findFirst({
			where: {
				vendor_key: row.vendor_key,
				kind: row.kind,
				model_key: { not: row.model_key },
				model_alias: { equals: row.model_key, mode: "insensitive" },
			},
			select: { model_key: true },
		});
		if (conflict) continue;
		await prisma.model_catalog_models.update({
			where: {
				vendor_key_model_key: {
					vendor_key: row.vendor_key,
					model_key: row.model_key,
				},
			},
			data: { model_alias: row.model_key },
		});
	}
}

export async function ensureModelCatalogSchema(_db: PrismaClient): Promise<void> {
	if (schemaEnsured) return;
	if (schemaEnsuring) {
		await schemaEnsuring;
		return;
	}
	// Runtime schema DDL is handled by bootstrap + app startup pipeline.
	schemaEnsuring = (async () => {
		await backfillModelAliasByModelKey();
		schemaEnsured = true;
	})().finally(() => {
		schemaEnsuring = null;
	});
	await schemaEnsuring;
}


export async function listCatalogModels(
	db: PrismaClient,
	filter?: { vendorKey?: string; kind?: string; enabled?: boolean },
): Promise<ModelCatalogModelRow[]> {
	await ensureModelCatalogSchema(db);
	const rows = await getPrismaClient().model_catalog_models.findMany({
		where: {
			...(filter?.vendorKey ? { vendor_key: filter.vendorKey } : {}),
			...(filter?.kind ? { kind: filter.kind } : {}),
			...(typeof filter?.enabled === "boolean"
				? { enabled: filter.enabled ? 1 : 0 }
				: {}),
		},
		orderBy: [{ vendor_key: "asc" }, { model_key: "asc" }],
	});
	return rows.map(modelToRow);
}

export async function listCatalogModelsByModelKey(
	db: PrismaClient,
	modelKey: string,
): Promise<ModelCatalogModelRow[]> {
	await ensureModelCatalogSchema(db);
	const mk = String(modelKey || "").trim();
	if (!mk) return [];
	const rows = await getPrismaClient().model_catalog_models.findMany({
		where: { model_key: mk },
		orderBy: { vendor_key: "asc" },
	});
	return rows.map(modelToRow);
}

export async function listCatalogModelsByModelAlias(
	db: PrismaClient,
	modelAlias: string,
): Promise<ModelCatalogModelRow[]> {
	await ensureModelCatalogSchema(db);
	const alias = String(modelAlias || "").trim();
	if (!alias) return [];
	const rows = await getPrismaClient().model_catalog_models.findMany({
		where: { model_alias: { equals: alias, mode: "insensitive" } },
		orderBy: [{ vendor_key: "asc" }, { model_key: "asc" }],
	});
	return rows.map(modelToRow);
}


export async function getCatalogModelByVendorAndKey(
	db: PrismaClient,
	input: { vendorKey: string; modelKey: string },
): Promise<ModelCatalogModelRow | null> {
	await ensureModelCatalogSchema(db);
	const mk = String(input.modelKey || "").trim();
	const vk = String(input.vendorKey || "").trim().toLowerCase();
	if (!mk || !vk) return null;
	const row = await getPrismaClient().model_catalog_models.findUnique({
		where: {
			vendor_key_model_key: { vendor_key: vk, model_key: mk },
		},
	});
	return row ? modelToRow(row) : null;
}

export async function upsertCatalogModelRow(
	db: PrismaClient,
	input: {
		modelKey: string;
		vendorKey: string;
		modelAlias?: string | null;
		labelZh: string;
		kind: string;
		enabled: boolean;
		meta?: string | null;
	},
	nowIso: string,
): Promise<ModelCatalogModelRow> {
	await ensureModelCatalogSchema(db);
	const mk = String(input.modelKey || "").trim();
	const vk = String(input.vendorKey || "").trim().toLowerCase();
	if (!mk || !vk) throw new Error("vendorKey/modelKey is required");
	const row = await getPrismaClient().model_catalog_models.upsert({
		where: {
			vendor_key_model_key: { vendor_key: vk, model_key: mk },
		},
		create: {
			model_key: mk,
			vendor_key: vk,
			model_alias: input.modelAlias ?? mk,
			label_zh: input.labelZh,
			kind: input.kind,
			enabled: input.enabled ? 1 : 0,
			meta: input.meta ?? null,
			created_at: nowIso,
			updated_at: nowIso,
		},
		update: {
			model_alias: input.modelAlias ?? mk,
			label_zh: input.labelZh,
			kind: input.kind,
			enabled: input.enabled ? 1 : 0,
			meta: input.meta ?? null,
			updated_at: nowIso,
		},
	});
	return modelToRow(row);
}

