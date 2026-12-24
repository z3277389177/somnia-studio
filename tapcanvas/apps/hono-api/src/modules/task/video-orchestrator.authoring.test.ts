import { describe, expect, it } from "vitest";

import { mergeFilmSpecAuthority } from "./video-orchestrator.authoring.repo";

describe("mergeFilmSpecAuthority", () => {
	it("persists the explicit creative adaptation mode without changing generation preferences", () => {
		const meta: Record<string, unknown> = { videoModel: "model-a", aspect: "16:9", resolution: "480p" };
		expect(mergeFilmSpecAuthority(meta, { deliveryScope: "full_chapter", adaptationMode: "creative" })).toEqual([]);
		expect(meta).toEqual({
			videoModel: "model-a",
			aspect: "16:9",
			resolution: "480p",
			deliveryScope: "full_chapter",
			adaptationMode: "creative",
		});
	});

	it("章级交付范围不覆盖当前生成规格", () => {
    const meta: Record<string, unknown> = {
      videoModel: "doubao-seedance-2.5",
      aspect: "16:9",
      resolution: "480p",
      targetDurationSeconds: 30,
    };
    expect(mergeFilmSpecAuthority(meta, { deliveryScope: "full_chapter" })).toEqual([]);
    expect(meta).toEqual({
      videoModel: "doubao-seedance-2.5",
      aspect: "16:9",
      resolution: "480p",
      deliveryScope: "full_chapter",
    });
  });

  it("指定时长只覆盖交付范围和总时长", () => {
    const meta: Record<string, unknown> = { aspect: "16:9", resolution: "480p" };
    expect(mergeFilmSpecAuthority(meta, {
      deliveryScope: "opening_duration",
      targetDurationSeconds: 60,
    })).toEqual([]);
    expect(meta).toEqual({
      aspect: "16:9",
      resolution: "480p",
      deliveryScope: "opening_duration",
      targetDurationSeconds: 60,
    });
  });
});
