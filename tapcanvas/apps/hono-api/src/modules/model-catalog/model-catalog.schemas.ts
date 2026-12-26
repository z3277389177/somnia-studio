import { z } from "zod";
import { TaskKindSchema } from "../task/task.schemas";


export const BillingModelKindSchema = z.enum(["text", "image", "video"]);

export type BillingModelKind = z.infer<typeof BillingModelKindSchema>;

export const VideoModelOrientationSchema = z.enum(["portrait", "landscape"]);

export const ModelCatalogVideoDurationOptionSchema = z.union([
	z
		.object({
			value: z.number().positive(),
			label: z.string().min(1),
			priceLabel: z.string().min(1).optional(),
		})
		.passthrough(),
	z.number().positive().transform((n) => ({ value: n, label: `${n}s` })),
]);

export const ModelCatalogVideoSizeOptionSchema = z
	.object({
		value: z.string().min(1),
		label: z.string().min(1),
		orientation: VideoModelOrientationSchema.optional(),
		aspectRatio: z.string().min(1).optional(),
		priceLabel: z.string().min(1).optional(),
	})
	.passthrough();

export const ModelCatalogVideoOrientationOptionSchema = z
	.object({
		value: VideoModelOrientationSchema,
		label: z.string().min(1),
		size: z.string().min(1).optional(),
		aspectRatio: z.string().min(1).optional(),
	})
	.passthrough();

export const ModelCatalogVideoResolutionOptionSchema = z.union([
	z
		.object({
			value: z.string().min(1),
			label: z.string().min(1),
			priceLabel: z.string().min(1).optional(),
		})
		.passthrough(),
	z.string().min(1).transform((s) => ({ value: s, label: s })),
]);

export const ModelCatalogVideoOptionsSchema = z
	.object({
		defaultDurationSeconds: z.number().positive().optional(),
		defaultSize: z.string().min(1).optional(),
		defaultResolution: z.string().min(1).optional(),
		defaultOrientation: VideoModelOrientationSchema.optional(),
		durationOptions: z.array(ModelCatalogVideoDurationOptionSchema).default([]),
		sizeOptions: z.array(ModelCatalogVideoSizeOptionSchema).default([]),
		resolutionOptions: z
			.array(ModelCatalogVideoResolutionOptionSchema)
			.default([]),
		orientationOptions: z
			.array(ModelCatalogVideoOrientationOptionSchema)
			.default([]),
		maxReferenceImages: z.number().int().positive().optional(),
		maxReferenceVideos: z.number().int().positive().optional(),
		maxReferenceAudios: z.number().int().positive().optional(),
		maxReferenceMedia: z.number().int().positive().optional(),
		maxReferenceVideoDurationSeconds: z.number().positive().optional(),
		maxReferenceAudioDurationSeconds: z.number().positive().optional(),
		maxReferenceAudioTotalDurationSeconds: z.number().positive().optional(),
		maxVideoExtensionDurationSeconds: z.number().positive().optional(),
		maxNestedVideoDurationSeconds: z.number().positive().optional(),
		maxUltraLongDurationSeconds: z.number().positive().optional(),
		supportsMultimodalReferences: z.boolean().optional(),
		supportsReferenceImages: z.boolean().optional(),
		supportsReferenceVideos: z.boolean().optional(),
		supportsReferenceAudios: z.boolean().optional(),
		supportsAudioOnlyReference: z.boolean().optional(),
		supportsFirstLastFrame: z.boolean().optional(),
		supportsVideoEditing: z.boolean().optional(),
		supportsVideoSubjectRemoval: z.boolean().optional(),
		supportsVideoSubtitleRemoval: z.boolean().optional(),
		supportsVideoExtension: z.boolean().optional(),
		supportsUltraLongVideo: z.boolean().optional(),
		supportsTimestampPrompt: z.boolean().optional(),
		supportsNativeAudio: z.boolean().optional(),
	})
	.passthrough();

export type ModelCatalogVideoDurationOption = z.infer<
	typeof ModelCatalogVideoDurationOptionSchema
>;
export type ModelCatalogVideoSizeOption = z.infer<
	typeof ModelCatalogVideoSizeOptionSchema
>;
export type ModelCatalogVideoOrientationOption = z.infer<
	typeof ModelCatalogVideoOrientationOptionSchema
>;
export type ModelCatalogVideoResolutionOption = z.infer<
	typeof ModelCatalogVideoResolutionOptionSchema
>;
export type ModelCatalogVideoOptions = z.infer<
	typeof ModelCatalogVideoOptionsSchema
>;

export const ModelCatalogImageResolutionOptionSchema = z
	.object({
		value: z.string().min(1),
		label: z.string().min(1),
		priceLabel: z.string().min(1).optional(),
	})
	.passthrough();

export type ModelCatalogImageResolutionOption = z.infer<
	typeof ModelCatalogImageResolutionOptionSchema
>;

export const ModelCatalogImageOptionsSchema = z
	.object({
		defaultAspectRatio: z.string().min(1).optional(),
		defaultImageSize: z.string().min(1).optional(),
		defaultResolution: z.string().min(1).optional(),
		defaultQuality: z.string().min(1).optional(),
		aspectRatioOptions: z.array(z.string().min(1)).default([]),
		imageSizeOptions: z
			.array(
				z.union([
					z.string().min(1),
					z
						.object({
							value: z.string().min(1),
							label: z.string().min(1),
							priceLabel: z.string().min(1).optional(),
						})
						.passthrough(),
				]),
			)
			.default([]),
		resolutionOptions: z
			.array(
				z.union([
					z.string().min(1),
					ModelCatalogImageResolutionOptionSchema,
				]),
			)
			.default([]),
		qualityOptions: z.array(z.string().min(1)).default([]),
		supportsReferenceImages: z.boolean().optional(),
		supportsTextToImage: z.boolean().optional(),
		supportsImageToImage: z.boolean().optional(),
	})
	.passthrough();

export type ModelCatalogImageOptions = z.infer<
	typeof ModelCatalogImageOptionsSchema
>;

export const ModelCatalogModelSchema = z.object({
	modelKey: z.string(),
	vendorKey: z.string(),
	modelAlias: z.string().nullable().optional(),
	labelZh: z.string(),
	kind: BillingModelKindSchema,
	enabled: z.boolean(),
	meta: z.unknown().optional(),
	pricing: z
		.object({
			cost: z.number().int().nonnegative(),
			enabled: z.boolean(),
			createdAt: z.string().optional(),
			updatedAt: z.string().optional(),
			specCosts: z
				.array(
					z.object({
						specKey: z.string().min(1),
						cost: z.number().int().nonnegative(),
						enabled: z.boolean(),
						createdAt: z.string().optional(),
						updatedAt: z.string().optional(),
					}),
				)
				.default([]),
		})
		.optional(),
	createdAt: z.string(),
	updatedAt: z.string(),
});

export type ModelCatalogModelDto = z.infer<typeof ModelCatalogModelSchema>;


export const ModelParamOptionSchema = z
	.object({
		value: z.union([z.string(), z.number()]),
		label: z.string(),
	})
	.passthrough();

export type ModelParamOption = z.infer<typeof ModelParamOptionSchema>;

export const ModelParamSpecSchema = z
	.object({
		key: z.string(),
		type: z.enum(["float", "number", "integer", "boolean", "string", "enum"]),
		label: z.string().optional(),
		required: z.boolean().optional(),
		default: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
		min: z.number().optional(),
		max: z.number().optional(),
		step: z.number().optional(),
		options: z.array(ModelParamOptionSchema).optional(),
		scope: z.string().optional(),
	})
	.passthrough();

export type ModelParamSpec = z.infer<typeof ModelParamSpecSchema>;

export const ModelParamsCatalogEntrySchema = z.object({
	kind: z.enum(["chat", "image", "video", "audio", "embedding"]),
	capabilities: z.array(z.string()).optional(),
	params: z.array(ModelParamSpecSchema).default([]),
});

export type ModelParamsCatalogEntry = z.infer<
	typeof ModelParamsCatalogEntrySchema
>;

export const ModelParamsCatalogSchema = z.record(
	z.string(),
	ModelParamsCatalogEntrySchema,
);

export type ModelParamsCatalog = z.infer<typeof ModelParamsCatalogSchema>;
