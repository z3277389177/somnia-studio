import { AppError } from "../../middleware/error";
import type { AppContext } from "../../types";
import { resolveTeamCreditsCostForTask } from "../billing/billing.service";
import { listEquippedWorkflowCapabilities } from "../agents/capability-bay.service";
import { buildVideoBillingSpecKey } from "../task/agents-tool-bridge.generate-video-to-canvas";
import { resolveProjectBillingTeamId } from "../task/agents-tool-bridge.billing-scope";
import {
	CHAPTER_FILM_SINGLE_PLAN_MAX_CLIPS,
	computeClipDurations,
	describeShotDurationError,
	readShotDurationStrategy,
	shotDurationStrategyLabel,
	type ShotDurationStrategy,
} from "../task/video-orchestrator.clip-plan";
import { freezeWorkflowVideoPlanAtAdmission } from "../task/workflow-video-plan-admission";
import { computeSegmentPlanHash, type ChapterFilmSpecSegment } from "./chapter.film-spec";

/**
 * 时长超限分段确认（CESH-124 T21）——纯预览，不写库、不预扣、不派发。
 * 目标时长在当前视频模型档位下需要的物理 clip 数超过单次规划上限时，
 * 给出分段方案（段数 / 每段时长 / 预计积分），用户确认后才允许写进 film-spec。
 */

export type ChapterFilmPlanSegment = ChapterFilmSpecSegment & Readonly<{
	clipCount: number;
	/** 按真实计价快照估算的视频生成积分；无法计价时为 null。 */
	estimatedCredits: number | null;
}>;

export type ChapterFilmPlanPreview = Readonly<{
	protocolVersion: "1";
	planHash: string;
	overflow: boolean;
	singlePlanMaxClips: number;
	totalClips: number;
	videoModelKey: string;
	resolution: string | null;
	durationOptions: readonly number[];
	shotDurationStrategy?: ShotDurationStrategy;
	customShotSeconds?: number;
	segments: readonly ChapterFilmPlanSegment[];
	totalEstimatedCredits: number | null;
	/** 给前端的固定事实：预览阶段没有任何生成任务被受理。 */
	creditsChargedSoFar: 0;
}>;

export type ChapterFilmPlanPreviewRequest = Readonly<{
	deliveryScope: "opening_duration";
	targetDurationSeconds: number;
	shotDurationStrategy?: ShotDurationStrategy;
	customShotSeconds?: number;
}>;

function readPositiveInteger(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/** 解析预览请求体；与 film-spec 同一套中文错误口径。 */
export function parseChapterFilmPlanPreviewRequest(body: unknown): ChapterFilmPlanPreviewRequest {
	const record = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
	if (!record) {
		throw new AppError("分段预览请求必须是 JSON 对象", { status: 400, code: "chapter_film_plan_preview_invalid" });
	}
	if (record.deliveryScope !== "opening_duration") {
		throw new AppError("分段预览仅适用于「开头片段」交付范围；整章成片的总时长由剧情规划决定", {
			status: 400, code: "chapter_film_plan_preview_scope_invalid",
		});
	}
	const targetDurationSeconds = readPositiveInteger(record.targetDurationSeconds);
	if (!targetDurationSeconds) {
		throw new AppError("开头片段的目标时长必须是正整数秒", { status: 400, code: "chapter_film_plan_preview_target_invalid" });
	}
	const shotDurationStrategy = readShotDurationStrategy(record.shotDurationStrategy);
	if (record.shotDurationStrategy !== undefined && !shotDurationStrategy) {
		throw new AppError("不支持的镜头时长策略，仅支持均匀（uniform）、快切（fast_cut）、慢叙（slow_narrative）或自定义秒数（custom）", {
			status: 400, code: "chapter_film_plan_preview_strategy_invalid",
		});
	}
	const customShotSeconds = readPositiveInteger(record.customShotSeconds);
	if (shotDurationStrategy === "custom" && !customShotSeconds) {
		throw new AppError("自定义镜头时长策略需要正整数秒数 customShotSeconds", { status: 400, code: "chapter_film_plan_preview_custom_shot_seconds_required" });
	}
	if (shotDurationStrategy !== "custom" && record.customShotSeconds !== undefined) {
		throw new AppError("只有自定义秒数策略才允许填写 customShotSeconds", { status: 400, code: "chapter_film_plan_preview_custom_shot_seconds_unexpected" });
	}
	return {
		deliveryScope: "opening_duration",
		targetDurationSeconds,
		...(shotDurationStrategy ? { shotDurationStrategy } : {}),
		...(shotDurationStrategy === "custom" ? { customShotSeconds: customShotSeconds! } : {}),
	};
}

async function resolveAuthoredFullVideoWorkflowData(c: AppContext, userId: string): Promise<unknown> {
	try {
		const attachments = await listEquippedWorkflowCapabilities(c, userId, { requiredExecutionVariant: "full_video" });
		const first = attachments[0];
		if (!first) return undefined;
		const flow = await c.env.DB.flows.findFirst({ where: { id: first.sourceId }, select: { data: true } });
		return flow?.data ?? undefined;
	} catch {
		return undefined;
	}
}

/**
 * 把整段目标的 clip 拆分切成 ≤ 上限的若干段：段数尽量少且各段 clip 数尽量均衡。
 * 纯函数，便于单测。
 */
export function splitClipDurationsIntoSegments(
	clipDurations: readonly number[],
	maxClipsPerSegment = CHAPTER_FILM_SINGLE_PLAN_MAX_CLIPS,
): Array<readonly number[]> {
	const total = clipDurations.length;
	if (total <= maxClipsPerSegment) return [clipDurations];
	const segmentCount = Math.ceil(total / maxClipsPerSegment);
	const perSegment = Math.ceil(total / segmentCount);
	const segments: Array<readonly number[]> = [];
	for (let start = 0; start < total; start += perSegment) {
		segments.push(clipDurations.slice(start, start + perSegment));
	}
	return segments;
}

export async function previewChapterFilmPlan(input: Readonly<{
	c: AppContext;
	userId: string;
	projectId: string | null;
	request: ChapterFilmPlanPreviewRequest;
}>): Promise<ChapterFilmPlanPreview> {
	const { c, userId, projectId, request } = input;
	let admitted: Awaited<ReturnType<typeof freezeWorkflowVideoPlanAtAdmission>>;
	try {
		admitted = await freezeWorkflowVideoPlanAtAdmission({
			c,
			triggerPayload: {
				targetDurationSeconds: request.targetDurationSeconds,
				...(request.shotDurationStrategy
					? { shotDurationStrategy: request.shotDurationStrategy, customShotSeconds: request.customShotSeconds }
					: {}),
			},
			workflowData: await resolveAuthoredFullVideoWorkflowData(c, userId),
		});
	} catch (error: unknown) {
		if (error instanceof AppError && error.code === "workflow_video_model_key_required") {
			throw new AppError("无法确定视频模型：请先在生成偏好或成片工作流中指定可用的视频模型", {
				status: 409, code: "chapter_film_plan_video_model_unavailable",
			});
		}
		throw error;
	}
	const durationPlan = admitted.durationPlan;
	if (!durationPlan) {
		throw new AppError("无法确定视频模型：请先在生成偏好或成片工作流中指定可用的视频模型", {
			status: 409, code: "chapter_film_plan_video_model_unavailable",
		});
	}
	const durationOptions = [...durationPlan.durationOptions];
	let clipDurations: number[];
	try {
		clipDurations = durationPlan.providerSubmissionTopology?.minimumClipDurations
			? [...durationPlan.providerSubmissionTopology.minimumClipDurations]
			: computeClipDurations({
				targetDurationSeconds: request.targetDurationSeconds,
				durationOptions,
				...(request.shotDurationStrategy
					? { shotDurationStrategy: request.shotDurationStrategy, customShotSeconds: request.customShotSeconds }
					: {}),
			});
	} catch (error: unknown) {
		const described = describeShotDurationError(error, {
			strategy: request.shotDurationStrategy,
			customShotSeconds: request.customShotSeconds,
			durationOptions,
		});
		if (described) {
			throw new AppError(described, { status: 400, code: "chapter_film_plan_duration_unsupported" });
		}
		throw error;
	}
	const overflow = clipDurations.length > CHAPTER_FILM_SINGLE_PLAN_MAX_CLIPS;
	const chunks = splitClipDurationsIntoSegments(clipDurations);
	const resolution = typeof admitted.triggerPayload?.videoResolution === "string"
		? admitted.triggerPayload.videoResolution
		: null;
	const segments: ChapterFilmPlanSegment[] = [];
	let totalEstimatedCredits = 0;
	let creditsComplete = true;
	for (const [position, chunk] of chunks.entries()) {
		let segmentCredits = 0;
		let segmentComplete = true;
		for (const duration of chunk) {
			const credits = await estimateClipCredits({ c, userId, projectId, modelKey: durationPlan.modelKey, resolution, duration });
			if (credits === null) segmentComplete = false;
			else segmentCredits += credits;
		}
		if (!segmentComplete) creditsComplete = false;
		totalEstimatedCredits += segmentCredits;
		segments.push({
			index: position + 1,
			targetDurationSeconds: chunk.reduce((sum, duration) => sum + duration, 0),
			clipDurations: chunk,
			clipCount: chunk.length,
			estimatedCredits: segmentComplete ? round2(segmentCredits) : null,
		});
	}
	const planHash = computeSegmentPlanHash({
		videoModelKey: durationPlan.modelKey,
		durationOptions,
		...(request.shotDurationStrategy ? { shotDurationStrategy: request.shotDurationStrategy } : {}),
		...(request.customShotSeconds !== undefined ? { customShotSeconds: request.customShotSeconds } : {}),
		segments,
	});
	return {
		protocolVersion: "1",
		planHash,
		overflow,
		singlePlanMaxClips: CHAPTER_FILM_SINGLE_PLAN_MAX_CLIPS,
		totalClips: clipDurations.length,
		videoModelKey: durationPlan.modelKey,
		resolution,
		durationOptions,
		...(request.shotDurationStrategy ? { shotDurationStrategy: request.shotDurationStrategy } : {}),
		...(request.customShotSeconds !== undefined ? { customShotSeconds: request.customShotSeconds } : {}),
		segments,
		totalEstimatedCredits: creditsComplete ? round2(totalEstimatedCredits) : null,
		creditsChargedSoFar: 0,
	};
}

async function estimateClipCredits(input: Readonly<{
	c: AppContext;
	userId: string;
	projectId: string | null;
	modelKey: string;
	resolution: string | null;
	duration: number;
}>): Promise<number | null> {
	if (!input.resolution) return null;
	try {
		if (input.projectId) {
			input.c.set("activeTeamId", await resolveProjectBillingTeamId(input.c.env.DB, { projectId: input.projectId, userId: input.userId }));
		}
		return await resolveTeamCreditsCostForTask(input.c, {
			taskKind: "image_to_video",
			modelKey: input.modelKey,
			specKey: buildVideoBillingSpecKey(input.resolution, input.duration),
		});
	} catch {
		return null;
	}
}

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

export function describeFilmPlanForUser(plan: ChapterFilmPlanPreview): string {
	const strategy = plan.shotDurationStrategy
		? `，镜头时长策略「${shotDurationStrategyLabel(plan.shotDurationStrategy)}」`
		: "";
	return plan.overflow
		? `目标 ${plan.segments.reduce((sum, segment) => sum + segment.targetDurationSeconds, 0)} 秒需要 ${plan.totalClips} 个镜头，超过单次规划上限 ${plan.singlePlanMaxClips} 个；已拆成 ${plan.segments.length} 段依次生成${strategy}。`
		: `目标 ${plan.segments[0]?.targetDurationSeconds ?? 0} 秒将生成 ${plan.totalClips} 个镜头${strategy}。`;
}
