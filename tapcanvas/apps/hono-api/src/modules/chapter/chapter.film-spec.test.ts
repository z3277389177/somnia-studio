import { describe, expect, it } from "vitest";

import {
  computeSegmentPlanHash,
  describeFilmSpecForDirective,
  mergeChapterFilmSpec,
  parseChapterFilmSpecUpdate,
} from "./chapter.film-spec";
import { applyChapterFilmSpecToTriggerPayload, resolveCurrentFilmSegment } from "../task/workflow-video-delivery-selection";

const SEGMENTS = [
  { index: 1, targetDurationSeconds: 960, clipDurations: Array.from({ length: 64 }, () => 15) },
  { index: 2, targetDurationSeconds: 840, clipDurations: Array.from({ length: 56 }, () => 15) },
];

function planHash(overrides: Partial<Parameters<typeof computeSegmentPlanHash>[0]> = {}): string {
  return computeSegmentPlanHash({
    videoModelKey: "seedance-2.0",
    durationOptions: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    segments: SEGMENTS,
    ...overrides,
  });
}

describe("parseChapterFilmSpecUpdate · 不支持的组合报中文错误（T20）", () => {
  it("接受成片模式与镜头时长策略，缺省字段不写入（旧行为兼容）", () => {
    expect(parseChapterFilmSpecUpdate({ deliveryScope: "opening_duration", targetDurationSeconds: 60, filmMode: "quick", shotDurationStrategy: "fast_cut" }))
      .toEqual({ deliveryScope: "opening_duration", targetDurationSeconds: 60, filmMode: "quick", shotDurationStrategy: "fast_cut" });
    expect(parseChapterFilmSpecUpdate({ adaptationMode: "creative", notes: "打斗戏加量", onlyVideoNodes: true }))
      .toEqual({ adaptationMode: "creative", notes: "打斗戏加量", onlyVideoNodes: true });
  });

  it("拒绝未知的成片模式 / 镜头时长策略", () => {
    expect(() => parseChapterFilmSpecUpdate({ filmMode: "turbo" })).toThrow(/不支持的成片模式/);
    expect(() => parseChapterFilmSpecUpdate({ deliveryScope: "opening_duration", targetDurationSeconds: 60, shotDurationStrategy: "turbo" }))
      .toThrow(/不支持的镜头时长策略/);
  });

  it("自定义策略必须带每镜秒数；非自定义策略禁止带 customShotSeconds", () => {
    expect(() => parseChapterFilmSpecUpdate({ deliveryScope: "opening_duration", targetDurationSeconds: 60, shotDurationStrategy: "custom" }))
      .toThrow(/必须填写每镜秒数/);
    expect(() => parseChapterFilmSpecUpdate({ deliveryScope: "opening_duration", targetDurationSeconds: 60, shotDurationStrategy: "fast_cut", customShotSeconds: 8 }))
      .toThrow(/只有自定义秒数策略才允许填写/);
    expect(parseChapterFilmSpecUpdate({ deliveryScope: "opening_duration", targetDurationSeconds: 60, shotDurationStrategy: "custom", customShotSeconds: 10 }))
      .toMatchObject({ shotDurationStrategy: "custom", customShotSeconds: 10 });
  });

  it("整章成片套用镜头时长策略 → 明确拒绝（总时长由剧情规划决定）", () => {
    expect(() => parseChapterFilmSpecUpdate({ deliveryScope: "full_chapter", shotDurationStrategy: "uniform" }))
      .toThrow(/整章成片的总时长由剧情规划决定/);
  });

  it("保留既有的两项停用字段报错", () => {
    expect(() => parseChapterFilmSpecUpdate({ freeAdaptation: true })).toThrow(/freeAdaptation 已停用/);
    expect(() => parseChapterFilmSpecUpdate({ enableQa: true })).toThrow(/enableQa 已停用/);
  });

  it("技能装配 key 去重、限制数量，拒绝空值", () => {
    expect(parseChapterFilmSpecUpdate({ skillKeys: ["tapcanvas-dramatic-adapter", " tapcanvas-dramatic-adapter ", "tapcanvas-screenwriter"] }).skillKeys)
      .toEqual(["tapcanvas-dramatic-adapter", "tapcanvas-screenwriter"]);
    expect(() => parseChapterFilmSpecUpdate({ skillKeys: ["ok", ""] })).toThrow(/空或非法/);
    expect(() => parseChapterFilmSpecUpdate({ skillKeys: Array.from({ length: 21 }, (_, index) => `skill-${index}`) })).toThrow(/一次最多装配 20 个技能/);
  });
});

describe("mergeChapterFilmSpec · 增量合并不丢字段", () => {
  it("onlyVideoNodes 不再被丢弃（修复既有偏差）", () => {
    const merged = mergeChapterFilmSpec(null, { deliveryScope: "full_chapter", adaptationMode: "faithful", onlyVideoNodes: true });
    expect(merged.onlyVideoNodes).toBe(true);
  });

  it("切回整章成片时清掉目标时长与分段计划；切换策略时清掉自定义秒数", () => {
    const existing = mergeChapterFilmSpec(null, {
      deliveryScope: "opening_duration", targetDurationSeconds: 1800, shotDurationStrategy: "custom", customShotSeconds: 12,
      segmentPlan: { planHash: planHash(), singlePlanMaxClips: 64, videoModelKey: "seedance-2.0", durationOptions: [15], customShotSeconds: 12, shotDurationStrategy: "custom", nextSegmentIndex: 0, segments: SEGMENTS },
    });
    expect(existing.segmentPlan?.segments).toHaveLength(2);
    const backToFull = mergeChapterFilmSpec(existing, { deliveryScope: "full_chapter" });
    expect(backToFull.targetDurationSeconds).toBeUndefined();
    expect(backToFull.segmentPlan).toBeUndefined();
    const switched = mergeChapterFilmSpec(existing, { shotDurationStrategy: "uniform" });
    expect(switched.customShotSeconds).toBeUndefined();
    expect(switched.shotDurationStrategy).toBe("uniform");
  });
});

describe("分段计划校验与指令文案（T21）", () => {
  it("分段计划必须与目标时长、策略一致，段序号连续且逐镜之和等于段时长", () => {
    const base = { deliveryScope: "opening_duration" as const, targetDurationSeconds: 1800, shotDurationStrategy: "custom" as const, customShotSeconds: 15 };
    expect(() => parseChapterFilmSpecUpdate({
      ...base,
      segmentPlan: { planHash: planHash(), singlePlanMaxClips: 64, videoModelKey: "seedance-2.0", durationOptions: [15], shotDurationStrategy: "custom", customShotSeconds: 15, nextSegmentIndex: 0, segments: SEGMENTS },
    })).not.toThrow();
    expect(() => parseChapterFilmSpecUpdate({
      ...base, targetDurationSeconds: 1700,
      segmentPlan: { planHash: planHash(), singlePlanMaxClips: 64, videoModelKey: "seedance-2.0", durationOptions: [15], nextSegmentIndex: 0, segments: SEGMENTS },
    })).toThrow(/总时长与目标时长不一致/);
    expect(() => parseChapterFilmSpecUpdate({
      ...base,
      segmentPlan: { planHash: planHash(), singlePlanMaxClips: 64, videoModelKey: "seedance-2.0", durationOptions: [15], nextSegmentIndex: 0, segments: [{ index: 2, targetDurationSeconds: 15, clipDurations: [15] }] },
    })).toThrow(/第 1 段的分段时长不合法/);
    expect(() => parseChapterFilmSpecUpdate({
      ...base,
      segmentPlan: { planHash: planHash(), singlePlanMaxClips: 64, videoModelKey: "seedance-2.0", durationOptions: [15], nextSegmentIndex: 5, segments: SEGMENTS },
    })).toThrow(/分段计划结构不完整/);
  });

  it("planHash 由模型档位 + 策略 + 分段内容确定，任一变化都会改变哈希", () => {
    const a = planHash();
    expect(planHash()).toBe(a);
    expect(planHash({ segments: [SEGMENTS[0]!] })).not.toBe(a);
    expect(planHash({ videoModelKey: "kling-v3" })).not.toBe(a);
  });

  it("派发指令摘要包含模式、策略、当前段与装配技能", () => {
    expect(describeFilmSpecForDirective({
      filmMode: "quick", shotDurationStrategy: "custom", customShotSeconds: 15, skillKeys: ["tapcanvas-screenwriter"],
      segmentPlan: { planHash: "h", singlePlanMaxClips: 64, videoModelKey: "m", durationOptions: [15], shotDurationStrategy: "custom", customShotSeconds: 15, nextSegmentIndex: 1, segments: SEGMENTS },
    })).toBe("成片模式：快速；镜头时长策略：自定义秒数（每镜 15 秒）；分段计划：共 2 段，本次执行第 2 段（840 秒），逐镜 " + Array.from({ length: 56 }, () => 15).join("/") + " 秒；已装配技能：tapcanvas-screenwriter");
  });
});

describe("applyChapterFilmSpecToTriggerPayload · 受理冻结进 trigger", () => {
  const chapterSpec = {
    deliveryScope: "opening_duration" as const,
    targetDurationSeconds: 1800,
    onlyVideoNodes: false,
    filmMode: "quick" as const,
    shotDurationStrategy: "custom" as const,
    customShotSeconds: 15,
    segmentPlan: { planHash: "h", singlePlanMaxClips: 64, videoModelKey: "m", durationOptions: [15], shotDurationStrategy: "custom" as const, customShotSeconds: 15, nextSegmentIndex: 0, segments: SEGMENTS },
  };

  it("没有章级规格时逐字返回原 payload（非章节画布不受影响）", () => {
    expect(applyChapterFilmSpecToTriggerPayload({ triggerPayload: { source: "x" }, chapterSpec: null })).toEqual({ source: "x" });
    expect(applyChapterFilmSpecToTriggerPayload({ triggerPayload: undefined, chapterSpec: null })).toBeUndefined();
  });

  it("注入模式 / 策略 / 自定义秒数 / 当前段目标时长与分段事实", () => {
    expect(applyChapterFilmSpecToTriggerPayload({ triggerPayload: { videoModelKey: "m" }, chapterSpec })).toEqual({
      videoModelKey: "m",
      onlyVideoNodes: false,
      filmMode: "quick",
      shotDurationStrategy: "custom",
      customShotSeconds: 15,
      targetDurationSeconds: 960,
      filmSegment: { index: 1, total: 2, targetDurationSeconds: 960 },
    });
  });

  it("本次显式传入优先于章级冻结值（与 onlyVideoNodes 规则一致）", () => {
    const result = applyChapterFilmSpecToTriggerPayload({
      triggerPayload: { onlyVideoNodes: true, shotDurationStrategy: "fast_cut", targetDurationSeconds: 60 },
      chapterSpec: { ...chapterSpec, shotDurationStrategy: "slow_narrative", customShotSeconds: undefined },
    });
    expect(result).toMatchObject({ onlyVideoNodes: true, shotDurationStrategy: "fast_cut", targetDurationSeconds: 60, filmMode: "quick" });
    expect(result?.customShotSeconds).toBeUndefined();
  });

  it("resolveCurrentFilmSegment 按 nextSegmentIndex 取段，越界返回 null", () => {
    expect(resolveCurrentFilmSegment(chapterSpec)?.index).toBe(1);
    expect(resolveCurrentFilmSegment({ ...chapterSpec, segmentPlan: { ...chapterSpec.segmentPlan, nextSegmentIndex: 2 } })).toBeNull();
    expect(resolveCurrentFilmSegment(null)).toBeNull();
  });
});
