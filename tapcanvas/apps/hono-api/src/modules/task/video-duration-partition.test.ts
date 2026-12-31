import { describe, expect, it } from "vitest";

import { partitionVideoDurationExact } from "./video-duration-partition";

describe("partitionVideoDurationExact · balanced 偏好（镜头时长策略「均匀」）", () => {
  it("档位能整除目标时全部镜头等长，并取最接近档位中段的那个档位", () => {
    // 档位 4..15，中点 9.5；60 的约数里有 5/6/10/12/15，最接近 9.5 的是 10
    expect(partitionVideoDurationExact({ targetDurationSeconds: 60, durationOptions: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], preference: "balanced" }))
      .toEqual([10, 10, 10, 10, 10, 10]);
    expect(partitionVideoDurationExact({ targetDurationSeconds: 45, durationOptions: [4, 5, 6, 7, 8, 9, 10, 11, 12], preference: "balanced" }))
      .toEqual([9, 9, 9, 9, 9]);
  });

  it("无法整除时退回极差最小的精确拆分，仍然不吸附不取整", () => {
    // 62 秒：没有档位能整除；中点 9.5 → 理想 7 镜，9*6+8=62 极差 1
    const plan = partitionVideoDurationExact({ targetDurationSeconds: 62, durationOptions: [4, 5, 6, 7, 8, 9, 10, 11, 12], preference: "balanced" });
    expect(plan.reduce((sum, value) => sum + value, 0)).toBe(62);
    expect(Math.max(...plan) - Math.min(...plan)).toBeLessThanOrEqual(1);
  });

  it("拼不出精确总时长时抛确定性错误，与其它偏好同一错误码", () => {
    expect(() => partitionVideoDurationExact({ targetDurationSeconds: 7, durationOptions: [5, 10, 15], preference: "balanced" }))
      .toThrow(/video_exact_duration_unsupported:target=7/);
  });

  it("既有两种偏好逐字不变（向后兼容）", () => {
    expect(partitionVideoDurationExact({ targetDurationSeconds: 60, durationOptions: [4, 5, 10, 15] })).toEqual([15, 15, 15, 15]);
    expect(partitionVideoDurationExact({ targetDurationSeconds: 60, durationOptions: [4, 5, 10, 15], preference: "shortest_first" }))
      .toEqual(Array.from({ length: 15 }, () => 4));
    const longest = partitionVideoDurationExact({ targetDurationSeconds: 62, durationOptions: [4, 5, 10, 15], preference: "longest_first" });
    expect(longest.reduce((sum, value) => sum + value, 0)).toBe(62);
    // 最少段数的精确拆分是 7 段（例如 15,15,15,4,4,4,5），且长档尽量靠前
    expect(longest).toHaveLength(7);
    expect(longest.slice(0, 3)).toEqual([15, 15, 15]);
  });
});
