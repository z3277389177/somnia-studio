import { describe, expect, it } from "vitest";

import { validateStoryPlan } from "./video-orchestrator.orchestrate";

describe("validateStoryPlan 透传 blocking 字段", () => {
  it("clips[].spatialBlocking / blockingFrameNodeId 原样透传", () => {
    const plan = validateStoryPlan({
      runId: "r1",
      videoModel: "doubao-seedance-2-0-260128",
      targetDurationSeconds: 10,
      clips: [
        {
          clipPrompt: "推门进屋",
          spatialBlocking: true,
          blockingFrameNodeId: "blk-1",
          videoReferenceNodeIds: [],
          assetObjectContracts: [],
          continuityMode: "editorial_cut",
        },
        {
          clipPrompt: "窗前点烟",
          videoReferenceNodeIds: [],
          assetObjectContracts: [],
          continuityMode: "editorial_cut",
        },
      ],
    });
    expect(plan.clips[0]?.spatialBlocking).toBe(true);
    expect(plan.clips[0]?.blockingFrameNodeId).toBe("blk-1");
    expect(plan.clips[1]?.spatialBlocking).toBeUndefined();
    expect(plan.clips[1]?.blockingFrameNodeId).toBeUndefined();
  });
});
