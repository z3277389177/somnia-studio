/**
 * hono-api 直连 Muse 号池的可选集成测试：用真实的上游请求代码打本机 muse2api。
 * 默认跳过；设置 MUSE2API_E2E 后运行，取值为阶段：
 *   catalog（默认，只读）| chat | image | video
 * 例：MUSE2API_E2E=chat pnpm test:integration:muse-pool
 *
 * 只替换数据库、积分账本与资产托管；号池配置、目录、定价与提交路径均为真实代码。
 * chat / image / video 阶段会消耗号池账号的真实额度，结束后清理本次生成的媒体与任务记录。
 */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("../../httpDebugLog", () => ({
	fetchWithHttpDebugLog: (_c: unknown, url: string, init: RequestInit) => fetch(url, init),
	isHttpDebugLogEnabled: () => false,
	getOrCreateRequestId: () => "muse-pool-e2e",
	getHttpDebugLogBodyLimit: () => 0,
}));

vi.mock("../../platform/node/prisma", () => ({
	getPrismaClient: () => ({
		vendor_api_call_logs: { findMany: async () => [] },
		generated_assets: { findFirst: async () => null, upsert: async () => null },
	}),
}));

vi.mock("../team/team.service", () => ({
	requireSufficientTeamCredits: async () => null,
	settleTeamCreditsOnSuccess: async () => undefined,
	releaseTeamCreditsOnFailure: async () => undefined,
	bindTeamCreditsReservationToTaskId: async () => undefined,
}));

vi.mock("../billing/billing.repo", () => ({
	// 空库：没有 hono 自有定价行，走号池模型的默认名义价。
	listModelCreditCosts: async () => [],
	getModelCreditCost: async () => null,
	upsertModelCreditCost: async () => { throw new Error("集成测试不写库"); },
}));

vi.mock("./task.stored-task-utils", async (importOriginal) => {
	const real = await importOriginal<typeof import("./task.stored-task-utils")>();
	return {
		upsertVendorTaskRefWithWarn: async () => undefined,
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

vi.mock("../asset/asset.publicBase", () => ({ resolvePublicAssetBaseUrl: () => "https://assets.example.invalid" }));
vi.mock("../asset/asset.hosting", () => ({
	// 资产托管不上传：原样返回收到的素材，便于断言号池媒体地址。
	hostTaskAssetsInWorker: async ({ assets }: { assets: unknown[] }) => assets,
	stageTaskAssetsForAsyncHosting: async () => undefined,
}));
vi.mock("./image-reference-hosting", () => ({
	prepareImageReferenceTransport: async ({ urls }: { urls: string[] }) =>
		urls.map((transportUrl) => ({ transportUrl })),
}));
vi.mock("./video-reference-transport", () => ({
	prepareVideoReferenceTransport: async ({ extras }: { extras: Record<string, unknown> }) => extras,
}));
vi.mock("./generation-asset-context", () => ({
	resolveAuthorizedGenerationAssetContext: async () => null,
	readStoredGenerationAssetContext: async () => null,
	attachGenerationAssetContextToTaskResult: (result: unknown) => result,
}));
vi.mock("./vendor-task-refs.repo", () => ({ getVendorTaskRefByTaskId: async () => null }));

import type { AppContext } from "../../types";
import { resolveTeamCreditsCostForTask } from "../billing/billing.service";
import { getMusePoolReadiness, listMuseModels } from "../muse-pool/muse-models.service";
import {
	getMusePoolNode,
	readMusePoolRelay,
	requestMusePool,
} from "../muse-pool/muse-pool.service";
import { fetchMuseTaskResult, runGenericTaskForVendor } from "./task.service";

const stage = String(process.env.MUSE2API_E2E ?? "").trim().toLowerCase() || "catalog";
const integration = describe.skipIf(
	!process.env.MUSE2API_E2E || !process.env.MUSE2API_API_KEY,
);
const log = (...args: unknown[]) => console.info("[muse-pool-e2e]", ...args);
const createdMedia = new Set<string>();
const createdTasks = new Set<string>();

function buildCtx(): AppContext {
	return {
		env: { ...(process.env as Record<string, unknown>), DB: {} },
		get: (_key: string) => undefined,
		set: () => undefined,
		req: { raw: { signal: null } } as never,
	} as unknown as AppContext;
}

function relayOf(ctx: AppContext) {
	const relay = readMusePoolRelay(ctx.env);
	if (!relay) throw new Error("MUSE2API_API_KEY 未配置");
	return relay;
}

function trackMedia(url: string) {
	const match = url.match(/\/v1\/media\/([^/?#]+)/);
	if (match) createdMedia.add(decodeURIComponent(match[1]!));
	return url;
}

async function probeMedia(url: string): Promise<{ status: number; type: string | null; bytes: number }> {
	const response = await fetch(url);
	return {
		status: response.status,
		type: response.headers.get("content-type"),
		bytes: (await response.arrayBuffer()).byteLength,
	};
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterAll(async () => {
	if (!createdMedia.size && !createdTasks.size) return;
	const node = getMusePoolNode(buildCtx().env);
	for (const taskId of createdTasks) {
		await requestMusePool(node, { method: "DELETE", path: `/tasks/${taskId}` }).catch(() => undefined);
	}
	for (const name of createdMedia) {
		await requestMusePool(node, { method: "DELETE", path: `/media/${name}` }).catch(() => undefined);
	}
});

integration(`hono-api 直连 Muse 号池 [${stage}]`, () => {
	it("从号池读取模型目录与就绪状态，并按默认名义价计费", async () => {
		const ctx = buildCtx();
		const relay = relayOf(ctx);
		expect(relay.baseUrl).toBeTruthy();

		const readiness = await getMusePoolReadiness(ctx.env);
		log("readiness", JSON.stringify(readiness));
		expect(readiness.ready).toBe(true);
		expect(readiness.accountCount).toBeGreaterThan(0);

		const models = await listMuseModels(ctx.env, { fresh: true });
		for (const model of models) {
			log("model", model.modelName, model.kind, model.endpoints.join(","), `pricing=${model.pricing?.cost}`);
		}
		expect(models.some((model) => model.kind === "text" && model.enabled)).toBe(true);
		expect(models.some((model) => model.kind === "image")).toBe(true);
		expect(models.some((model) => model.kind === "video")).toBe(true);
		for (const model of models) {
			expect(await resolveTeamCreditsCostForTask(ctx, { taskKind: "chat", modelKey: model.requestModelKey }))
				.toBe(model.pricing?.cost);
		}
	}, 120_000);

	it.skipIf(stage !== "chat")("对话直连号池 /v1/chat/completions", async () => {
		const result = await runGenericTaskForVendor(buildCtx(), "muse-pool-e2e", "muse", {
			kind: "chat",
			prompt: "请用一句话（不超过 30 个字）介绍你自己。",
			extras: { modelKey: "muse-spark" },
		});
		const text = String((result.raw as Record<string, unknown>).text ?? "");
		log("chat", result.status, JSON.stringify(text.slice(0, 120)));
		expect(result.status).toBe("succeeded");
		expect(text.trim().length).toBeGreaterThan(0);
	}, 400_000);

	it.skipIf(stage !== "image")("生图直连号池 /v1/images/generations，并把参考图回传做图生图", async () => {
		const ctx = buildCtx();
		const relay = relayOf(ctx);
		const generated = await runGenericTaskForVendor(ctx, "muse-pool-e2e", "muse", {
			kind: "text_to_image",
			prompt: "一只戴圆框眼镜的橘猫，坐在窗台上看雨，扁平插画风格，柔和色调",
			extras: { modelKey: "muse-image", aspectRatio: "1:1" },
		});
		log("text_to_image", generated.status);
		expect(generated.status).toBe("succeeded");
		const imageUrl = generated.assets[0]!.url;
		expect(imageUrl.startsWith(relay.baseUrl)).toBe(true);
		trackMedia(imageUrl);
		const probe = await probeMedia(imageUrl);
		log("image asset", probe.status, probe.type, probe.bytes);
		expect(probe.status).toBe(200);

		const edited = await runGenericTaskForVendor(ctx, "muse-pool-e2e", "muse", {
			kind: "image_edit",
			prompt: "保持这只猫的形象和姿态不变，把背景换成星空下的屋顶",
			extras: { modelKey: "muse-image-2.0", referenceImages: [imageUrl], aspectRatio: "1:1" },
		});
		log("image_edit", edited.status);
		expect(edited.status).toBe("succeeded");
		trackMedia(edited.assets[0]!.url);
		expect(edited.assets[0]!.url).not.toBe(imageUrl);
		expect((await probeMedia(edited.assets[0]!.url)).status).toBe(200);
	}, 900_000);

	it.skipIf(stage !== "video")("生视频直连号池 /v1/videos，并轮询 GET /v1/videos/{id} 直到成片", async () => {
		const ctx = buildCtx();
		const relay = relayOf(ctx);
		const submitted = await runGenericTaskForVendor(ctx, "muse-pool-e2e", "muse", {
			kind: "text_to_video",
			prompt: "海浪轻拍沙滩，黄昏逆光，镜头缓慢向前推进，电影感",
			extras: { modelKey: "muse-video", durationSeconds: 4, aspectRatio: "16:9" },
		});
		const raw = submitted.raw as Record<string, unknown>;
		const upstreamTaskId = String(raw.upstreamTaskId ?? "");
		log("text_to_video submit", submitted.status, upstreamTaskId);
		expect(["queued", "running", "succeeded"]).toContain(submitted.status);
		expect(upstreamTaskId.length).toBeGreaterThan(0);
		createdTasks.add(upstreamTaskId);

		const deadline = Date.now() + 22 * 60_000;
		let result = submitted;
		while (Date.now() < deadline && result.status !== "succeeded" && result.status !== "failed") {
			await sleep(15_000);
			result = await fetchMuseTaskResult(ctx, "muse-pool-e2e", upstreamTaskId, {
				taskKind: "text_to_video", vendor: "muse", skipAssetHosting: true, timeoutMs: 30_000,
			});
		}
		const response = (result.raw as Record<string, unknown>).response as Record<string, unknown>;
		log("text_to_video result", result.status, String(response?.error ?? ""));
		expect(result.status).toBe("succeeded");
		const videoUrl = result.assets[0]!.url;
		expect(videoUrl.startsWith(relay.baseUrl)).toBe(true);
		trackMedia(videoUrl);
		const probe = await probeMedia(videoUrl);
		log("video asset", probe.status, probe.type, probe.bytes);
		expect(probe.status).toBe(200);
		expect(probe.bytes).toBeGreaterThan(10_000);
	}, 25 * 60_000);
});
