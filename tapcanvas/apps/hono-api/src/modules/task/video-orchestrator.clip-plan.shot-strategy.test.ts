import { describe, expect, it } from "vitest";

import {
  CHAPTER_FILM_SINGLE_PLAN_MAX_CLIPS,
  buildClipTimingPlan,
  computeClipDurations,
  computeCustomShotDurations,
  describeShotDurationError,
  readShotDurationStrategy,
} from "./video-orchestrator.clip-plan";
import { resolveVideoProviderDurationTopology } from "./video-orchestrator.provider-submission-topology";

const OPTIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

describe("镜头时长策略 → computeClipDurations（CESH-124 T20）", () => {
  it("缺省不介入：没有策略时沿用既有拉满最大档的行为", () => {
    expect(computeClipDurations({ targetDurationSeconds: 60, durationOptions: OPTIONS })).toEqual([15, 15, 15, 15]);
    expect(computeClipDurations({ targetDurationSeconds: 60, durationOptions: OPTIONS, editingStyle: "montage" }))
      .toEqual(Array.from({ length: 15 }, () => 4));
  });

  it("快切＝最短档切碎、慢叙＝最长档拉满、均匀＝中段等长", () => {
    expect(computeClipDurations({ targetDurationSeconds: 60, durationOptions: OPTIONS, shotDurationStrategy: "fast_cut" }))
      .toEqual(Array.from({ length: 15 }, () => 4));
    expect(computeClipDurations({ targetDurationSeconds: 60, durationOptions: OPTIONS, shotDurationStrategy: "slow_narrative" }))
      .toEqual([15, 15, 15, 15]);
    expect(computeClipDurations({ targetDurationSeconds: 60, durationOptions: OPTIONS, shotDurationStrategy: "uniform" }))
      .toEqual([10, 10, 10, 10, 10, 10]);
  });

  it("自定义秒数：前 N-1 镜固定秒数、末镜补余量，用户合同优先于导演显式时长", () => {
    expect(computeClipDurations({
      targetDurationSeconds: 52, durationOptions: OPTIONS, shotDurationStrategy: "custom", customShotSeconds: 12,
    })).toEqual([12, 12, 12, 12, 4]);
    expect(computeClipDurations({
      targetDurationSeconds: 52, durationOptions: OPTIONS, shotDurationStrategy: "custom", customShotSeconds: 12,
      explicitDurations: [15, 15, 15, 7],
    })).toEqual([12, 12, 12, 12, 4]);
    expect(computeClipDurations({
      targetDurationSeconds: 48, durationOptions: OPTIONS, shotDurationStrategy: "custom", customShotSeconds: 12,
    })).toEqual([12, 12, 12, 12]);
  });

  it("自定义秒数不在档位内 / 末镜余量拼不出 → 确定性错误并可翻译成中文", () => {
    expect(() => computeCustomShotDurations({ targetDurationSeconds: 48, durationOptions: OPTIONS, customShotSeconds: 11.5 }))
      .toThrow(/video_shot_duration_custom_invalid:custom=none/);
    expect(describeShotDurationError(new Error("video_shot_duration_custom_invalid:custom=none"), { durationOptions: OPTIONS }))
      .toBe("自定义镜头时长策略必须填写每镜秒数");
    expect(() => computeCustomShotDurations({ targetDurationSeconds: 48, durationOptions: [4, 8, 12], customShotSeconds: 7 }))
      .toThrow(/video_shot_duration_custom_invalid:custom=7/);
    expect(describeShotDurationError(new Error("video_shot_duration_custom_invalid:custom=7:allowed=4,8,12"), { durationOptions: [4, 8, 12], customShotSeconds: 7 }))
      .toBe("自定义镜头时长 7 秒不在当前视频模型支持的时长档位（4、8、12 秒）内");
    expect(() => computeCustomShotDurations({ targetDurationSeconds: 50, durationOptions: [4, 8, 12], customShotSeconds: 12 }))
      .toThrow(/video_shot_duration_custom_remainder_invalid/);
    expect(describeShotDurationError(new Error("video_shot_duration_custom_remainder_invalid:target=50"), { durationOptions: [4, 8, 12], customShotSeconds: 12 }))
      .toContain("末镜余量不在支持档位");
  });

  it("非自定义策略下导演显式时长仍然优先；策略只作缺省拆分", () => {
    expect(computeClipDurations({
      targetDurationSeconds: 60, durationOptions: OPTIONS, shotDurationStrategy: "slow_narrative", explicitDurations: [10, 10, 10, 10, 10, 10],
    })).toEqual([10, 10, 10, 10, 10, 10]);
  });

  it("timing plan 透传策略，派生稳定 slot", () => {
    const plan = buildClipTimingPlan({
      runId: "run-1", targetDurationSeconds: 60, durationOptions: OPTIONS, shotDurationStrategy: "uniform",
    });
    expect(plan.map((slot) => slot.durationSeconds)).toEqual([10, 10, 10, 10, 10, 10]);
    expect(plan[0]?.clipId).toBe("run-1:clip:0");
  });

  it("策略解析与单次规划上限常量", () => {
    expect(readShotDurationStrategy("fast_cut")).toBe("fast_cut");
    expect(readShotDurationStrategy("turbo")).toBeUndefined();
    expect(CHAPTER_FILM_SINGLE_PLAN_MAX_CLIPS).toBe(64);
  });
});

describe("供应商提交拓扑随镜头时长策略冻结", () => {
  it("策略驱动的拓扑标记来源为 shot_duration_strategy，片段数等于策略拆分", () => {
    const topology = resolveVideoProviderDurationTopology({
      targetDurationSeconds: 60, durationOptions: OPTIONS, shotDurationStrategy: "fast_cut",
    });
    expect(topology.source).toBe("shot_duration_strategy");
    expect(topology.expectedClipCount).toBe(15);
    expect(topology.minimumClipDurations.every((duration) => duration === 4)).toBe(true);
  });

  it("自定义秒数等价于用户逐镜指定：来源 user_clip_durations", () => {
    const topology = resolveVideoProviderDurationTopology({
      targetDurationSeconds: 48, durationOptions: OPTIONS, shotDurationStrategy: "custom", customShotSeconds: 12,
    });
    expect(topology.source).toBe("user_clip_durations");
    expect(topology.minimumClipDurations).toEqual([12, 12, 12, 12]);
  });

  it("无策略时逐字等价旧行为（model_max_duration）", () => {
    expect(resolveVideoProviderDurationTopology({ targetDurationSeconds: 60, durationOptions: OPTIONS }).source)
      .toBe("model_max_duration");
  });
});
