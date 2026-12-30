import { createHash } from "node:crypto";
import { AppError } from "../../middleware/error";
import {
  SHOT_DURATION_STRATEGIES,
  shotDurationStrategyLabel,
  type ShotDurationStrategy,
} from "../task/video-orchestrator.clip-plan";
import type { ChapterFilmSpec } from "../task/video-orchestrator.authoring.repo";

/**
 * 章级成片治理合同（纯函数，无 IO）。
 * - 成片模式 filmMode：quick＝保留导演规划与画质、跳过试读/终剪润色；premium＝完整链路（缺省）。
 * - 镜头时长策略 shotDurationStrategy：随 film-spec 冻结，受理时注入 trigger。
 * - 分段计划 segmentPlan：目标时长超出单次规划上限时，用户确认后冻结（CESH-124 T21）。
 * 缺省字段一律不写入，保证旧行为逐字等价。
 */

export type FilmMode = "quick" | "premium";
export const FILM_MODES: readonly FilmMode[] = ["quick", "premium"];

export function readFilmMode(value: unknown): FilmMode | undefined {
  return typeof value === "string" && (FILM_MODES as readonly string[]).includes(value)
    ? (value as FilmMode)
    : undefined;
}

export const FILM_MODE_LABELS: Readonly<Record<FilmMode, string>> = {
  quick: "快速",
  premium: "精品",
};

export const CHAPTER_FILM_SKILL_KEYS_MAX = 20;
export const CHAPTER_FILM_NOTES_MAX = 2000;

export type ChapterFilmSpecSegment = Readonly<{
  index: number;
  targetDurationSeconds: number;
  clipDurations: readonly number[];
}>;

export type ChapterFilmSpecSegmentPlan = Readonly<{
  planHash: string;
  singlePlanMaxClips: number;
  videoModelKey: string;
  durationOptions: readonly number[];
  shotDurationStrategy?: ShotDurationStrategy;
  customShotSeconds?: number;
  /** 下一次派发的段序号（从 0 起）；每次派发前由前端推进。 */
  nextSegmentIndex: number;
  segments: readonly ChapterFilmSpecSegment[];
}>;

export type ChapterFilmSpecUpdate = Readonly<{
  deliveryScope?: "full_chapter" | "opening_duration";
  targetDurationSeconds?: number;
  adaptationMode?: "faithful" | "creative";
  onlyVideoNodes?: boolean;
  notes?: string;
  filmMode?: FilmMode;
  shotDurationStrategy?: ShotDurationStrategy;
  customShotSeconds?: number;
  skillKeys?: readonly string[];
  segmentPlan?: ChapterFilmSpecSegmentPlan | null;
}>;

function invalid(message: string, code: string, details?: Record<string, unknown>): never {
  throw new AppError(message, { status: 400, code, ...(details ? { details } : {}) });
}

function readPositiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * 解析 PUT /chapters/:id/film-spec 的请求体。只校验、不落盘；
 * 不支持的组合在这里就报中文错误。
 */
export function parseChapterFilmSpecUpdate(body: unknown): ChapterFilmSpecUpdate {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return invalid("成片规格必须是 JSON 对象", "chapter_film_spec_invalid");
  }
  const spec = body as Record<string, unknown>;
  if (spec.freeAdaptation !== undefined) {
    return invalid("freeAdaptation 已停用，请使用 adaptationMode=creative 或 faithful", "chapter_film_spec_free_adaptation_retired");
  }
  if (spec.enableQa !== undefined) {
    return invalid("enableQa 已停用；创作复盘只在作者链内修订，不再作为出片前门禁", "chapter_film_spec_enable_qa_retired");
  }
  const update: {
    deliveryScope?: "full_chapter" | "opening_duration";
    targetDurationSeconds?: number;
    adaptationMode?: "faithful" | "creative";
    onlyVideoNodes?: boolean;
    notes?: string;
    filmMode?: FilmMode;
    shotDurationStrategy?: ShotDurationStrategy;
    customShotSeconds?: number;
    skillKeys?: readonly string[];
    segmentPlan?: ChapterFilmSpecSegmentPlan | null;
  } = {};

  if (spec.adaptationMode !== undefined) {
    if (spec.adaptationMode !== "faithful" && spec.adaptationMode !== "creative") {
      return invalid("不支持的改编方式，仅支持忠实原文（faithful）或创意改编（creative）", "chapter_film_spec_adaptation_mode_invalid");
    }
    update.adaptationMode = spec.adaptationMode;
  }
  if (spec.deliveryScope !== undefined) {
    if (spec.deliveryScope !== "full_chapter" && spec.deliveryScope !== "opening_duration") {
      return invalid("不支持的交付范围，仅支持整章成片（full_chapter）或开头片段（opening_duration）", "chapter_film_spec_delivery_scope_invalid");
    }
    update.deliveryScope = spec.deliveryScope;
  }
  if (spec.targetDurationSeconds !== undefined) {
    const target = readPositiveInteger(spec.targetDurationSeconds);
    if (!target) {
      return invalid("开头片段的目标时长必须是正整数秒", "chapter_film_spec_target_duration_invalid");
    }
    update.targetDurationSeconds = target;
  }
  if (update.deliveryScope === "opening_duration" && update.targetDurationSeconds === undefined) {
    return invalid("开头片段必须提供目标时长 targetDurationSeconds", "chapter_film_spec_target_duration_required");
  }
  if (spec.onlyVideoNodes !== undefined) {
    if (typeof spec.onlyVideoNodes !== "boolean") {
      return invalid("只生成视频节点必须为布尔值", "chapter_film_spec_only_video_nodes_invalid");
    }
    update.onlyVideoNodes = spec.onlyVideoNodes;
  }
  if (spec.notes !== undefined) {
    if (typeof spec.notes !== "string") {
      return invalid("备注必须是字符串", "chapter_film_spec_notes_invalid");
    }
    update.notes = spec.notes.slice(0, CHAPTER_FILM_NOTES_MAX);
  }

  if (spec.filmMode !== undefined) {
    const filmMode = readFilmMode(spec.filmMode);
    if (!filmMode) {
      return invalid("不支持的成片模式，仅支持快速（quick）或精品（premium）", "chapter_film_spec_film_mode_invalid");
    }
    update.filmMode = filmMode;
  }
  if (spec.shotDurationStrategy !== undefined) {
    const strategy = spec.shotDurationStrategy;
    if (typeof strategy !== "string" || !(SHOT_DURATION_STRATEGIES as readonly string[]).includes(strategy)) {
      return invalid(
        "不支持的镜头时长策略，仅支持均匀（uniform）、快切（fast_cut）、慢叙（slow_narrative）或自定义秒数（custom）",
        "chapter_film_spec_shot_duration_strategy_invalid",
      );
    }
    update.shotDurationStrategy = strategy as ShotDurationStrategy;
  }
  if (spec.customShotSeconds !== undefined) {
    const custom = readPositiveInteger(spec.customShotSeconds);
    if (!custom) {
      return invalid("自定义镜头时长必须是正整数秒", "chapter_film_spec_custom_shot_seconds_invalid");
    }
    update.customShotSeconds = custom;
  }
  if (update.shotDurationStrategy === "custom" && update.customShotSeconds === undefined) {
    return invalid("自定义镜头时长策略必须填写每镜秒数 customShotSeconds", "chapter_film_spec_custom_shot_seconds_required");
  }
  if (update.shotDurationStrategy !== undefined && update.shotDurationStrategy !== "custom" && update.customShotSeconds !== undefined) {
    return invalid("只有自定义秒数策略才允许填写 customShotSeconds", "chapter_film_spec_custom_shot_seconds_unexpected");
  }
  if (update.shotDurationStrategy !== undefined && update.deliveryScope === "full_chapter") {
    return invalid(
      "整章成片的总时长由剧情规划决定，无法套用镜头时长策略；请改为开头片段并指定目标时长",
      "chapter_film_spec_shot_duration_strategy_requires_duration",
    );
  }
  if (spec.skillKeys !== undefined) {
    if (!Array.isArray(spec.skillKeys) || spec.skillKeys.some((key) => typeof key !== "string" || !key.trim())) {
      return invalid("技能装配包含空或非法的技能 key", "chapter_film_spec_skill_keys_invalid");
    }
    const keys = [...new Set((spec.skillKeys as string[]).map((key) => key.trim()))];
    if (keys.length > CHAPTER_FILM_SKILL_KEYS_MAX) {
      return invalid(`一次最多装配 ${CHAPTER_FILM_SKILL_KEYS_MAX} 个技能`, "chapter_film_spec_skill_keys_too_many");
    }
    update.skillKeys = keys;
  }
  if (spec.segmentPlan !== undefined) {
    update.segmentPlan = spec.segmentPlan === null ? null : parseSegmentPlan(spec.segmentPlan);
  }
  if (update.segmentPlan && update.deliveryScope === "opening_duration") {
    const total = update.segmentPlan.segments.reduce((sum, segment) => sum + segment.targetDurationSeconds, 0);
    if (total !== update.targetDurationSeconds) {
      return invalid("分段计划的总时长与目标时长不一致，请重新预览分段方案", "chapter_film_spec_segment_plan_mismatch");
    }
    if (update.segmentPlan.shotDurationStrategy !== update.shotDurationStrategy
      || (update.segmentPlan.customShotSeconds ?? undefined) !== update.customShotSeconds) {
      return invalid("分段计划与当前镜头时长策略不一致，请重新预览分段方案", "chapter_film_spec_segment_plan_mismatch");
    }
  }
  return update;
}

function parseSegmentPlan(value: unknown): ChapterFilmSpecSegmentPlan {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  if (!record || typeof record.planHash !== "string" || !record.planHash.trim()) {
    return invalid("分段计划缺少 planHash，请先预览分段方案", "chapter_film_spec_segment_plan_invalid");
  }
  const singlePlanMaxClips = readPositiveInteger(record.singlePlanMaxClips);
  const nextSegmentIndex = record.nextSegmentIndex;
  if (!singlePlanMaxClips
    || !Array.isArray(record.segments) || record.segments.length === 0
    || typeof nextSegmentIndex !== "number" || !Number.isInteger(nextSegmentIndex) || nextSegmentIndex < 0 || nextSegmentIndex >= record.segments.length
    || typeof record.videoModelKey !== "string" || !record.videoModelKey.trim()
    || !Array.isArray(record.durationOptions) || record.durationOptions.length === 0) {
    return invalid("分段计划结构不完整，请重新预览分段方案", "chapter_film_spec_segment_plan_invalid");
  }
  const durationOptions = record.durationOptions.map((duration) => readPositiveInteger(duration));
  if (durationOptions.some((duration) => duration === null)) {
    return invalid("分段计划的模型时长档位不合法，请重新预览分段方案", "chapter_film_spec_segment_plan_invalid");
  }
  const segments: ChapterFilmSpecSegment[] = [];
  for (const [position, raw] of record.segments.entries()) {
    const segment = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
    const target = segment ? readPositiveInteger(segment.targetDurationSeconds) : null;
    const clipDurations = segment && Array.isArray(segment.clipDurations)
      ? segment.clipDurations.map((duration) => readPositiveInteger(duration))
      : null;
    if (!segment || segment.index !== position + 1 || !target || !clipDurations
      || clipDurations.some((duration) => duration === null)
      || clipDurations.length > singlePlanMaxClips
      || clipDurations.reduce<number>((sum, duration) => sum + (duration ?? 0), 0) !== target) {
      return invalid(`第 ${position + 1} 段的分段时长不合法，请重新预览分段方案`, "chapter_film_spec_segment_plan_invalid");
    }
    segments.push({ index: position + 1, targetDurationSeconds: target, clipDurations: clipDurations as number[] });
  }
  const customShotSeconds = readPositiveInteger(record.customShotSeconds);
  return {
    planHash: record.planHash.trim(),
    singlePlanMaxClips,
    videoModelKey: record.videoModelKey.trim(),
    durationOptions: durationOptions as number[],
    ...(typeof record.shotDurationStrategy === "string" && (SHOT_DURATION_STRATEGIES as readonly string[]).includes(record.shotDurationStrategy)
      ? { shotDurationStrategy: record.shotDurationStrategy as ShotDurationStrategy }
      : {}),
    ...(customShotSeconds ? { customShotSeconds } : {}),
    nextSegmentIndex,
    segments,
  };
}

/** 增量合并到既有章级规格；整章成片会清掉目标时长与分段计划。 */
export function mergeChapterFilmSpec(
  existing: ChapterFilmSpec | null,
  update: ChapterFilmSpecUpdate,
): ChapterFilmSpec {
  const next: ChapterFilmSpec = { ...(existing ?? {}) };
  delete next.updatedAt;
  if (update.deliveryScope !== undefined) {
    next.deliveryScope = update.deliveryScope;
    if (update.deliveryScope === "full_chapter") {
      delete next.targetDurationSeconds;
      delete next.segmentPlan;
    }
  }
  if (update.targetDurationSeconds !== undefined) next.targetDurationSeconds = update.targetDurationSeconds;
  if (update.adaptationMode !== undefined) next.adaptationMode = update.adaptationMode;
  if (update.onlyVideoNodes !== undefined) next.onlyVideoNodes = update.onlyVideoNodes;
  if (update.notes !== undefined) next.notes = update.notes;
  if (update.filmMode !== undefined) next.filmMode = update.filmMode;
  if (update.shotDurationStrategy !== undefined) next.shotDurationStrategy = update.shotDurationStrategy;
  if (update.shotDurationStrategy !== undefined && update.shotDurationStrategy !== "custom") delete next.customShotSeconds;
  if (update.customShotSeconds !== undefined) next.customShotSeconds = update.customShotSeconds;
  if (update.skillKeys !== undefined) next.skillKeys = [...update.skillKeys];
  if (update.segmentPlan !== undefined) {
    if (update.segmentPlan) next.segmentPlan = update.segmentPlan;
    else delete next.segmentPlan;
  }
  return next;
}

export function describeFilmSpecForDirective(spec: ChapterFilmSpec): string {
  const parts = [`成片模式：${spec.filmMode ? FILM_MODE_LABELS[spec.filmMode] : "精品"}`];
  if (spec.shotDurationStrategy) {
    parts.push(`镜头时长策略：${shotDurationStrategyLabel(spec.shotDurationStrategy)}${spec.shotDurationStrategy === "custom" ? `（每镜 ${spec.customShotSeconds} 秒）` : ""}`);
  }
  if (spec.segmentPlan) {
    const current = spec.segmentPlan.segments[spec.segmentPlan.nextSegmentIndex];
    if (current) {
      parts.push(`分段计划：共 ${spec.segmentPlan.segments.length} 段，本次执行第 ${current.index} 段（${current.targetDurationSeconds} 秒），逐镜 ${current.clipDurations.join("/")} 秒`);
    }
  }
  if (spec.skillKeys?.length) parts.push(`已装配技能：${spec.skillKeys.join("、")}`);
  return parts.join("；");
}

export function computeSegmentPlanHash(input: Readonly<{
  videoModelKey: string;
  durationOptions: readonly number[];
  shotDurationStrategy?: ShotDurationStrategy;
  customShotSeconds?: number;
  segments: readonly ChapterFilmSpecSegment[];
}>): string {
  const canonical = JSON.stringify({
    videoModelKey: input.videoModelKey,
    durationOptions: [...input.durationOptions],
    shotDurationStrategy: input.shotDurationStrategy ?? null,
    customShotSeconds: input.customShotSeconds ?? null,
    segments: input.segments.map((segment) => [segment.index, segment.targetDurationSeconds, [...segment.clipDurations]]),
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 32);
}
