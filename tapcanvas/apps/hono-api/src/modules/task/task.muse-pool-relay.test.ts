/**
 * task.muse-pool-relay.test.ts
 *
 * hono-api 直连 Muse 号池的提交路径：请求地址、鉴权头、按号池官方字段构造的请求体，
 * 以及号池相对媒体地址的补全。Mock 脚手架与 task.muse-enhance.test.ts 同款。
 */

import { describe, expect, it, vi, beforeEach } from "vitest";

const { mockFetchWithHttpDebugLog, mockListMuseModels, mockHostTaskAssets, mockUpsertVendorTaskRefWithWarn, mockGetVendorTaskRefByTaskId } = vi.hoisted(() => ({
	mockFetchWithHttpDebugLog: vi.fn(),
	mockListMuseModels: vi.fn(),
	mockHostTaskAssets: vi.fn(),
	mockUpsertVendorTaskRefWithWarn: vi.fn(),
	mockGetVendorTaskRefByTaskId: vi.fn(),
}));

vi.mock("../../httpDebugLog", () => ({
	fetchWithHttpDebugLog: (...args: unknown[]) => mockFetchWithHttpDebugLog(...args),
	isHttpDebugLogEnabled: () => false,
	getOrCreateRequestId: () => "req-test",
	getHttpDebugLogBodyLimit: () => 0,
}));

vi.mock("../../platform/node/prisma", () => ({
	getPrismaClient: () => ({
		vendor_api_call_logs: { findMany: async () => [] },
		generated_assets: { findFirst: async () => null, upsert: async () => null },
	}),
}));

vi.mock("../muse-pool/muse-models.service", () => ({
	isSelectableMuseModel: () => true,
	listMuseModels: mockListMuseModels,
}));

vi.mock("../team/team.service", () => ({
	requireSufficientTeamCredits: async () => ({ teamId: "team-1", reservationTaskId: "reservation-1", amount: 1, taskKind: "text_to_image" }),
	settleTeamCreditsOnSuccess: async () => undefined,
	releaseTeamCreditsOnFailure: async () => undefined,
	bindTeamCreditsReservationToTaskId: async () => undefined,
}));

vi.mock("../billing/billing.service", () => ({
	resolveTeamCreditsCostForTask: async () => 0,
}));

vi.mock("../billing/billing.models", () => ({
	normalizeBillingModelKey: (key: string) => key,
}));

vi.mock("./task.stored-task-utils", async (importOriginal) => {
	const real = await importOriginal<typeof import("./task.stored-task-utils")>();
	return {
		upsertVendorTaskRefWithWarn: (...args: unknown[]) => mockUpsertVendorTaskRefWithWarn(...args),
		upsertStoredTaskRefSafely: async () => undefined,
		bindTeamCreditsReservationToTaskId: async () => undefined,
		persistStoredTaskResult: async () => undefined,
		buildStoredQueuedTaskResult: () => ({ id: "q1", kind: "text_to_video", status: "queued", assets: [], raw: {} }),
		buildStoredRunningTaskResult: () => ({ id: "r1", kind: "text_to_video", status: "running", assets: [], raw: {} }),
		buildStoredFailedTaskResult: () => ({ id: "f1", kind: "text_to_video", status: "failed", assets: [], raw: {} }),
		resolveStoredTaskId: () => "stored-1",
		resolveStoredTaskRefKind: real.resolveStoredTaskRefKind,
		resolveImageVendorApiKeyMissingMessage: () => null,
	};
});

vi.mock("./task.vendor-call-utils", () => ({
	recordVendorCallPayloads: async () => undefined,
	recordVendorCallForTaskResult: async () => undefined,
	upsertVendorCallLogPayloads: () => undefined,
	upsertVendorCallLogFinal: () => undefined,
}));

vi.mock("../../trace", () => ({ setTraceStage: () => undefined }));
vi.mock("./task.progress", async (importOriginal) => ({
	...(await importOriginal<typeof import("./task.progress")>()),
	emitTaskProgress: () => undefined,
}));
vi.mock("../asset/asset.publicBase", () => ({ resolvePublicAssetBaseUrl: () => "https://assets.example.com" }));
vi.mock("../asset/asset.hosting", () => ({
	hostTaskAssetsInWorker: mockHostTaskAssets,
	stageTaskAssetsForAsyncHosting: async () => undefined,
}));
vi.mock("./image-reference-hosting", () => ({
	prepareImageReferenceTransport: async ({ urls }: { urls: string[] }) =>
		urls.map((transportUrl) => ({ transportUrl })),
}));
vi.mock("./video-reference-transport", () => ({
	prepareVideoReferenceTransport: async ({ extras }: { extras: Record<string, unknown> }) => extras,
}));

vi.mock("./task.billing", () => ({
	attachBillingSpecKeyToRaw: (r: unknown) => r,
	extractBillingSpecKeyFromTaskRequest: () => null,
	attachBillingSpecKeyToTaskResult: (r: unknown) => r,
	buildImageBillingSpecKey: () => null,
	isRichOfficialImageBillingSpecKey: () => false,
}));

vi.mock("./task.polling-core", () => ({
	readRoutingTaskKind: () => null,
	readProxyDisabled: () => false,
	isPublicApiRequest: () => false,
}));

vi.mock("../model/model.repo", () => ({
	getProvidersByVendorKey: async () => [],
	getActiveTokensByVendorKey: async () => [],
}));

vi.mock("./task-result.repo", () => ({ getTaskResultByTaskId: async () => null }));
vi.mock("./vendor-task-refs.repo", () => ({ getVendorTaskRefByTaskId: mockGetVendorTaskRefByTaskId }));
vi.mock("./generation-asset-context", () => ({
	resolveAuthorizedGenerationAssetContext: async () => null,
	readStoredGenerationAssetContext: async () => null,
	attachGenerationAssetContextToTaskResult: (result: unknown) => result,
}));

import { extractMuseVideoAssets, fetchMuseImageTaskResult, fetchMuseTaskResult, runGenericTaskForVendor } from "./task.service";
import type { AppContext } from "../../types";

const POOL_BASE = "http://muse-pool.internal:18610";

const POOL_MODELS = [
	{ modelName: "muse-spark", requestModelKey: "muse-spark", routingAliases: [], displayLabel: "muse-spark", kind: "text", enabled: true },
	{
		modelName: "muse-image", requestModelKey: "muse-image", routingAliases: [], displayLabel: "muse-image", kind: "image", enabled: true,
		meta: { imageOptions: { defaultAspectRatio: "1:1", aspectRatioOptions: ["1:1", "16:9"], resolutionOptions: [{ value: "1K", label: "默认原图" }] } },
	},
	{
		modelName: "muse-video", requestModelKey: "muse-video", routingAliases: [], displayLabel: "muse-video", kind: "video", enabled: true,
		meta: { videoOptions: { defaultDurationSeconds: 6, durationOptions: [{ value: 4, label: "4s" }], sizeOptions: [], resolutionOptions: [{ value: "720p", label: "720P" }] } },
	},
];

function buildCtx(): AppContext {
	return {
		env: {
			MUSE2API_BASE_URL: POOL_BASE,
			MUSE2API_API_KEY: "pool-secret",
			DB: {} as never,
		},
		get: (_key: string) => undefined,
		set: () => undefined,
		req: { raw: { signal: null } } as never,
	} as unknown as AppContext;
}

function mockJsonResponse(body: unknown) {
	return {
		ok: true,
		status: 200,
		headers: { get: () => "application/json" },
		json: async () => body,
		text: async () => JSON.stringify(body),
	};
}

function firstUpstreamCall() {
	expect(mockFetchWithHttpDebugLog).toHaveBeenCalled();
	const [ctx, url, init] = mockFetchWithHttpDebugLog.mock.calls[0] as [unknown, string, RequestInit & { headers: Record<string, string> }];
	return { ctx, url, init, body: (init.body === undefined ? {} : JSON.parse(String(init.body))) as Record<string, any> };
}

beforeEach(() => {
	vi.clearAllMocks();
	mockGetVendorTaskRefByTaskId.mockResolvedValue(null);
	mockListMuseModels.mockResolvedValue(POOL_MODELS);
	mockHostTaskAssets.mockImplementation(async ({ assets }: { assets: Array<{ type: string; url: string; thumbnailUrl: string | null }> }) =>
		assets.map((asset) => ({ ...asset, url: `https://assets.example.com/${asset.url.replace(/.*\//, "")}` })));
	mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({}));
});

describe("Muse 号池视频提交", () => {
	it("提交到号池 /v1/videos，携带号池密钥，并按官方字段给出时长与画幅", async () => {
		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			id: "video-task-1", task_id: "video-task-1", object: "video.task", status: "queued", progress: 10,
		}));

		const result = await runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "text_to_video",
			prompt: "海边日落的慢镜头",
			extras: { modelKey: "muse-video", durationSeconds: 4, aspectRatio: "9:16", persistAssets: false },
		});

		const { ctx, url, init, body } = firstUpstreamCall();
		expect(ctx).toBeTruthy();
		expect(url).toBe(`${POOL_BASE}/v1/videos`);
		expect(init.method).toBe("POST");
		expect(init.headers.Authorization).toBe("Bearer pool-secret");
		expect(body).toMatchObject({
			model: "muse-video",
			prompt: "海边日落的慢镜头",
			duration: 4,
			aspect_ratio: "9:16",
		});
		expect(body).not.toHaveProperty("response_format");
		expect(body.metadata).not.toHaveProperty("content");
		expect(result.id).toBe("video-task-1");
		expect(result.status).toBe("queued");
		expect(result.raw).toMatchObject({ provider: "muse_pool", vendor: "muse", upstreamTaskId: "video-task-1" });
	});

	it("不带 forceTaskId 提交视频时仍把号池任务号写入 vendor_task_refs.pid", async () => {
		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			id: "video-task-pid", task_id: "video-task-pid", object: "video.task", status: "queued", progress: 10,
		}));

		const result = await runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "text_to_video",
			prompt: "海边日落",
			extras: { modelKey: "muse-video", durationSeconds: 6, persistAssets: false },
		});

		expect(result.id).toBe("video-task-pid");
		expect(mockUpsertVendorTaskRefWithWarn).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
			userId: "u1",
			kind: "video",
			taskId: "video-task-pid",
			pid: "video-task-pid",
		}));
	});

	it("图生视频把全部参考图放进 images（首帧置首），续写源视频放进 videos", async () => {
		await runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "image_to_video",
			prompt: "镜头缓慢推进",
			extras: {
				modelKey: "muse-video",
				persistAssets: false,
				referenceImages: ["https://cdn.example.com/b.png", "https://cdn.example.com/a.png"],
				firstFrameUrl: "https://cdn.example.com/a.png",
				upstreamVideoUrl: "https://cdn.example.com/prev.mp4",
				prevTaskId: "video-task-0",
			},
		});

		const { body } = firstUpstreamCall();
		expect(body.images).toEqual(["https://cdn.example.com/a.png", "https://cdn.example.com/b.png"]);
		expect(body.videos).toEqual(["https://cdn.example.com/prev.mp4"]);
		expect(body.metadata).toMatchObject({ taskKind: "image_to_video", vendor: "muse", prevTaskId: "video-task-0" });
	});

	it("轮询号池 /v1/videos/{id} 并把相对媒体地址补全为号池绝对地址", async () => {
		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			id: "video-task-1", status: "completed", progress: 100,
			url: "/v1/media/clip.mp4", video: { url: "/v1/media/clip.mp4" }, result: { url: "/v1/media/clip.mp4", filename: "clip.mp4" },
		}));

		const result = await fetchMuseTaskResult(buildCtx(), "u1", "video-task-1", {
			taskKind: "text_to_video", vendor: "muse", skipAssetHosting: true,
		});

		const { url, init } = firstUpstreamCall();
		expect(url).toBe(`${POOL_BASE}/v1/videos/video-task-1`);
		expect(init.method).toBe("GET");
		expect(init.headers.Authorization).toBe("Bearer pool-secret");
		expect(result.status).toBe("succeeded");
		expect(result.assets).toEqual([{ type: "video", url: `${POOL_BASE}/v1/media/clip.mp4`, thumbnailUrl: null }]);
	});

	it("视频任务失败时如实返回 failed", async () => {
		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			id: "video-task-2", status: "failed", error: "额度受限",
		}));

		const result = await fetchMuseTaskResult(buildCtx(), "u1", "video-task-2", { skipAssetHosting: true });

		expect(result.status).toBe("failed");
		expect(extractMuseVideoAssets({ url: "/v1/media/x.mp4" }, (url) => `${POOL_BASE}${url}`))
			.toEqual([{ type: "video", url: `${POOL_BASE}/v1/media/x.mp4`, thumbnailUrl: null }]);
	});
});

describe("Muse 号池图片与对话提交", () => {
	it("文生图提交到 /v1/images/generations，并把号池相对地址交给资产托管", async () => {
		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			created: 1_700_000_000,
			data: [{ revised_prompt: "一只猫", url: "/v1/media/cat.png", size: "1:1", kind: "png", bytes: 1024 }],
		}));

		const result = await runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "text_to_image",
			prompt: "一只猫",
			extras: { modelKey: "muse-image", persistAssets: false },
		});

		const { url, init, body } = firstUpstreamCall();
		expect(url).toBe(`${POOL_BASE}/v1/images/generations`);
		expect(init.headers.Authorization).toBe("Bearer pool-secret");
		expect(body).toMatchObject({ model: "muse-image", prompt: "一只猫", n: 1, response_format: "url", size: "1:1" });
		expect(mockHostTaskAssets.mock.calls[0]![0].assets).toEqual([
			{ type: "image", url: `${POOL_BASE}/v1/media/cat.png`, thumbnailUrl: null },
		]);
		expect(result.assets).toEqual([{ type: "image", url: "https://assets.example.com/cat.png", thumbnailUrl: null }]);
	});

	it("开启异步中转时生图提交到 /v1/images/tasks，记录 pid 并返回排队进度", async () => {
		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			id: "pool-img-1", task_id: "pool-img-1", object: "image.task", status: "queued", progress: 0, created_at: 1_700_000_000,
		}));

		const result = await runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "text_to_image",
			prompt: "一只猫",
			extras: { modelKey: "muse-image", persistAssets: false },
		}, { forceTaskId: "job-task-1" });

		const { url, init, body } = firstUpstreamCall();
		expect(url).toBe(`${POOL_BASE}/v1/images/tasks`);
		expect(init.headers["Idempotency-Key"]).toBe("reservation-1");
		expect(body).toMatchObject({ model: "muse-image", prompt: "一只猫", n: 1, response_format: "url", size: "1:1" });
		expect(result.id).toBe("job-task-1");
		expect(result.status).toBe("queued");
		expect(result.progress).toMatchObject({ stage: "queued", progress: 5, statusText: "排队中" });
		expect(mockUpsertVendorTaskRefWithWarn).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
			kind: "image", taskId: "job-task-1", pid: "pool-img-1",
		}));
	});

	it("异步中转查询 /v1/images/tasks/{id} 并映射进度与成图", async () => {
		mockGetVendorTaskRefByTaskId.mockResolvedValue({ vendor: "muse", pid: "pool-img-1" });
		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			id: "pool-img-1", status: "processing", progress: 40, created_at: 1_700_000_000,
		}));
		const running = await fetchMuseImageTaskResult(buildCtx(), "u1", "job-task-1", {
			taskKind: "text_to_image", skipAssetHosting: true,
		});
		const { url, init } = firstUpstreamCall();
		expect(url).toBe(`${POOL_BASE}/v1/images/tasks/pool-img-1`);
		expect(init.method).toBe("GET");
		expect(running.status).toBe("running");
		expect(running.progress).toMatchObject({ stage: "generating", progress: 40, statusText: "正在绘制" });

		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			id: "pool-img-1", status: "completed", progress: 100,
			data: [{ url: "/v1/media/cat.png", kind: "png", bytes: 1024 }],
		}));
		const done = await fetchMuseImageTaskResult(buildCtx(), "u1", "job-task-1", {
			taskKind: "text_to_image", skipAssetHosting: true,
		});
		expect(done.status).toBe("succeeded");
		expect(done.assets).toEqual([{ type: "image", url: `${POOL_BASE}/v1/media/cat.png`, thumbnailUrl: null }]);
	});

	it("号池重启导致生图任务 404 时保留 404 状态供上层失败结算", async () => {
		mockFetchWithHttpDebugLog.mockImplementation(async () => ({
			ok: false,
			status: 404,
			headers: { get: () => "application/json" },
			json: async () => ({ detail: "image task 不存在" }),
			text: async () => JSON.stringify({ detail: "image task 不存在" }),
		}));

		await expect(fetchMuseImageTaskResult(buildCtx(), "u1", "job-task-1", {
			taskKind: "text_to_image", skipAssetHosting: true,
		})).rejects.toMatchObject({ status: 404 });
	});

	it("参考图编辑把参考图作为 images 提交", async () => {
		await runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "image_edit",
			prompt: "把背景换成海边",
			extras: {
				modelKey: "muse-image",
				persistAssets: false,
				referenceImages: ["https://cdn.example.com/base.png"],
			},
		});

		const { url, body } = firstUpstreamCall();
		expect(url).toBe(`${POOL_BASE}/v1/images/generations`);
		expect(body.images).toEqual([{ image_url: "https://cdn.example.com/base.png" }]);
	});

	it("号池不支持蒙版编辑，提交前显式拒绝", async () => {
		await expect(runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "image_edit",
			prompt: "只改蒙版区域",
			extras: {
				modelKey: "muse-image",
				referenceImages: ["https://cdn.example.com/base.png"],
				maskUrl: "https://cdn.example.com/mask.png",
			},
		})).rejects.toMatchObject({ status: 400, code: "muse_pool_image_operation_unsupported" });
		expect(mockFetchWithHttpDebugLog).not.toHaveBeenCalled();
	});

	it("像素级抠图依赖号池不具备的通道，显式拒绝", async () => {
		await expect(runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "image_remove_bg",
			prompt: "",
			extras: { referenceImages: ["https://cdn.example.com/base.png"] },
		})).rejects.toMatchObject({ status: 400, code: "remove_bg_unsupported" });
		expect(mockFetchWithHttpDebugLog).not.toHaveBeenCalled();
	});

	it("对话提交到 /v1/chat/completions 并取回号池回复文本", async () => {
		mockFetchWithHttpDebugLog.mockImplementation(async () => mockJsonResponse({
			id: "chatcmpl-1",
			object: "chat.completion",
			choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "你好，我是 Muse。" } }],
		}));

		const result = await runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "chat",
			prompt: "你好",
			extras: { modelKey: "muse-spark", persistAssets: false },
		});

		const { url, init, body } = firstUpstreamCall();
		expect(url).toBe(`${POOL_BASE}/v1/chat/completions`);
		expect(init.headers.Authorization).toBe("Bearer pool-secret");
		expect(body).toMatchObject({ model: "muse-spark", stream: false });
		expect(body.messages).toEqual([
			{ role: "system", content: "请用中文回答。" },
			{ role: "user", content: "你好" },
		]);
		expect(result.status).toBe("succeeded");
		expect((result.raw as Record<string, unknown>).text).toBe("你好，我是 Muse。");
	});

	it("目录外的模型在提交前被拒绝", async () => {
		await expect(runGenericTaskForVendor(buildCtx(), "u1", "any", {
			kind: "text_to_image",
			prompt: "x",
			extras: { modelKey: "gpt-image-2" },
		})).rejects.toMatchObject({ status: 400, code: "muse_pool_model_disabled" });
		expect(mockFetchWithHttpDebugLog).not.toHaveBeenCalled();
	});

	it("号池未配置密钥时在任何上游请求前失败", async () => {
		const ctx = buildCtx();
		(ctx.env as Record<string, unknown>).MUSE2API_API_KEY = "";

		await expect(runGenericTaskForVendor(ctx, "u1", "any", {
			kind: "chat",
			prompt: "你好",
			extras: { modelKey: "muse-spark" },
		})).rejects.toMatchObject({ status: 500, code: "muse_pool_not_configured" });
		expect(mockFetchWithHttpDebugLog).not.toHaveBeenCalled();
	});
});
