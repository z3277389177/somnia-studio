import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { AppContext } from "../../types";
import { audit, fail, once } from "../commercial/security";
import {
	computePromptCanonicalHash,
	computePromptContentHash,
	normalizePromptLibraryEntryInput,
	type NormalizedPromptLibraryEntry,
	type PromptLibraryEntryInput,
	type PromptLibraryMetrics,
} from "./prompt-library.admin.schemas";
import type { PromptMediaKind } from "./prompt-library.types";

type Tx = Prisma.TransactionClient;

export type PromptLibraryAdminEntryDto = {
	id: string;
	key: string | null;
	title: string;
	description: string | null;
	promptText: string;
	promptTextOriginal: string | null;
	mediaType: PromptMediaKind;
	enabled: boolean;
	authorLabel: string;
	publishedAt: string | null;
	latestSourceAt: string;
	createdAt: string;
	updatedAt: string;
	likes: number;
	comments: number;
	categories: string[];
	sourceUrl: string;
	sourceSite: string;
	originalLanguage: string | null;
	metrics: PromptLibraryMetrics;
	models: Array<{ slug: string; name: string }>;
	media: Array<{
		id: string;
		kind: PromptMediaKind;
		url: string;
		thumbnailUrl: string | null;
		width: number | null;
		height: number | null;
		order: number;
	}>;
};

export type PromptLibraryImportResult = { total: number; created: number; updated: number };

function parseCategories(value: string | null): string[] {
	if (!value) return [];
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed)
			? parsed.filter((item): item is string => typeof item === "string")
			: [];
	} catch {
		return [];
	}
}

function sourceMetrics(source: {
	like_count: number;
	view_count: number;
	share_count: number;
	comment_count: number;
	bookmark_count: number;
	quote_count: number;
} | null): PromptLibraryMetrics {
	return {
		likes: source?.like_count ?? 0,
		views: source?.view_count ?? 0,
		shares: source?.share_count ?? 0,
		comments: source?.comment_count ?? 0,
		bookmarks: source?.bookmark_count ?? 0,
		quotes: source?.quote_count ?? 0,
	};
}

function isSeedSource(source: { source_url: string; source_prompt_id: string } | null): string | null {
	if (!source) return null;
	if (!source.source_url.includes("/prompts/seed/")) return null;
	return source.source_prompt_id.trim() || null;
}

async function readAdminEntryDto(db: Tx | PrismaClient, id: string): Promise<PromptLibraryAdminEntryDto> {
	const entry = await db.prompt_library_entries.findUnique({ where: { id } });
	if (!entry) fail("PROMPT_NOT_FOUND", "提示词不存在", 404);
	const [source, modelRows, mediaRows] = await Promise.all([
		db.prompt_library_sources.findFirst({ where: { entry_id: id }, orderBy: { fetched_at: "desc" } }),
		db.prompt_library_models.findMany({ where: { entry_id: id }, orderBy: { model_name: "asc" } }),
		db.prompt_library_media.findMany({ where: { entry_id: id }, orderBy: [{ sort_order: "asc" }, { created_at: "asc" }] }),
	]);
	const mediaType: PromptMediaKind = entry.media_type === "video" ? "video" : "image";
	return {
		id: entry.id,
		key: isSeedSource(source),
		title: entry.title,
		description: entry.description,
		promptText: entry.prompt_text,
		promptTextOriginal: entry.prompt_text_original,
		mediaType,
		enabled: entry.enabled !== 0,
		authorLabel: entry.author_label,
		publishedAt: entry.published_at,
		latestSourceAt: entry.latest_source_at,
		createdAt: entry.created_at,
		updatedAt: entry.updated_at,
		likes: (source?.like_count ?? 0) + (entry.community_like_count ?? 0),
		comments: (source?.comment_count ?? 0) + (entry.community_comment_count ?? 0),
		categories: parseCategories(source?.categories_json ?? null),
		sourceUrl: source?.source_url ?? "",
		sourceSite: source?.source_site ?? "somnia-official",
		originalLanguage: source?.original_language ?? null,
		metrics: sourceMetrics(source),
		models: modelRows.map((row) => ({ slug: row.model_slug, name: row.model_name })),
		media: mediaRows
			.filter((row) => row.media_kind === "image" || row.media_kind === "video")
			.map((row) => ({
				id: row.id,
				kind: row.media_kind as PromptMediaKind,
				url: row.media_url,
				thumbnailUrl: row.thumbnail_url,
				width: row.width,
				height: row.height,
				order: row.sort_order,
			})),
	};
}

export async function listAdminPromptEntries(
	db: PrismaClient,
	input: { query?: string; mediaType?: PromptMediaKind; page: number; pageSize: number },
): Promise<{ items: PromptLibraryAdminEntryDto[]; total: number; page: number; pageSize: number }> {
	const where: Prisma.prompt_library_entriesWhereInput = {
		...(input.mediaType ? { media_type: input.mediaType } : {}),
		...(input.query
			? {
				OR: [
					{ title: { contains: input.query, mode: "insensitive" } },
					{ description: { contains: input.query, mode: "insensitive" } },
					{ prompt_text: { contains: input.query, mode: "insensitive" } },
				],
			}
			: {}),
	};
	const [rows, total] = await Promise.all([
		db.prompt_library_entries.findMany({
			where,
			orderBy: [{ updated_at: "desc" }, { id: "asc" }],
			skip: (input.page - 1) * input.pageSize,
			take: input.pageSize,
		}),
		db.prompt_library_entries.count({ where }),
	]);
	const items: PromptLibraryAdminEntryDto[] = [];
	for (const row of rows) items.push(await readAdminEntryDto(db, row.id));
	return { items, total, page: input.page, pageSize: input.pageSize };
}

async function writeModelsAndMedia(
	tx: Tx,
	entryId: string,
	normalized: NormalizedPromptLibraryEntry,
	nowIso: string,
): Promise<void> {
	await tx.prompt_library_models.deleteMany({ where: { entry_id: entryId } });
	if (normalized.models.length > 0) {
		await tx.prompt_library_models.createMany({
			data: normalized.models.map((model) => ({
				id: randomUUID(),
				entry_id: entryId,
				model_slug: model.slug,
				model_name: model.name,
				created_at: nowIso,
			})),
		});
	}
	await tx.prompt_library_media.deleteMany({ where: { entry_id: entryId } });
	if (normalized.media.length > 0) {
		await tx.prompt_library_media.createMany({
			data: normalized.media.map((item) => ({
				id: randomUUID(),
				entry_id: entryId,
				source_id: null,
				media_kind: item.kind,
				media_url: item.url,
				thumbnail_url: item.thumbnailUrl,
				width: item.width,
				height: item.height,
				sort_order: item.order,
				created_at: nowIso,
			})),
		});
	}
}

async function writeSource(
	tx: Tx,
	entryId: string,
	normalized: NormalizedPromptLibraryEntry,
	contentHash: string,
	nowIso: string,
	existingSourceId: string | null,
): Promise<void> {
	const existingRows = await tx.prompt_library_sources.findMany({
		where: { entry_id: entryId },
		orderBy: [{ created_at: "asc" }, { id: "asc" }],
	});
	const existing = existingRows.find((row) => row.id === existingSourceId) ?? existingRows[0] ?? null;
	const sourceUrl =
		normalized.sourceUrl
		?? existing?.source_url
		?? `https://somnia.studio/prompts/${encodeURIComponent(entryId)}`;
	const primaryModel = normalized.models[0];
	const data = {
		source_site: normalized.sourceSite,
		source_prompt_id: normalized.key ?? existing?.source_prompt_id ?? entryId,
		source_url: sourceUrl,
		source_author: normalized.authorLabel,
		original_language: normalized.originalLanguage,
		model_slug: primaryModel.slug,
		model_name: primaryModel.name,
		categories_json: JSON.stringify(normalized.categories),
		like_count: normalized.metrics.likes,
		view_count: normalized.metrics.views,
		share_count: normalized.metrics.shares,
		comment_count: normalized.metrics.comments,
		bookmark_count: normalized.metrics.bookmarks,
		quote_count: normalized.metrics.quotes,
		fetched_at: nowIso,
		content_hash: contentHash,
		updated_at: nowIso,
	};
	try {
		if (existing) {
			await tx.prompt_library_sources.update({ where: { id: existing.id }, data });
			return;
		}
		await tx.prompt_library_sources.create({
			data: { id: randomUUID(), entry_id: entryId, created_at: nowIso, ...data },
		});
	} catch (error: unknown) {
		if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
			fail("PROMPT_SOURCE_CONFLICT", "来源链接已被其他提示词占用", 409);
		}
		throw error;
	}
}

async function createEntryRecords(
	tx: Tx,
	normalized: NormalizedPromptLibraryEntry,
	hash: string,
	nowIso: string,
	idOverride?: string,
): Promise<string> {
	const id = idOverride ?? (normalized.key ? `seed_${normalized.key}` : randomUUID());
	const latestSourceAt = normalized.publishedAt ?? nowIso;
	const contentHash = computePromptContentHash(normalized.promptText);
	await tx.prompt_library_entries.create({
		data: {
			id,
			canonical_hash: hash,
			title: normalized.title,
			description: normalized.description,
			prompt_text: normalized.promptText,
			prompt_text_original: normalized.promptTextOriginal,
			media_type: normalized.mediaType,
			author_label: normalized.authorLabel,
			published_at: normalized.publishedAt,
			latest_source_at: latestSourceAt,
			created_at: latestSourceAt,
			updated_at: nowIso,
			community_like_count: 0,
			community_comment_count: 0,
			enabled: 1,
		},
	});
	await writeSource(tx, id, normalized, contentHash, nowIso, null);
	await writeModelsAndMedia(tx, id, normalized, nowIso);
	return id;
}

async function updateEntryRecords(
	tx: Tx,
	entryId: string,
	normalized: NormalizedPromptLibraryEntry,
	hash: string,
	nowIso: string,
): Promise<void> {
	const existingSource = await tx.prompt_library_sources.findFirst({
		where: { entry_id: entryId },
		orderBy: { fetched_at: "desc" },
	});
	const contentHash = computePromptContentHash(normalized.promptText);
	await tx.prompt_library_entries.update({
		where: { id: entryId },
		data: {
			canonical_hash: hash,
			title: normalized.title,
			description: normalized.description,
			prompt_text: normalized.promptText,
			prompt_text_original: normalized.promptTextOriginal,
			media_type: normalized.mediaType,
			author_label: normalized.authorLabel,
			published_at: normalized.publishedAt,
			latest_source_at: normalized.publishedAt ?? nowIso,
			updated_at: nowIso,
		},
	});
	await writeSource(tx, entryId, normalized, contentHash, nowIso, existingSource?.id ?? null);
	await writeModelsAndMedia(tx, entryId, normalized, nowIso);
}

async function assertCanonicalHashFree(tx: Tx, hash: string, ignoreEntryId?: string): Promise<void> {
	const duplicate = await tx.prompt_library_entries.findUnique({
		where: { canonical_hash: hash },
		select: { id: true },
	});
	if (duplicate && duplicate.id !== ignoreEntryId) {
		fail("PROMPT_CONFLICT", "已存在相同提示词条目", 409);
	}
}

export async function createAdminPromptEntry(
	c: AppContext,
	input: PromptLibraryEntryInput,
): Promise<PromptLibraryAdminEntryDto> {
	const normalized = normalizePromptLibraryEntryInput(input);
	const hash = computePromptCanonicalHash({
		key: normalized.key,
		mediaType: normalized.mediaType,
		promptText: normalized.promptText,
	});
	return c.env.DB.$transaction(async (tx) =>
		once(tx, c, "prompt-library.create", { hash, title: normalized.title }, async () => {
			await assertCanonicalHashFree(tx, hash);
			const nowIso = new Date().toISOString();
			const id = await createEntryRecords(tx, normalized, hash, nowIso);
			await audit(tx, c, "prompt-library.create", id, "新建提示词条目", null, {
				title: normalized.title,
				mediaType: normalized.mediaType,
				modelCount: normalized.models.length,
				mediaCount: normalized.media.length,
			});
			return readAdminEntryDto(tx, id);
		}),
	);
}

export async function updateAdminPromptEntry(
	c: AppContext,
	id: string,
	input: PromptLibraryEntryInput,
): Promise<PromptLibraryAdminEntryDto> {
	const normalized = normalizePromptLibraryEntryInput(input);
	return c.env.DB.$transaction(async (tx) =>
		once(tx, c, `prompt-library.update:${id}`, { id, title: normalized.title }, async () => {
			const existing = await tx.prompt_library_entries.findUnique({ where: { id } });
			if (!existing) fail("PROMPT_NOT_FOUND", "提示词不存在", 404);
			const existingSource = await tx.prompt_library_sources.findFirst({
				where: { entry_id: id },
				orderBy: { fetched_at: "desc" },
			});
			const seedKey = normalized.key ?? isSeedSource(existingSource);
			const hash = computePromptCanonicalHash({
				key: seedKey,
				mediaType: normalized.mediaType,
				promptText: normalized.promptText,
			});
			await assertCanonicalHashFree(tx, hash, id);
			const nowIso = new Date().toISOString();
			await updateEntryRecords(tx, id, normalized, hash, nowIso);
			await audit(tx, c, "prompt-library.update", id, "更新提示词条目", {
				title: existing.title,
				mediaType: existing.media_type,
			}, {
				title: normalized.title,
				mediaType: normalized.mediaType,
			});
			return readAdminEntryDto(tx, id);
		}),
	);
}

export async function setAdminPromptEntryVisibility(
	c: AppContext,
	id: string,
	enabled: boolean,
): Promise<PromptLibraryAdminEntryDto> {
	return c.env.DB.$transaction(async (tx) =>
		once(tx, c, `prompt-library.visibility:${id}`, { id, enabled }, async () => {
			const existing = await tx.prompt_library_entries.findUnique({ where: { id } });
			if (!existing) fail("PROMPT_NOT_FOUND", "提示词不存在", 404);
			await tx.prompt_library_entries.update({
				where: { id },
				data: { enabled: enabled ? 1 : 0, updated_at: new Date().toISOString() },
			});
			await audit(tx, c, "prompt-library.visibility", id, enabled ? "上架提示词" : "下架提示词", {
				enabled: existing.enabled !== 0,
			}, { enabled });
			return readAdminEntryDto(tx, id);
		}),
	);
}

export async function deleteAdminPromptEntry(c: AppContext, id: string): Promise<void> {
	await c.env.DB.$transaction(async (tx) =>
		once(tx, c, `prompt-library.delete:${id}`, { id }, async () => {
			const existing = await tx.prompt_library_entries.findUnique({ where: { id } });
			if (!existing) fail("PROMPT_NOT_FOUND", "提示词不存在", 404);
			await tx.prompt_library_media.deleteMany({ where: { entry_id: id } });
			await tx.prompt_library_models.deleteMany({ where: { entry_id: id } });
			await tx.prompt_library_sources.deleteMany({ where: { entry_id: id } });
			await tx.prompt_library_entries.delete({ where: { id } });
			await audit(tx, c, "prompt-library.delete", id, "删除提示词条目", {
				title: existing.title,
				mediaType: existing.media_type,
			}, null);
			return { id };
		}),
	);
}

async function syncPromptLibraryEntriesInTx(
	tx: Tx,
	inputs: PromptLibraryEntryInput[],
): Promise<PromptLibraryImportResult> {
	let created = 0;
	let updated = 0;
	const nowIso = new Date().toISOString();
	for (const input of inputs) {
		const normalized = normalizePromptLibraryEntryInput(input);
		const hash = computePromptCanonicalHash({
			key: normalized.key,
			mediaType: normalized.mediaType,
			promptText: normalized.promptText,
		});
		const existing = await tx.prompt_library_entries.findUnique({ where: { canonical_hash: hash } });
		if (existing) {
			await updateEntryRecords(tx, existing.id, normalized, hash, nowIso);
			updated += 1;
			continue;
		}
		const preferredId = normalized.key ? `seed_${normalized.key}` : undefined;
		const idTaken = preferredId
			? await tx.prompt_library_entries.findUnique({ where: { id: preferredId }, select: { id: true } })
			: null;
		await createEntryRecords(tx, normalized, hash, nowIso, idTaken ? undefined : preferredId);
		created += 1;
	}
	return { total: inputs.length, created, updated };
}

export async function syncPromptLibraryEntries(
	db: PrismaClient,
	inputs: PromptLibraryEntryInput[],
): Promise<PromptLibraryImportResult> {
	return db.$transaction((tx) => syncPromptLibraryEntriesInTx(tx, inputs));
}

export async function importPromptLibraryEntries(
	c: AppContext,
	inputs: PromptLibraryEntryInput[],
): Promise<PromptLibraryImportResult> {
	const summaryInput = {
		total: inputs.length,
		keys: inputs.map((item) => item.key ?? item.title).slice(0, 100),
	};
	return c.env.DB.$transaction(async (tx) =>
		once(tx, c, "prompt-library.import", summaryInput, async () => {
			const result = await syncPromptLibraryEntriesInTx(tx, inputs);
			await audit(tx, c, "prompt-library.import", "batch", "批量导入提示词", null, result);
			return result;
		}),
	);
}
