import { muse2apiFetch } from "../../muse2apiRequest"; // EXP-84 P0-3.4
import type { WorkerEnv } from "../../types";
import { AppError } from "../../middleware/error";
import { normalizeBillingModelKey } from "../billing/billing.models";
import { getModelCreditCost, upsertModelCreditCost } from "../billing/billing.repo";
import {
	DEFAULT_POOL_MODEL_CREDITS,
	getMusePricingSnapshot,
	resolveCreditsPerCny,
	type MusePricingSnapshot,
} from "../billing/muse-pricing";
import {
	resolveVideoAnalysisUpfrontPricing,
	VIDEO_ANALYSIS_CAPABILITY_TAG,
	type VideoAnalysisUpfrontPricing,
} from "../billing/video-analysis-upfront-pricing";
import {
	ModelCatalogVideoOptionsSchema,
	ModelCatalogImageOptionsSchema,
	type ModelCatalogVideoOptions,
	type ModelCatalogImageOptions,
	type ModelParamSpec,
} from "../model-catalog/model-catalog.schemas";
import {
	MUSE_CHAT_MODEL_KEY,
	MUSE_IMAGE_MODEL_KEY,
	MUSE_VIDEO_MODEL_KEY,
	fetchMusePoolModels,
	readMusePoolRelay,
	type MusePoolModelListItem,
	type MusePoolRelay,
} from "./muse-pool.service";

export {
	matchesMuseRuntimeModelIdentity,
} from "./muse-model-identity";
export type {
	MuseRuntimeModelIdentity,
} from "./muse-model-identity";

export type MuseModelKind = "text" | "image" | "video" | "audio";

type UnknownRecord = Record<string, unknown>;

type MuseModelMeta = UnknownRecord & {
	videoOptions?: UnknownRecord;
	imageOptions?: UnknownRecord;
	runtimeParameters?: ModelParamSpec[];
};

export type MuseModelDto = {
	modelName: string;
	requestModelKey: string;
	routingAliases: string[];
	displayLabel: string;
	description: string | null;
	tags: string[];
	endpoints: string[];
	runtimeEndpoints: string[];
	kind: MuseModelKind;
	enabled: boolean;
	meta: MuseModelMeta | null;
	pricing?: {
		cost: number;
		enabled: boolean;
		specCosts: Array<{
			specKey: string;
			cost: number;
			enabled: boolean;
		}>;
	};
	videoAnalysisPricing?: VideoAnalysisUpfrontPricing;
};

// 号池的 /v1/models 只公布模型 id 与简介；类型、协议与画幅/时长等规格由这里维护，
// 口径沿用原 Muse 渠道登记的能力描述。
type MuseModelSpec = {
	kind: MuseModelKind;
	endpoints: string[];
	capabilities: string[];
	/** 产品侧标签（如 tapcanvas:capability=video-analysis），供能力准入判定使用。 */
	tags: string[];
	params: ModelParamSpec[];
};

const MUSE_IMAGE_SPEC: MuseModelSpec = {
	kind: "image",
	endpoints: ["image-generation"],
	capabilities: ["reference_images"],
	tags: [],
	params: [
		{
			key: "size",
			type: "enum",
			label: "画幅",
			default: "1:1",
			options: ["1:1", "16:9", "9:16", "4:3", "3:4"].map((value) => ({ value, label: value })),
		},
		{
			key: "resolution",
			type: "enum",
			label: "分辨率",
			default: "1K",
			options: [{ value: "1K", label: "原图直出 · 约 250 万像素" }],
		},
	],
};

const MUSE_VIDEO_SPEC: MuseModelSpec = {
	kind: "video",
	endpoints: ["openai-video"],
	capabilities: ["text_to_video", "image_to_video", "reference_images", "native_audio"],
	tags: [],
	params: [
		{
			key: "duration",
			type: "enum",
			label: "时长",
			default: 6,
			options: [4, 5, 6, 8, 10, 12, 15, 20, 30].map((value) => ({ value, label: `${value}s` })),
		},
		{
			key: "size",
			type: "enum",
			label: "画幅",
			default: "16:9",
			options: [
				{ value: "21:9", label: "21:9", orientation: "landscape", aspectRatio: "21:9" },
				{ value: "16:9", label: "16:9", orientation: "landscape", aspectRatio: "16:9" },
				{ value: "4:3", label: "4:3", orientation: "landscape", aspectRatio: "4:3" },
				{ value: "1:1", label: "1:1", aspectRatio: "1:1" },
				{ value: "3:4", label: "3:4", orientation: "portrait", aspectRatio: "3:4" },
				{ value: "9:16", label: "9:16", orientation: "portrait", aspectRatio: "9:16" },
			],
		},
		{
			key: "resolution",
			type: "enum",
			label: "分辨率",
			default: "720p",
			options: [{ value: "720p", label: "720P" }],
		},
		{ key: "reference_images", type: "integer", label: "参考图片上限", min: 0, max: 4, scope: "capability" },
	],
};

const MUSE_TEXT_SPEC: MuseModelSpec = {
	kind: "text",
	endpoints: ["openai", "openai-response"],
	capabilities: [],
	tags: [],
	params: [],
};

const MUSE_MODEL_SPECS: Record<string, MuseModelSpec> = {
	[MUSE_CHAT_MODEL_KEY]: {
		...MUSE_TEXT_SPEC,
		capabilities: ["streaming", "vision"],
		params: [{ key: "max_tokens", type: "integer", label: "最大输出 Token", min: 1 }],
	},
	[MUSE_IMAGE_MODEL_KEY]: MUSE_IMAGE_SPEC,
	"muse-image-2.0": MUSE_IMAGE_SPEC,
	[MUSE_VIDEO_MODEL_KEY]: MUSE_VIDEO_SPEC,
	"muse-video-2.0": MUSE_VIDEO_SPEC,
};

// 号池日后新增、尚未登记规格的模型按 id 归类，避免被一律当成文本模型。
function inferMuseModelKind(modelId: string): MuseModelKind {
	if (/image|img|draw|paint/i.test(modelId)) return "image";
	if (/video|vid|motion/i.test(modelId)) return "video";
	if (/speech|tts|audio|music|voice/i.test(modelId)) return "audio";
	return "text";
}

function resolveMuseModelSpec(modelId: string): MuseModelSpec {
	const registered = MUSE_MODEL_SPECS[modelId.trim().toLowerCase()];
	if (registered) return registered;
	const kind = inferMuseModelKind(modelId);
	// 未登记的模型不假设它支持参考素材，只沿用同类模型的规格描述。
	if (kind === "image") return { ...MUSE_IMAGE_SPEC, capabilities: [] };
	if (kind === "video") return { ...MUSE_VIDEO_SPEC, capabilities: [] };
	return { ...MUSE_TEXT_SPEC, kind, endpoints: [MUSE_TEXT_SPEC.endpoints[0]] };
}

function readPositiveParamMaximum(
	params: ModelParamSpec[],
	key: string,
): number | undefined {
	const maximum = params.find((param) => param.key === key)?.max;
	return typeof maximum === "number" && Number.isFinite(maximum) && maximum > 0
		? maximum
		: undefined;
}

function paramsToVideoOptions(
	params: ModelParamSpec[],
	capabilities: string[],
): ModelCatalogVideoOptions {
	const duration = params.find((p) => p.key === "duration");
	const size = params.find((p) => p.key === "size");
	const resolution = params.find((p) => p.key === "resolution");
	const capabilitySet = new Set(
		capabilities.map((capability) => capability.trim().toLowerCase()).filter(Boolean),
	);
	const supports = (capability: string): true | undefined =>
		capabilitySet.has(capability) ? true : undefined;

	const raw = {
		defaultDurationSeconds:
			typeof duration?.default === "number" ? duration.default : undefined,
		defaultSize: typeof size?.default === "string" ? size.default : undefined,
		defaultResolution:
			typeof resolution?.default === "string" ? resolution.default : undefined,
		durationOptions: duration?.options ?? [],
		sizeOptions: size?.options ?? [],
		resolutionOptions: resolution?.options ?? [],
		orientationOptions: [],
		maxReferenceImages: readPositiveParamMaximum(params, "reference_images"),
		maxReferenceVideos: readPositiveParamMaximum(params, "reference_videos"),
		maxReferenceAudios: readPositiveParamMaximum(params, "reference_audios"),
		maxReferenceMedia: readPositiveParamMaximum(params, "reference_media"),
		supportsMultimodalReferences: supports("multimodal_reference"),
		supportsReferenceImages: supports("reference_images"),
		supportsReferenceVideos: supports("reference_videos"),
		supportsReferenceAudios: supports("reference_audios"),
		supportsFirstLastFrame: supports("first_last_frame"),
		supportsVideoEditing: supports("video_editing"),
		supportsVideoSubjectRemoval: supports("video_subject_removal"),
		supportsVideoSubtitleRemoval: supports("video_subtitle_removal"),
		supportsVideoExtension: supports("video_extension"),
		supportsTimestampPrompt: supports("timestamp_prompt"),
		supportsNativeAudio: supports("native_audio"),
	};

	return ModelCatalogVideoOptionsSchema.parse(raw);
}

// Maps params keys to imageOptions control descriptors consumed by the frontend.
const IMAGE_PARAM_CONTROLS: Record<string, { key: string; binding: string; label: string }> = {
	size:       { key: "aspect_ratio", binding: "aspectRatio", label: "比例" },
	resolution: { key: "resolution",   binding: "resolution",  label: "分辨率" },
};

function paramsToImageOptions(
	params: ModelParamSpec[],
	capabilities: string[],
): ModelCatalogImageOptions {
	const sizeParam = params.find((p) => p.key === "size");
	const resolutionParam = params.find((p) => p.key === "resolution");
	const supportsReferenceImages = capabilities.includes("reference_images") || undefined;

	const controls = (["size", "resolution"] as const)
		.filter((key) => params.some((p) => p.key === key))
		.map((key) => IMAGE_PARAM_CONTROLS[key]);

	const raw = {
		defaultAspectRatio:
			typeof sizeParam?.default === "string" ? sizeParam.default : undefined,
		defaultResolution:
			typeof resolutionParam?.default === "string" ? resolutionParam.default : undefined,
		aspectRatioOptions: (sizeParam?.options ?? []).map((o) => String(o.value)),
		resolutionOptions: (resolutionParam?.options ?? []).map((o) => ({
			...o,
			value: String(o.value),
			label: o.label,
		})),
		controls: controls.length > 0 ? controls : undefined,
		supportsTextToImage: true,
		supportsReferenceImages,
		supportsImageToImage: supportsReferenceImages,
	};

	const parsed = ModelCatalogImageOptionsSchema.safeParse(raw);
	return parsed.success ? parsed.data : ModelCatalogImageOptionsSchema.parse({});
}

function buildMuseModelMeta(spec: MuseModelSpec): MuseModelMeta | null {
	if (spec.params.length === 0) return null;
	const meta: MuseModelMeta = { runtimeParameters: spec.params };
	const capabilities = spec.capabilities.map((capability) => capability.trim().toLowerCase());
	if (spec.kind === "video") {
		meta.videoOptions = paramsToVideoOptions(spec.params, capabilities);
	} else if (spec.kind === "image") {
		meta.imageOptions = paramsToImageOptions(spec.params, capabilities);
		meta.useCases = capabilities.includes("reference_images")
			? ["image_generation", "image_edit", "reference_guided"]
			: ["image_generation"];
	}
	return meta;
}

type SpecCost = { specKey: string; cost: number; enabled: boolean };

// 规格价：优先取「积分定价矩阵」里按规格配置的行；未按规格配置时由单次基础价
// 展开到分辨率/时长组合，供前端展示各规格的积分。
function buildSpecCosts(input: {
	kind: MuseModelKind;
	meta: MuseModelMeta | null;
	unitCost: number | null;
	pricingEnabled: boolean;
	specCreditsBySpecKey?: Map<string, number>;
}): SpecCost[] {
	if (input.specCreditsBySpecKey && input.specCreditsBySpecKey.size > 0) {
		return Array.from(input.specCreditsBySpecKey.entries())
			.filter(([, cost]) => Number.isFinite(cost) && cost > 0)
			.map(([specKey, cost]) => ({
				specKey,
				cost: Math.ceil(cost),
				enabled: input.pricingEnabled,
			}))
			.sort((a, b) => a.specKey.localeCompare(b.specKey));
	}
	const unitCost = input.unitCost;
	if (unitCost === null || unitCost <= 0) return [];

	let specKeys: string[];
	if (input.kind === "video") {
		const parsed = ModelCatalogVideoOptionsSchema.safeParse(input.meta?.videoOptions);
		if (!parsed.success) return [];
		specKeys = parsed.data.resolutionOptions.flatMap((resolution) =>
			parsed.data.durationOptions.map((duration) =>
				`video:${resolution.value.trim().toLowerCase()}:${Math.trunc(Number(duration.value))}s`
			)
		);
	} else if (input.kind === "image") {
		const parsed = ModelCatalogImageOptionsSchema.safeParse(input.meta?.imageOptions);
		if (!parsed.success) return [];
		specKeys = parsed.data.resolutionOptions.map((option) =>
			`image:${(typeof option === "string" ? option : option.value).trim().toLowerCase()}`
		);
	} else {
		return [];
	}
	return Array.from(new Set(specKeys)).map((specKey) => ({
		specKey,
		cost: Math.ceil(unitCost),
		enabled: input.pricingEnabled,
	}));
}

function buildMuseModel(
	item: MusePoolModelListItem,
	pricing: MusePricingSnapshot,
	creditsPerCny: number,
): MuseModelDto {
	const modelName = item.id.trim();
	const requestModelKey = modelName;
	const spec = resolveMuseModelSpec(modelName);
	const modelKey = normalizeBillingModelKey(modelName);
	const enabled = !pricing.disabledModelKeys.has(modelKey);
	const meta = buildMuseModelMeta(spec);
	const unitCost = pricing.creditsByModelKey.get(modelKey) ?? null;
	const specCreditsBySpecKey = new Map<string, number>();
	const prefix = `${modelKey}:`;
	for (const [key, credits] of pricing.specCreditsByModelSpecKey) {
		if (key.startsWith(prefix)) specCreditsBySpecKey.set(key.slice(prefix.length), credits);
	}
	const videoAnalysisPricing = spec.tags.includes(VIDEO_ANALYSIS_CAPABILITY_TAG)
		? resolveVideoAnalysisUpfrontPricing({
				modelKey: requestModelKey,
				creditsPerCny,
			})
		: null;
	return {
		modelName,
		requestModelKey,
		routingAliases: [],
		displayLabel: requestModelKey,
		description: item.description?.trim() || null,
		tags: ["muse", ...spec.tags],
		endpoints: spec.endpoints,
		runtimeEndpoints: enabled ? spec.endpoints : [],
		kind: spec.kind,
		enabled,
		meta,
		...(unitCost !== null
			? {
					pricing: {
						cost: unitCost,
						enabled,
						specCosts: buildSpecCosts({
							kind: spec.kind,
							meta,
							unitCost,
							pricingEnabled: enabled,
							...(specCreditsBySpecKey.size > 0 ? { specCreditsBySpecKey } : {}),
						}),
					},
				}
			: {}),
		...(videoAnalysisPricing ? { videoAnalysisPricing } : {}),
	};
}

export async function listMuseModels(
	env: WorkerEnv,
	options?: {
		enabled?: boolean;
		kind?: MuseModelKind;
		fresh?: boolean;
		pricingSnapshot?: MusePricingSnapshot;
	},
): Promise<MuseModelDto[]> {
	const rows = await fetchMusePoolModels(env, { fresh: options?.fresh === true });
	const pricingSnapshot = options?.pricingSnapshot ?? await getMusePricingSnapshot(env);
	const creditsPerCny = resolveCreditsPerCny(env);
	const mapped = rows.map((row) => buildMuseModel(row, pricingSnapshot, creditsPerCny));
	return mapped.filter((item) =>
		(typeof options?.enabled !== "boolean" || item.enabled === options.enabled) &&
		(!options?.kind || item.kind === options.kind)
	);
}

// A user-selectable model must be enabled locally and have a positive current
// credit price. Management views still use listMuseModels directly so
// administrators can see and repair disabled or unpriced rows.
export function isSelectableMuseModel(
	item: Pick<MuseModelDto, "enabled" | "pricing">,
): boolean {
	if (!item.enabled || !item.pricing || item.pricing.enabled === false) return false;
	return (
		typeof item.pricing.cost === "number" &&
		Number.isFinite(item.pricing.cost) &&
		item.pricing.cost > 0
	);
}

// 只支撑节点动作（画质增强、字幕擦除、抠像）、不出现在生成模型下拉里的目录模型名。
// 仅在目录 HTTP 路由过滤；运行时校验与计费仍通过 listMuseModels 读完整目录。
const NON_SELECTABLE_CATALOG_MODEL_NAMES = new Set<string>([
	"volc-enhance-video",
	"volc-erase-video-subtitle",
	"volc-erase-video-subtitle-pro",
	"volc-matte-greenscreen-video",
]);

export function isNonSelectableCatalogModel(modelName: string): boolean {
	return NON_SELECTABLE_CATALOG_MODEL_NAMES.has(
		String(modelName || "").trim().toLowerCase(),
	);
}

export const MUSE_POOL_READINESS_REASONS = [
	"pool_unconfigured",
	"pool_unreachable",
	"pool_auth_failed",
	"no_account",
	"no_enabled_models",
	"no_executable_models",
] as const;

export type MusePoolReadinessReason = (typeof MUSE_POOL_READINESS_REASONS)[number];

export type MusePoolReadinessDto = {
	ready: boolean;
	reasons: MusePoolReadinessReason[];
	/** 号池已启用账号数；号池未配置或不可达时为 null。 */
	accountCount: number | null;
	/** 号池公布的模型数。 */
	modelCount: number;
	enabledModelCount: number;
	executableModelCount: number;
};

async function readPoolCapacity(env: WorkerEnv, relay: MusePoolRelay) {
	const response = await muse2apiFetch(
		{ env } as never,
		`${relay.baseUrl}/readyz`,
		{
			method: "GET",
			headers: { Authorization: `Bearer ${relay.token}`, Accept: "application/json" },
		},
		{ tag: "muse-pool-readiness" },
	);
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		throw new AppError("Muse 号池就绪状态请求失败", {
			status: 502,
			code: "muse_pool_readiness_request_failed",
			details: { upstreamStatus: response.status },
		});
	}
	const payload = await response.json().catch(() => null) as { accounts?: unknown; idle_image_accounts?: number; idle_video_accounts?: number;
		busy_accounts?: number; queued_tasks?: number } | null;
	const accounts = Number(payload?.accounts);
	if (!Number.isInteger(accounts) || accounts < 0) {
		throw new AppError("Muse 号池就绪状态响应结构无效", {
			status: 502,
			code: "muse_pool_readiness_invalid",
		});
	}
	return { ...payload, accounts };
}

/** 全部账号不可用时不要先占用预排节点。繁忙或已有队列时仍由号池正常调度。 */
export async function checkCanvasMediaCapacity(env: WorkerEnv, kind: "image" | "video") {
	const relay = readMusePoolRelay(env);
	if (!relay) return;
	const capacity = await readPoolCapacity(env, relay);
	const idle = kind === "image" ? capacity.idle_image_accounts : capacity.idle_video_accounts;
	if (capacity.accounts === 0 || (idle === 0 && capacity.busy_accounts === 0 && capacity.queued_tasks === 0)) {
		throw new AppError(`暂无可用的${kind === "image" ? "图片" : "视频"}生成账号，请联系管理员检查登录状态和额度后重试`, {
			status: 409, code: "canvas_media_pool_unavailable", details: { upstreamRequestAttempted: false },
		});
	}
}

export async function getMusePoolReadiness(env: WorkerEnv): Promise<MusePoolReadinessDto> {
	const notReady = (reason: MusePoolReadinessReason): MusePoolReadinessDto => ({
		ready: false,
		reasons: [reason],
		accountCount: null,
		modelCount: 0,
		enabledModelCount: 0,
		executableModelCount: 0,
	});
	const relay = readMusePoolRelay(env);
	if (!relay) return notReady("pool_unconfigured");

	let models: MuseModelDto[];
	let accountCount: number;
	try {
		[models, accountCount] = await Promise.all([
			listMuseModels(env),
			readPoolCapacity(env, relay).then(pool => pool.accounts),
		]);
	} catch (error) {
		return notReady(
			error instanceof AppError && error.code === "muse_pool_upstream_auth"
				? "pool_auth_failed"
				: "pool_unreachable",
		);
	}
	const enabledModelCount = models.filter((model) => model.enabled).length;
	const executableModelCount = models.filter(isSelectableMuseModel).length;
	const reasons: MusePoolReadinessReason[] = [];
	if (accountCount === 0) reasons.push("no_account");
	if (enabledModelCount === 0) reasons.push("no_enabled_models");
	else if (executableModelCount === 0) reasons.push("no_executable_models");
	return {
		ready: reasons.length === 0,
		reasons,
		accountCount,
		modelCount: models.length,
		enabledModelCount,
		executableModelCount,
	};
}

/** 启停号池模型：开关落在 hono 自有的定价行上，未定价的模型按默认价建行。 */
export async function updateMuseModelStatus(
	env: WorkerEnv,
	input: { modelKey: string; enabled: boolean },
): Promise<MuseModelDto> {
	const modelKey = normalizeBillingModelKey(input.modelKey);
	const item = (await fetchMusePoolModels(env, { fresh: true }))
		.find((row) => normalizeBillingModelKey(row.id) === modelKey);
	if (!item) {
		throw new AppError("Muse 号池未发布该模型", {
			status: 404,
			code: "muse_model_not_found",
			details: { modelKey },
		});
	}
	const current = await getModelCreditCost(env.DB, modelKey);
	await upsertModelCreditCost(env.DB, {
		modelKey,
		cost: current?.cost ?? DEFAULT_POOL_MODEL_CREDITS,
		enabled: input.enabled,
		nowIso: new Date().toISOString(),
	});
	return buildMuseModel(
		item,
		await getMusePricingSnapshot(env),
		resolveCreditsPerCny(env),
	);
}
