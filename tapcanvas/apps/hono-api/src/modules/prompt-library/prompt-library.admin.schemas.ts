import { createHash } from "node:crypto";
import { z } from "zod";
import type { PromptMediaKind } from "./prompt-library.types";

const PromptMediaUrlSchema = z
	.string()
	.trim()
	.min(1, "媒体地址不能为空")
	.max(2048)
	.refine(
		(value) => value.startsWith("/") || /^https?:\/\//i.test(value),
		"媒体地址必须是站内路径或 http(s) 链接",
	);

const PromptSourceUrlSchema = z.string().trim().url("来源链接必须是合法 URL").max(500);

export const PromptLibraryModelInputSchema = z
	.object({
		slug: z.string().trim().min(1).max(80),
		name: z.string().trim().min(1).max(120),
	})
	.strict();

export const PromptLibraryMediaInputSchema = z
	.object({
		kind: z.enum(["image", "video"]),
		url: PromptMediaUrlSchema,
		thumbnailUrl: PromptMediaUrlSchema.nullable().optional(),
		width: z.number().int().positive().max(20_000).nullable().optional(),
		height: z.number().int().positive().max(20_000).nullable().optional(),
		order: z.number().int().min(0).max(1_000).optional(),
	})
	.strict();

export const PromptLibraryMetricsInputSchema = z
	.object({
		likes: z.number().int().min(0).max(100_000_000),
		views: z.number().int().min(0).max(100_000_000),
		shares: z.number().int().min(0).max(100_000_000),
		comments: z.number().int().min(0).max(100_000_000),
		bookmarks: z.number().int().min(0).max(100_000_000),
		quotes: z.number().int().min(0).max(100_000_000),
	})
	.partial()
	.strict();

export const PromptLibraryEntryInputSchema = z
	.object({
		key: z
			.string()
			.trim()
			.min(1)
			.max(80)
			.regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, "key 仅支持字母、数字、下划线与连字符")
			.optional(),
		title: z.string().trim().min(1, "标题不能为空").max(200),
		description: z.string().trim().max(1_000).nullable().optional(),
		promptText: z.string().trim().min(1, "提示词不能为空").max(20_000),
		promptTextOriginal: z.string().trim().max(20_000).nullable().optional(),
		mediaType: z.enum(["image", "video"]),
		authorLabel: z.string().trim().min(1).max(60).optional(),
		publishedAt: z.string().trim().max(64).nullable().optional(),
		categories: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
		models: z.array(PromptLibraryModelInputSchema).max(12).optional(),
		media: z.array(PromptLibraryMediaInputSchema).max(12).optional(),
		sourceUrl: PromptSourceUrlSchema.optional(),
		sourceSite: z.string().trim().min(1).max(80).optional(),
		originalLanguage: z.string().trim().max(32).nullable().optional(),
		metrics: PromptLibraryMetricsInputSchema.optional(),
	})
	.strict();

export type PromptLibraryEntryInput = z.infer<typeof PromptLibraryEntryInputSchema>;

export const PromptLibraryImportSchema = z
	.object({
		items: z.array(PromptLibraryEntryInputSchema).min(1).max(100),
	})
	.strict();

export type PromptLibraryMetrics = {
	likes: number;
	views: number;
	shares: number;
	comments: number;
	bookmarks: number;
	quotes: number;
};

export type NormalizedPromptLibraryEntry = {
	key: string | null;
	title: string;
	description: string | null;
	promptText: string;
	promptTextOriginal: string | null;
	mediaType: PromptMediaKind;
	authorLabel: string;
	publishedAt: string | null;
	categories: string[];
	models: Array<{ slug: string; name: string }>;
	media: Array<{
		kind: PromptMediaKind;
		url: string;
		thumbnailUrl: string | null;
		width: number | null;
		height: number | null;
		order: number;
	}>;
	sourceUrl: string | null;
	sourceSite: string;
	originalLanguage: string | null;
	metrics: PromptLibraryMetrics;
};

const DEFAULT_MODELS: Record<PromptMediaKind, { slug: string; name: string }> = {
	image: { slug: "muse-image-2.0", name: "Muse Image 2.0" },
	video: { slug: "muse-video-2.0", name: "Muse Video 2.0" },
};

const DEFAULT_METRICS: PromptLibraryMetrics = {
	likes: 0,
	views: 0,
	shares: 0,
	comments: 0,
	bookmarks: 0,
	quotes: 0,
};

export function computePromptCanonicalHash(input: {
	key?: string | null;
	mediaType: PromptMediaKind;
	promptText: string;
}): string {
	const key = typeof input.key === "string" ? input.key.trim() : "";
	const basis = key
		? `seed:${key}`
		: `${input.mediaType}:${input.promptText.replace(/\s+/g, " ").trim()}`;
	return createHash("sha256").update(basis).digest("hex");
}

export function computePromptContentHash(promptText: string): string {
	return createHash("sha256").update(promptText.replace(/\s+/g, " ").trim()).digest("hex");
}

function uniqueModels(models: Array<{ slug: string; name: string }>): Array<{ slug: string; name: string }> {
	const seen = new Set<string>();
	const out: Array<{ slug: string; name: string }> = [];
	for (const model of models) {
		const slug = model.slug.trim();
		if (!slug || seen.has(slug)) continue;
		seen.add(slug);
		out.push({ slug, name: model.name.trim() });
	}
	return out;
}

function uniqueMedia(
	media: NonNullable<PromptLibraryEntryInput["media"]>,
): NormalizedPromptLibraryEntry["media"] {
	const seen = new Set<string>();
	const out: NormalizedPromptLibraryEntry["media"] = [];
	for (const item of media) {
		const url = item.url.trim();
		if (!url || seen.has(url)) continue;
		seen.add(url);
		out.push({
			kind: item.kind,
			url,
			thumbnailUrl: item.thumbnailUrl?.trim() || null,
			width: item.width ?? null,
			height: item.height ?? null,
			order: item.order ?? out.length,
		});
	}
	return out;
}

export function normalizePromptLibraryEntryInput(
	input: PromptLibraryEntryInput,
): NormalizedPromptLibraryEntry {
	const mediaType: PromptMediaKind = input.mediaType;
	const key = input.key?.trim() || null;
	const models = uniqueModels(input.models ?? []);
	return {
		key,
		title: input.title.trim(),
		description: input.description?.trim() || null,
		promptText: input.promptText.trim(),
		promptTextOriginal: input.promptTextOriginal?.trim() || null,
		mediaType,
		authorLabel: input.authorLabel?.trim() || "Somnia Studio",
		publishedAt: input.publishedAt?.trim() || null,
		categories: Array.from(new Set((input.categories ?? []).map((item) => item.trim()).filter(Boolean))),
		models: models.length > 0 ? models : [DEFAULT_MODELS[mediaType]],
		media: uniqueMedia(input.media ?? []),
		sourceUrl: input.sourceUrl?.trim() || (key ? `https://somnia.studio/prompts/seed/${key}` : null),
		sourceSite: input.sourceSite?.trim() || "somnia-official",
		originalLanguage: input.originalLanguage?.trim() || "zh-CN",
		metrics: { ...DEFAULT_METRICS, ...(input.metrics ?? {}) },
	};
}
