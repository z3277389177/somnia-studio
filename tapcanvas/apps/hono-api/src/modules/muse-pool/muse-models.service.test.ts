import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../middleware/error";
import type { WorkerEnv } from "../../types";

const { fetchWithHttpDebugLog, fetchMusePoolModels, getMusePricingSnapshot, getModelCreditCost, upsertModelCreditCost } =
	vi.hoisted(() => ({
		fetchWithHttpDebugLog: vi.fn(),
		fetchMusePoolModels: vi.fn(),
		getMusePricingSnapshot: vi.fn(),
		getModelCreditCost: vi.fn(),
		upsertModelCreditCost: vi.fn(),
	}));

vi.mock("../../httpDebugLog", () => ({
	fetchWithHttpDebugLog,
	// EXP-84 P0-3.4：muse2apiFetch 委托需同源取 ID——补最小桩
	getOrCreateRequestId: () => "req-test",
}));

vi.mock("./muse-pool.service", async (importOriginal) => ({
	...(await importOriginal<typeof import("./muse-pool.service")>()),
	fetchMusePoolModels,
}));

vi.mock("../billing/muse-pricing", async (importOriginal) => ({
	...(await importOriginal<typeof import("../billing/muse-pricing")>()),
	getMusePricingSnapshot,
}));

vi.mock("../billing/billing.repo", () => ({
	getModelCreditCost,
	upsertModelCreditCost,
}));

import {
	getMusePoolReadiness,
	checkCanvasMediaCapacity,
	isNonSelectableCatalogModel,
	isSelectableMuseModel,
	listMuseModels,
	updateMuseModelStatus,
} from "./muse-models.service";

const env = {
	DB: {},
	JWT_SECRET: "test-secret",
	MUSE2API_BASE_URL: "http://muse-pool.test:18610",
	MUSE2API_API_KEY: "test-token",
} as unknown as WorkerEnv;

const POOL_MODELS = [
	{ id: "muse-spark", description: "Muse Spark —— 文本 / 代码对话" },
	{ id: "muse-image", description: "Muse Image" },
	{ id: "muse-image-2.0", description: "Muse Image 2" },
	{ id: "muse-video", description: "Muse Video" },
	{ id: "muse-video-2.0", description: "Muse Video 2" },
];

function snapshot(input?: {
	credits?: Array<[string, number]>;
	specCredits?: Array<[string, number]>;
	disabled?: string[];
}) {
	// 与真实快照同口径：号池模型未显式定价时补默认价，停用模型不进入基础价。
	const credits = new Map<string, number>(input?.credits ?? POOL_MODELS.map((model) => [model.id, 1] as [string, number]));
	for (const modelKey of input?.disabled ?? []) credits.delete(modelKey);
	return {
		creditsByModelKey: credits,
		specCreditsByModelSpecKey: new Map(input?.specCredits ?? []),
		disabledModelKeys: new Set(input?.disabled ?? []),
	};
}

describe("muse pool model catalog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		fetchMusePoolModels.mockResolvedValue(POOL_MODELS);
		getMusePricingSnapshot.mockResolvedValue(snapshot());
	});

	it("publishes every pool model with the kind and protocol of its registered spec", async () => {
		const result = await listMuseModels(env, { fresh: true });

		expect(fetchMusePoolModels).toHaveBeenCalledWith(env, { fresh: true });
		expect(result.map((model) => [model.modelName, model.kind, model.endpoints])).toEqual([
			["muse-spark", "text", ["openai", "openai-response"]],
			["muse-image", "image", ["image-generation"]],
			["muse-image-2.0", "image", ["image-generation"]],
			["muse-video", "video", ["openai-video"]],
			["muse-video-2.0", "video", ["openai-video"]],
		]);
		expect(result[0]).toMatchObject({
			requestModelKey: "muse-spark",
			displayLabel: "muse-spark",
			description: "Muse Spark —— 文本 / 代码对话",
			tags: ["muse"],
			enabled: true,
			runtimeEndpoints: ["openai", "openai-response"],
			pricing: { cost: 1, enabled: true, specCosts: [] },
		});
	});

	it("projects the registered video spec into duration, size and reference limits", async () => {
		const result = await listMuseModels(env, { kind: "video", fresh: true });

		expect(result).toHaveLength(2);
		const videoOptions = (result[0]?.meta?.videoOptions ?? {}) as Record<string, unknown>;
		expect(videoOptions).toMatchObject({
			defaultDurationSeconds: 6,
			defaultSize: "16:9",
			defaultResolution: "720p",
			maxReferenceImages: 4,
			supportsReferenceImages: true,
			supportsNativeAudio: true,
		});
		expect(videoOptions.durationOptions).toEqual(expect.arrayContaining([
			{ value: 4, label: "4s" },
			{ value: 30, label: "30s" },
		]));
		expect(videoOptions.sizeOptions).toEqual([
			{ value: "21:9", label: "21:9", orientation: "landscape", aspectRatio: "21:9" },
			{ value: "16:9", label: "16:9", orientation: "landscape", aspectRatio: "16:9" },
			{ value: "4:3", label: "4:3", orientation: "landscape", aspectRatio: "4:3" },
			{ value: "1:1", label: "1:1", aspectRatio: "1:1" },
			{ value: "3:4", label: "3:4", orientation: "portrait", aspectRatio: "3:4" },
			{ value: "9:16", label: "9:16", orientation: "portrait", aspectRatio: "9:16" },
		]);
		expect(videoOptions.resolutionOptions).toEqual([{ value: "720p", label: "720P" }]);
		expect(result[0]?.meta?.runtimeParameters).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ key: "duration", type: "enum" }),
				expect.objectContaining({ key: "size", type: "enum" }),
			]),
		);
	});

	it("exposes image aspect ratios and reference-image editing for the image models", async () => {
		const result = await listMuseModels(env, { kind: "image", fresh: true });

		expect(result[0]?.meta?.imageOptions).toMatchObject({
			defaultAspectRatio: "1:1",
			defaultResolution: "1K",
			aspectRatioOptions: ["1:1", "16:9", "9:16", "4:3", "3:4"],
			supportsTextToImage: true,
			supportsReferenceImages: true,
			supportsImageToImage: true,
		});
		expect(result[0]?.meta?.imageOptions?.resolutionOptions).toEqual([{ value: "1K", label: "原图直出 · 约 250 万像素" }]);
		expect(result[0]?.meta?.useCases).toEqual(["image_generation", "image_edit", "reference_guided"]);
	});

	it("filters by enabled state and kind", async () => {
		getMusePricingSnapshot.mockResolvedValue(snapshot({ disabled: ["muse-video"] }));

		const enabled = await listMuseModels(env, { enabled: true });
		const disabled = await listMuseModels(env, { enabled: false });

		expect(enabled.map((model) => model.modelName)).not.toContain("muse-video");
		expect(disabled.map((model) => model.modelName)).toEqual(["muse-video"]);
		expect(await listMuseModels(env, { kind: "audio" })).toEqual([]);
	});

	it("never marks a locally disabled model as executable", async () => {
		getMusePricingSnapshot.mockResolvedValue(snapshot({ disabled: ["muse-image"] }));

		const result = await listMuseModels(env, { fresh: true });
		const image = result.find((model) => model.modelName === "muse-image");

		expect(image).toMatchObject({ enabled: false, runtimeEndpoints: [] });
		expect(image?.pricing).toBeUndefined();
		expect(image ? isSelectableMuseModel(image) : true).toBe(false);
		expect(result.filter(isSelectableMuseModel).map((model) => model.modelName)).toEqual([
			"muse-spark",
			"muse-image-2.0",
			"muse-video",
			"muse-video-2.0",
		]);
	});

	it("expands the base price to every video duration and to the image resolution", async () => {
		getMusePricingSnapshot.mockResolvedValue(
			snapshot({ credits: [["muse-video", 5], ["muse-image", 3]] }),
		);

		const result = await listMuseModels(env, { fresh: true });
		const video = result.find((model) => model.modelName === "muse-video");
		const image = result.find((model) => model.modelName === "muse-image");

		expect(video?.pricing).toEqual({
			cost: 5,
			enabled: true,
			specCosts: expect.arrayContaining([
				{ specKey: "video:720p:4s", cost: 5, enabled: true },
				{ specKey: "video:720p:30s", cost: 5, enabled: true },
			]),
		});
		expect(video?.pricing?.specCosts).toHaveLength(9);
		expect(image?.pricing?.specCosts).toEqual([{ specKey: "image:1k", cost: 3, enabled: true }]);
	});

	it("prefers spec prices configured in the credit matrix over the synthesized ones", async () => {
		getMusePricingSnapshot.mockResolvedValue(snapshot({
			credits: [["muse-video", 5], ["muse-image", 3], ["muse-image-2.0", 3]],
			specCredits: [["muse-video:video:720p:30s", 40], ["muse-image-2.0:image:1k", 9]],
		}));

		const result = await listMuseModels(env, { fresh: true });

		expect(result.find((model) => model.modelName === "muse-video")?.pricing?.specCosts).toEqual([
			{ specKey: "video:720p:30s", cost: 40, enabled: true },
		]);
		expect(result.find((model) => model.modelName === "muse-image")?.pricing?.specCosts).toEqual([
			{ specKey: "image:1k", cost: 3, enabled: true },
		]);
	});

	it("does not invent a price for a model the pricing snapshot leaves unpriced", async () => {
		getMusePricingSnapshot.mockResolvedValue(snapshot());
		fetchMusePoolModels.mockResolvedValue([{ id: "muse-spark" }, { id: "unpriced-model" }]);

		const result = await listMuseModels(env, { fresh: true });
		const unpriced = result.find((model) => model.modelName === "unpriced-model");

		expect(unpriced?.pricing).toBeUndefined();
		expect(unpriced ? isSelectableMuseModel(unpriced) : true).toBe(false);
	});

	it("classifies a newly published pool model by its id without assuming reference support", async () => {
		fetchMusePoolModels.mockResolvedValue([
			{ id: "muse-video-pro" },
			{ id: "muse-image-lite" },
			{ id: "muse-speech" },
			{ id: "muse-other" },
		]);

		const result = await listMuseModels(env, { fresh: true });

		expect(result.map((model) => [model.kind, model.endpoints, model.meta?.videoOptions?.supportsReferenceImages])).toEqual([
			["video", ["openai-video"], undefined],
			["image", ["image-generation"], undefined],
			["audio", ["openai"], undefined],
			["text", ["openai"], undefined],
		]);
	});

	it("keeps explicit video-tool models out of the generation catalog", () => {
		expect(isNonSelectableCatalogModel("volc-enhance-video")).toBe(true);
		expect(isNonSelectableCatalogModel("volc-erase-video-subtitle")).toBe(true);
		expect(isNonSelectableCatalogModel("volc-erase-video-subtitle-pro")).toBe(true);
		expect(isNonSelectableCatalogModel("volc-matte-greenscreen-video")).toBe(true);
		expect(isNonSelectableCatalogModel("wan2.7-videoedit")).toBe(false);
		expect(isNonSelectableCatalogModel("muse-video")).toBe(false);
	});

	it("returns an empty catalog when the pool publishes no models", async () => {
		fetchMusePoolModels.mockResolvedValue([]);

		await expect(listMuseModels(env, { fresh: true })).resolves.toEqual([]);
	});
});

describe("muse pool readiness", () => {
	const readyz = (accounts: number) => new Response(JSON.stringify({ status: "ready", accounts, browser_running: true }), { status: 200 });

	beforeEach(() => {
		vi.clearAllMocks();
		fetchMusePoolModels.mockResolvedValue(POOL_MODELS);
		getMusePricingSnapshot.mockResolvedValue(snapshot());
	});

	it("reports an unconfigured pool without contacting it", async () => {
		const result = await getMusePoolReadiness({ ...env, MUSE2API_API_KEY: "" } as WorkerEnv);

		expect(result).toEqual({
			ready: false,
			reasons: ["pool_unconfigured"],
			accountCount: null,
			modelCount: 0,
			enabledModelCount: 0,
			executableModelCount: 0,
		});
		expect(fetchMusePoolModels).not.toHaveBeenCalled();
		expect(fetchWithHttpDebugLog).not.toHaveBeenCalled();
	});

	it("is ready once the pool has an account and executable models", async () => {
		fetchWithHttpDebugLog.mockImplementation(async () => readyz(2));

		const result = await getMusePoolReadiness(env);

		expect(result).toEqual({
			ready: true,
			reasons: [],
			accountCount: 2,
			modelCount: 5,
			enabledModelCount: 5,
			executableModelCount: 5,
		});
		expect(fetchWithHttpDebugLog).toHaveBeenCalledWith(
			expect.anything(),
			"http://muse-pool.test:18610/readyz",
			expect.objectContaining({ method: "GET" }),
			expect.objectContaining({ tag: "muse-pool-readiness" }),
		);
	});

	it("explains why the pool cannot serve traffic", async () => {
		fetchWithHttpDebugLog.mockImplementation(async () => readyz(0));
		expect((await getMusePoolReadiness(env)).reasons).toEqual(["no_account"]);

		fetchWithHttpDebugLog.mockImplementation(async () => readyz(1));
		getMusePricingSnapshot.mockResolvedValue(
			snapshot({ disabled: ["muse-spark", "muse-image", "muse-image-2.0", "muse-video", "muse-video-2.0"] }),
		);
		const allDisabled = await getMusePoolReadiness(env);
		expect(allDisabled).toMatchObject({ ready: false, reasons: ["no_enabled_models"], enabledModelCount: 0 });

		fetchMusePoolModels.mockResolvedValue([{ id: "muse-video" }]);
		getMusePricingSnapshot.mockResolvedValue(snapshot({ credits: [] }));
		const unpriced = await getMusePoolReadiness(env);
		expect(unpriced).toMatchObject({ ready: false, reasons: ["no_executable_models"], executableModelCount: 0 });
	});

	it("reports an unreachable pool and a rejected key as distinct reasons", async () => {
		fetchWithHttpDebugLog.mockRejectedValue(new TypeError("fetch failed"));
		expect(await getMusePoolReadiness(env)).toMatchObject({
			ready: false,
			reasons: ["pool_unreachable"],
			accountCount: null,
		});

		vi.clearAllMocks();
		fetchMusePoolModels.mockResolvedValue(POOL_MODELS);
		fetchWithHttpDebugLog.mockImplementation(async () => readyz(1));
		const authError = new AppError("unauthorized", { status: 502, code: "muse_pool_upstream_auth" });
		getMusePricingSnapshot.mockRejectedValue(authError);
		expect(await getMusePoolReadiness(env)).toMatchObject({ ready: false, reasons: ["pool_auth_failed"] });
	});
});

describe("updateMuseModelStatus", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		fetchMusePoolModels.mockResolvedValue(POOL_MODELS);
		getMusePricingSnapshot.mockResolvedValue(snapshot());
	});

	it("refuses a model the pool does not publish", async () => {
		await expect(updateMuseModelStatus(env, { modelKey: "gpt-image-2", enabled: false })).rejects.toMatchObject({
			status: 404,
			code: "muse_model_not_found",
		});
		expect(upsertModelCreditCost).not.toHaveBeenCalled();
	});

	it("disables a model by writing its credit row and keeps an existing price", async () => {
		getModelCreditCost.mockResolvedValue({ model_key: "muse-video", spec_key: "", cost: 30, enabled: 1 });
		getMusePricingSnapshot.mockResolvedValue(snapshot({ disabled: ["muse-video"] }));

		const result = await updateMuseModelStatus(env, { modelKey: "muse-video", enabled: false });

		expect(upsertModelCreditCost).toHaveBeenCalledWith(env.DB, expect.objectContaining({
			modelKey: "muse-video",
			cost: 30,
			enabled: false,
		}));
		expect(result).toMatchObject({ enabled: false, runtimeEndpoints: [] });
	});

	it("enables an unpriced model at the default price", async () => {
		getModelCreditCost.mockResolvedValue(null);

		const result = await updateMuseModelStatus(env, { modelKey: "muse-image", enabled: true });

		expect(upsertModelCreditCost).toHaveBeenCalledWith(env.DB, expect.objectContaining({
			modelKey: "muse-image",
			cost: 1,
			enabled: true,
		}));
		expect(result).toMatchObject({ enabled: true, pricing: { cost: 1, enabled: true } });
	});
});

it("无健康账号时保留未提交节点，排队或繁忙时仍允许正常调度", async () => {
	const status = { accounts: 1, idle_image_accounts: 1, idle_video_accounts: 0, queued_tasks: 0, busy_accounts: 0 };
	const reply = (changes = {}) => fetchWithHttpDebugLog.mockResolvedValueOnce(new Response(JSON.stringify({ ...status, ...changes })));
	reply();
	await expect(checkCanvasMediaCapacity(env, "video")).rejects.toMatchObject({ code: "canvas_media_pool_unavailable" });
	reply();
	await expect(checkCanvasMediaCapacity(env, "image")).resolves.toBeUndefined();
	for (const patch of [{ busy_accounts: 1 }, { queued_tasks: 1 }, { idle_video_accounts: 1 }]) {
		reply(patch);
		await expect(checkCanvasMediaCapacity(env, "video")).resolves.toBeUndefined();
	}
});
