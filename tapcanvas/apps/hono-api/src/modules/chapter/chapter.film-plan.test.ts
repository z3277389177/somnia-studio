import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext, AppEnv } from "../../types";

const state = vi.hoisted(() => ({
	setChapterFilmSpec: vi.fn(),
	previewChapterFilmPlan: vi.fn(),
	freezeWorkflowVideoPlanAtAdmission: vi.fn(),
	listEquippedWorkflowCapabilities: vi.fn(),
	resolveTeamCreditsCostForTask: vi.fn(),
	chapterRow: { id: "ch-1", project_id: "proj-1", owner_id: "user-1", film_spec: null as string | null },
}));

vi.mock("../../middleware/auth", () => ({
	authMiddleware: async (c: AppContext, next: () => Promise<void>) => {
		c.set("userId", "user-1");
		await next();
	},
}));
vi.mock("../task/video-orchestrator.authoring.repo", () => ({
	parseStoredChapterFilmSpec: (raw: string | null) => (raw ? JSON.parse(raw) : null),
	setChapterFilmSpec: state.setChapterFilmSpec,
}));
vi.mock("./chapter.film-plan", async (importOriginal) => ({
	...(await importOriginal<typeof import("./chapter.film-plan")>()),
	previewChapterFilmPlan: state.previewChapterFilmPlan,
}));
vi.mock("../task/workflow-video-plan-admission", () => ({
	freezeWorkflowVideoPlanAtAdmission: state.freezeWorkflowVideoPlanAtAdmission,
}));
vi.mock("../agents/capability-bay.service", () => ({
	listEquippedWorkflowCapabilities: state.listEquippedWorkflowCapabilities,
}));
vi.mock("../billing/billing.service", () => ({
	resolveTeamCreditsCostForTask: state.resolveTeamCreditsCostForTask,
}));
vi.mock("../task/agents-tool-bridge.billing-scope", () => ({
	resolveProjectBillingTeamId: vi.fn(async () => "personal"),
}));
vi.mock("../task/video-run.status-snapshot", () => ({ buildChapterVideoRunStatusSnapshot: vi.fn() }));
vi.mock("../team/team.service", () => ({ isAdminRequest: () => false }));
vi.mock("./chapter.service", () => ({
	createChapterShotForUser: vi.fn(),
	deleteChapterForUser: vi.fn(),
	getChapterForUser: vi.fn(),
	getChapterWorkbenchForUser: vi.fn(),
	updateChapterForUser: vi.fn(),
}));
vi.mock("./chapter.canvas-flow.service", () => ({
	getChapterCanvasFlow: vi.fn(),
	putChapterCanvasFlow: vi.fn(),
	CanvasFlowNotFoundError: class extends Error {},
	CanvasFlowRevisionConflictError: class extends Error {},
}));
vi.mock("./canvas-sse.manager", () => ({ subscribeToChapter: vi.fn(), broadcastPatch: vi.fn() }));

import { honoErrorHandler } from "../../middleware/error";
import { chapterRouter } from "./chapter.routes";

// 路由测试里 previewChapterFilmPlan 被 mock；纯函数单测用真实实现（其下游依赖仍走上面的 vi.mock）。
const {
	parseChapterFilmPlanPreviewRequest,
	previewChapterFilmPlan,
	splitClipDurationsIntoSegments,
} = await vi.importActual<typeof import("./chapter.film-plan")>("./chapter.film-plan");

const OPTIONS = Array.from({ length: 12 }, (_, index) => index + 4);

function createApp(): Hono<AppEnv> {
	const app = new Hono<AppEnv>();
	app.onError(honoErrorHandler);
	app.route("/chapters", chapterRouter);
	return app;
}

function env() {
	return {
		DB: {
			chapters: {
				findFirst: vi.fn(async () => state.chapterRow),
			},
		},
	} as never;
}

describe("splitClipDurationsIntoSegments · 纯拆段", () => {
	it("不超限时只有一段且原样返回", () => {
		expect(splitClipDurationsIntoSegments([15, 15, 15], 64)).toEqual([[15, 15, 15]]);
	});

	it("超限时段数最少且各段 clip 数尽量均衡，总和守恒", () => {
		const clips = Array.from({ length: 130 }, () => 15);
		const segments = splitClipDurationsIntoSegments(clips, 64);
		expect(segments.map((segment) => segment.length)).toEqual([44, 44, 42]);
		expect(segments.flat()).toEqual(clips);
		expect(splitClipDurationsIntoSegments(Array.from({ length: 65 }, () => 15), 64).map((segment) => segment.length)).toEqual([33, 32]);
	});
});

describe("previewChapterFilmPlan · 超限分段预览（T21）", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		state.listEquippedWorkflowCapabilities.mockResolvedValue([]);
		state.resolveTeamCreditsCostForTask.mockImplementation(async (_c: unknown, input: { specKey?: string }) => (
			String(input.specKey).endsWith(":15s") ? 12 : 8
		));
	});

	it("目标时长需要超过 64 个镜头时给出多段方案、逐段预计积分与稳定 planHash，且 creditsChargedSoFar=0", async () => {
		state.freezeWorkflowVideoPlanAtAdmission.mockResolvedValue({
			triggerPayload: { videoResolution: "1080p" },
			durationPlan: { modelKey: "seedance-2.0", durationOptions: OPTIONS, maxDurationSeconds: 15, targetDurationSeconds: 1950 },
		});
		const preview = await previewChapterFilmPlan({
			c: { env: { DB: {} }, set: vi.fn() } as never,
			userId: "user-1",
			projectId: "proj-1",
			request: { deliveryScope: "opening_duration", targetDurationSeconds: 1950 },
		});
		expect(preview.overflow).toBe(true);
		expect(preview.totalClips).toBe(130);
		expect(preview.segments.map((segment) => [segment.index, segment.targetDurationSeconds, segment.clipCount])).toEqual([
			[1, 660, 44],
			[2, 660, 44],
			[3, 630, 42],
		]);
		expect(preview.segments[0]?.estimatedCredits).toBe(44 * 12);
		expect(preview.totalEstimatedCredits).toBe(130 * 12);
		expect(preview.creditsChargedSoFar).toBe(0);
		const again = await previewChapterFilmPlan({
			c: { env: { DB: {} }, set: vi.fn() } as never,
			userId: "user-1",
			projectId: "proj-1",
			request: { deliveryScope: "opening_duration", targetDurationSeconds: 1950 },
		});
		expect(again.planHash).toBe(preview.planHash);
		expect(state.setChapterFilmSpec).not.toHaveBeenCalled();
	});

	it("未超限时 overflow=false 且只有一段；没有分辨率时不臆造积分", async () => {
		state.freezeWorkflowVideoPlanAtAdmission.mockResolvedValue({
			triggerPayload: {},
			durationPlan: { modelKey: "seedance-2.0", durationOptions: OPTIONS, maxDurationSeconds: 15, targetDurationSeconds: 60 },
		});
		const preview = await previewChapterFilmPlan({
			c: { env: { DB: {} }, set: vi.fn() } as never,
			userId: "user-1",
			projectId: null,
			request: { deliveryScope: "opening_duration", targetDurationSeconds: 60, shotDurationStrategy: "uniform" },
		});
		expect(preview.overflow).toBe(false);
		expect(preview.segments).toHaveLength(1);
		expect(preview.segments[0]?.clipDurations).toEqual([10, 10, 10, 10, 10, 10]);
		expect(preview.totalEstimatedCredits).toBeNull();
	});

	it("预览请求校验：仅限开头片段、必须正整数秒、自定义策略必须带秒数", () => {
		expect(() => parseChapterFilmPlanPreviewRequest({ deliveryScope: "full_chapter" })).toThrow(/仅适用于「开头片段」/);
		expect(() => parseChapterFilmPlanPreviewRequest({ deliveryScope: "opening_duration", targetDurationSeconds: 0 })).toThrow(/正整数秒/);
		expect(() => parseChapterFilmPlanPreviewRequest({ deliveryScope: "opening_duration", targetDurationSeconds: 60, shotDurationStrategy: "custom" }))
			.toThrow(/必须填写每镜秒数|正整数秒数/);
	});
});

describe("PUT /chapters/:id/film-spec · 超限未确认拒绝、确认后冻结、幂等", () => {
	const overflowPlan = {
		protocolVersion: "1",
		planHash: "plan-overflow",
		overflow: true,
		singlePlanMaxClips: 64,
		totalClips: 130,
		videoModelKey: "seedance-2.0",
		resolution: "1080p",
		durationOptions: OPTIONS,
		segments: [
			{ index: 1, targetDurationSeconds: 660, clipDurations: Array.from({ length: 44 }, () => 15), clipCount: 44, estimatedCredits: 528 },
			{ index: 2, targetDurationSeconds: 660, clipDurations: Array.from({ length: 44 }, () => 15), clipCount: 44, estimatedCredits: 528 },
			{ index: 3, targetDurationSeconds: 630, clipDurations: Array.from({ length: 42 }, () => 15), clipCount: 42, estimatedCredits: 504 },
		],
		totalEstimatedCredits: 1560,
		creditsChargedSoFar: 0,
	};

	beforeEach(() => {
		vi.clearAllMocks();
		state.chapterRow = { id: "ch-1", project_id: "proj-1", owner_id: "user-1", film_spec: null };
		state.setChapterFilmSpec.mockResolvedValue(true);
	});

	it("超限且未确认 → 409 附分段方案，不写库、不扣费", async () => {
		state.previewChapterFilmPlan.mockResolvedValue(overflowPlan);
		const response = await createApp().request("/chapters/ch-1/film-spec", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ deliveryScope: "opening_duration", targetDurationSeconds: 1950, filmMode: "quick" }),
		}, env());
		expect(response.status).toBe(409);
		const payload = await response.json();
		expect(payload.code).toBe("chapter_film_plan_confirmation_required");
		expect(payload.details.plan.planHash).toBe("plan-overflow");
		expect(payload.details.plan.creditsChargedSoFar).toBe(0);
		expect(state.setChapterFilmSpec).not.toHaveBeenCalled();
	});

	it("超限且 planHash 一致 → 冻结服务端算出的分段计划（不信任客户端分段内容），重复提交结果相同", async () => {
		state.previewChapterFilmPlan.mockResolvedValue(overflowPlan);
		const body = JSON.stringify({
			deliveryScope: "opening_duration", targetDurationSeconds: 1950, filmMode: "quick", shotDurationStrategy: "slow_narrative",
			segmentPlan: {
				planHash: "plan-overflow", singlePlanMaxClips: 64, videoModelKey: "tampered", durationOptions: [15], shotDurationStrategy: "slow_narrative", nextSegmentIndex: 0,
				segments: [
					{ index: 1, targetDurationSeconds: 960, clipDurations: Array.from({ length: 64 }, () => 15) },
					{ index: 2, targetDurationSeconds: 945, clipDurations: Array.from({ length: 63 }, () => 15) },
					{ index: 3, targetDurationSeconds: 45, clipDurations: Array.from({ length: 3 }, () => 15) },
				],
			},
		});
		const first = await createApp().request("/chapters/ch-1/film-spec", { method: "PUT", headers: { "Content-Type": "application/json" }, body }, env());
		expect(first.status).toBe(200);
		const written = state.setChapterFilmSpec.mock.calls[0]?.[0];
		expect(written.spec.segmentPlan).toMatchObject({ planHash: "plan-overflow", videoModelKey: "seedance-2.0", nextSegmentIndex: 0 });
		expect(written.spec.segmentPlan.segments.map((segment: { targetDurationSeconds: number }) => segment.targetDurationSeconds)).toEqual([660, 660, 630]);
		expect(written.spec).toMatchObject({ filmMode: "quick", shotDurationStrategy: "slow_narrative", deliveryScope: "opening_duration", targetDurationSeconds: 1950 });

		state.chapterRow = { ...state.chapterRow, film_spec: JSON.stringify({ ...written.spec, updatedAt: "t1" }) };
		const second = await createApp().request("/chapters/ch-1/film-spec", { method: "PUT", headers: { "Content-Type": "application/json" }, body }, env());
		expect(second.status).toBe(200);
		const writtenAgain = state.setChapterFilmSpec.mock.calls[1]?.[0];
		expect({ ...writtenAgain.spec, updatedAt: written.spec.updatedAt }).toEqual(written.spec);
	});

	it("未超限时即使带了 planHash 也不冻结分段计划，并保留 onlyVideoNodes（修复既有丢字段）", async () => {
		state.previewChapterFilmPlan.mockResolvedValue({ ...overflowPlan, overflow: false, planHash: "plan-single", segments: [overflowPlan.segments[0]], totalClips: 44 });
		const response = await createApp().request("/chapters/ch-1/film-spec", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ deliveryScope: "opening_duration", targetDurationSeconds: 660, onlyVideoNodes: true, skillKeys: ["tapcanvas-screenwriter"] }),
		}, env());
		expect(response.status).toBe(200);
		const written = state.setChapterFilmSpec.mock.calls[0]?.[0];
		expect(written.spec).toMatchObject({ onlyVideoNodes: true, skillKeys: ["tapcanvas-screenwriter"], targetDurationSeconds: 660 });
		expect(written.spec.segmentPlan).toBeUndefined();
	});

	it("整章成片不做超限检查；不支持的组合直接 400 中文错误", async () => {
		const response = await createApp().request("/chapters/ch-1/film-spec", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ deliveryScope: "full_chapter", shotDurationStrategy: "uniform" }),
		}, env());
		expect(response.status).toBe(400);
		expect((await response.json()).message).toContain("整章成片的总时长由剧情规划决定");
		expect(state.previewChapterFilmPlan).not.toHaveBeenCalled();
	});

	it("GET film-spec 回读已冻结的治理字段；预览接口不写库", async () => {
		state.chapterRow = { ...state.chapterRow, film_spec: JSON.stringify({ deliveryScope: "opening_duration", targetDurationSeconds: 1950, filmMode: "quick", shotDurationStrategy: "fast_cut", skillKeys: ["a"], onlyVideoNodes: false }) };
		const read = await createApp().request("/chapters/ch-1/film-spec", undefined, env());
		expect(await read.json()).toMatchObject({ spec: { filmMode: "quick", shotDurationStrategy: "fast_cut", skillKeys: ["a"] } });

		state.previewChapterFilmPlan.mockResolvedValue(overflowPlan);
		const preview = await createApp().request("/chapters/ch-1/film-plan/preview", {
			method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deliveryScope: "opening_duration", targetDurationSeconds: 1950 }),
		}, env());
		expect(preview.status).toBe(200);
		expect((await preview.json()).overflow).toBe(true);
		expect(state.setChapterFilmSpec).not.toHaveBeenCalled();
	});
});
