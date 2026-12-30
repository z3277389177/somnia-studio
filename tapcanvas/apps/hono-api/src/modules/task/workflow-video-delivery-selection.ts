import { AppError } from "../../middleware/error";
import type { ChapterFilmSpec } from "./video-orchestrator.authoring.repo";
import type { ChapterFilmSpecSegment } from "../chapter/chapter.film-spec";
import type { ShotDurationStrategy } from "./video-orchestrator.clip-plan";

/** Explicit invocation scope takes precedence over a saved chapter preference. */
export function resolveOnlyVideoNodes(explicit: unknown, chapterPreference: boolean | undefined): boolean {
  if (explicit === undefined) return chapterPreference === true;
  if (typeof explicit !== "boolean") {
    throw new AppError("onlyVideoNodes must be a boolean", { status: 400, code: "workflow_video_delivery_selection_invalid" });
  }
  return explicit;
}

/** 本次派发要执行的段（分段计划存在时取 nextSegmentIndex，否则为 null）。 */
export function resolveCurrentFilmSegment(spec: ChapterFilmSpec | null | undefined): ChapterFilmSpecSegment | null {
  const plan = spec?.segmentPlan;
  if (!plan) return null;
  return plan.segments[plan.nextSegmentIndex] ?? null;
}

/**
 * 受理时把章级成片治理合同冻结进 triggerPayload（两条受理路径共用：直接启动与小T 工具调用）。
 * 规则与 onlyVideoNodes 一致：本次显式传入优先，缺省时回落到章级冻结值。
 * - filmMode：章级有记录才注入（缺省不写，旧行为逐字等价）。
 * - shotDurationStrategy / customShotSeconds：仅在有目标时长时有意义。
 * - targetDurationSeconds：开头片段范围下，本次未传则注入当前段（无分段计划＝整段目标）。
 */
export function applyChapterFilmSpecToTriggerPayload(input: Readonly<{
  triggerPayload: Record<string, unknown> | undefined;
  chapterSpec: ChapterFilmSpec | null;
}>): Record<string, unknown> | undefined {
  const { triggerPayload, chapterSpec } = input;
  if (!chapterSpec) return triggerPayload;
  const next: Record<string, unknown> = { ...(triggerPayload ?? {}) };
  next.onlyVideoNodes = resolveOnlyVideoNodes(triggerPayload?.onlyVideoNodes, chapterSpec.onlyVideoNodes);
  if (chapterSpec.filmMode) next.filmMode = chapterSpec.filmMode;
  const strategy = readStrategy(triggerPayload?.shotDurationStrategy) ?? chapterSpec.shotDurationStrategy;
  if (strategy) {
    next.shotDurationStrategy = strategy;
    const customShotSeconds = typeof triggerPayload?.customShotSeconds === "number"
      ? triggerPayload.customShotSeconds
      : chapterSpec.customShotSeconds;
    if (strategy === "custom") {
      if (!(Number.isInteger(customShotSeconds) && (customShotSeconds as number) > 0)) {
        throw new AppError("自定义镜头时长策略需要正整数秒数 customShotSeconds", {
          status: 400, code: "workflow_video_custom_shot_seconds_required",
        });
      }
      next.customShotSeconds = customShotSeconds;
    }
  }
  if (chapterSpec.deliveryScope === "opening_duration" && next.targetDurationSeconds === undefined) {
    const segment = resolveCurrentFilmSegment(chapterSpec);
    const target = segment?.targetDurationSeconds ?? chapterSpec.targetDurationSeconds;
    if (target) next.targetDurationSeconds = target;
  }
  const segment = resolveCurrentFilmSegment(chapterSpec);
  if (segment) {
    next.filmSegment = {
      index: segment.index,
      total: chapterSpec.segmentPlan!.segments.length,
      targetDurationSeconds: segment.targetDurationSeconds,
    };
  }
  return next;
}

function readStrategy(value: unknown): ShotDurationStrategy | undefined {
  return value === "uniform" || value === "fast_cut" || value === "slow_narrative" || value === "custom"
    ? value
    : undefined;
}
