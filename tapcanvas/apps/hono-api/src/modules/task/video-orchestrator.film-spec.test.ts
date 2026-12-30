import { describe, expect, it } from "vitest";

import {
  freezeWorkflowVideoDurationPlan,
  parseFrozenWorkflowVideoDurationPlan,
  parseWorkflowVideoDeliveryDurationPlan,
  buildVideoDeliveryContract,
} from "../execution/execution.video-workflow-contract";
import { validateStoryPlan } from "./video-orchestrator.orchestrate";

const executionContract = {
  videoReferenceNodeIds: [],
  assetObjectContracts: [],
  continuityMode: "editorial_cut" as const,
};
const base = {
  runId: "run-film-spec",
  targetDurationSeconds: 60,
  videoModel: "doubao-seedance-2-0-260128",
  clips: [
    { ...executionContract, clipPrompt: "镜0", durationSeconds: 15 },
    { ...executionContract, clipPrompt: "镜1", durationSeconds: 15 },
    { ...executionContract, clipPrompt: "镜2", durationSeconds: 15 },
    { ...executionContract, clipPrompt: "镜3", durationSeconds: 15 },
  ],
};
const OPTIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

describe("validateStoryPlan · 成片治理合同（T20）", () => {
  it("缺省不写 filmMode / 策略字段，旧行为逐字等价", () => {
    const plan = validateStoryPlan(base);
    expect("filmMode" in plan).toBe(false);
    expect("shotDurationStrategy" in plan).toBe(false);
  });

  it("解析 filmMode 与镜头时长策略；custom 必须带每镜秒数", () => {
    expect(validateStoryPlan({ ...base, filmMode: "quick", shotDurationStrategy: "uniform" }))
      .toMatchObject({ filmMode: "quick", shotDurationStrategy: "uniform" });
    expect(validateStoryPlan({ ...base, shotDurationStrategy: "custom", customShotSeconds: 15 }))
      .toMatchObject({ shotDurationStrategy: "custom", customShotSeconds: 15 });
    expect(() => validateStoryPlan({ ...base, filmMode: "turbo" })).toThrow(/不支持的成片模式/);
    expect(() => validateStoryPlan({ ...base, shotDurationStrategy: "custom" })).toThrow(/必须填写|正整数秒数/);
    expect(() => validateStoryPlan({ ...base, shotDurationStrategy: "uniform", customShotSeconds: 15 }))
      .toThrow(/只有自定义秒数策略才允许填写/);
  });

  it("不支持的组合 → 中文错误：快切×连续长镜、慢叙/均匀×蒙太奇", () => {
    expect(() => validateStoryPlan({ ...base, editingStyle: "continuous", shotDurationStrategy: "fast_cut" }))
      .toThrow(/「快切」与拆段语态 continuous/);
    expect(() => validateStoryPlan({ ...base, editingStyle: "montage", shotDurationStrategy: "slow_narrative" }))
      .toThrow(/「慢叙」与拆段语态 montage/);
    expect(() => validateStoryPlan({ ...base, editingStyle: "montage", shotDurationStrategy: "uniform" }))
      .toThrow(/「均匀」与拆段语态 montage/);
    expect(() => validateStoryPlan({ ...base, editingStyle: "cut", shotDurationStrategy: "fast_cut" })).not.toThrow();
    expect(() => validateStoryPlan({ ...base, editingStyle: "montage", shotDurationStrategy: "fast_cut" })).not.toThrow();
  });
});

describe("受理时长计划 · 镜头时长策略随计划冻结并可回读", () => {
  it("策略驱动的计划带 shot_duration_strategy 拓扑；freeze → parse 往返一致", () => {
    const frozen = freezeWorkflowVideoDurationPlan({
      targetDurationSeconds: 60, modelKey: "seedance", durationOptions: OPTIONS, shotDurationStrategy: "uniform",
    });
    expect(frozen.shotDurationStrategy).toBe("uniform");
    expect(frozen.providerSubmissionTopology).toMatchObject({
      source: "shot_duration_strategy", expectedClipCount: 6, minimumClipDurations: [10, 10, 10, 10, 10, 10],
    });
    expect(parseFrozenWorkflowVideoDurationPlan(JSON.parse(JSON.stringify(frozen)))).toEqual(frozen);
  });

  it("自定义秒数等价于用户逐镜指定；custom 缺秒数直接拒绝", () => {
    const frozen = freezeWorkflowVideoDurationPlan({
      targetDurationSeconds: 52, modelKey: "seedance", durationOptions: OPTIONS, shotDurationStrategy: "custom", customShotSeconds: 12,
    });
    expect(frozen.customShotSeconds).toBe(12);
    expect(frozen.providerSubmissionTopology).toMatchObject({ source: "user_clip_durations", minimumClipDurations: [12, 12, 12, 12, 4] });
    expect(parseFrozenWorkflowVideoDurationPlan(JSON.parse(JSON.stringify(frozen)))).toEqual(frozen);
    expect(() => freezeWorkflowVideoDurationPlan({
      targetDurationSeconds: 52, modelKey: "seedance", durationOptions: OPTIONS, shotDurationStrategy: "custom",
    })).toThrow(/custom_shot_seconds_required/);
  });

  it("无策略时逐字等价旧计划（不冻结拓扑、无策略字段）", () => {
    const frozen = freezeWorkflowVideoDurationPlan({ targetDurationSeconds: 60, modelKey: "seedance", durationOptions: OPTIONS });
    expect("shotDurationStrategy" in frozen).toBe(false);
    expect(frozen.providerSubmissionTopology).toBeUndefined();
    expect(parseFrozenWorkflowVideoDurationPlan(JSON.parse(JSON.stringify(frozen)))).toEqual(frozen);
  });

  it("交付合同透出策略字段，回读时保留", () => {
    const plan = parseFrozenWorkflowVideoDurationPlan(JSON.parse(JSON.stringify(freezeWorkflowVideoDurationPlan({
      targetDurationSeconds: 60, modelKey: "seedance", durationOptions: OPTIONS, shotDurationStrategy: "fast_cut",
    }))))!;
    const contract = buildVideoDeliveryContract({
      executionId: "exec-1", workflowKey: "one-click-production/v1", executionScope: "media_delivery",
      canvasFacts: { nodes: [] }, durationPlan: plan,
    });
    expect(contract.shotDurationStrategy).toBe("fast_cut");
    expect(parseWorkflowVideoDeliveryDurationPlan(contract)).toMatchObject({
      shotDurationStrategy: "fast_cut",
      providerSubmissionTopology: { source: "shot_duration_strategy", expectedClipCount: 15 },
    });
  });
});
