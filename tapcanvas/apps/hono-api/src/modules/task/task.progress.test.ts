import { describe, expect, it } from "vitest";
import { buildTaskProgressSnapshot } from "./task.progress";

const NOW = 1_700_000_100_000;

describe("buildTaskProgressSnapshot", () => {
	it("maps queued / preparing / generating / fetching milestones for videos", () => {
		const baseRaw = {
			response: { created_at: NOW / 1000 - 12, queue_elapsed: 3.4 },
		};

		expect(buildTaskProgressSnapshot({
			kind: "text_to_video", status: "queued", raw: baseRaw, nowMs: NOW,
		})).toEqual({
			stage: "queued",
			progress: 0,
			elapsedSeconds: 12,
			queueElapsedSeconds: 3,
			statusText: "排队中",
		});

		expect(buildTaskProgressSnapshot({
			kind: "text_to_video", status: "running",
			raw: { response: { ...baseRaw.response, progress: 20 } }, nowMs: NOW,
		})).toMatchObject({ stage: "preparing", progress: 20, statusText: "准备生成" });

		expect(buildTaskProgressSnapshot({
			kind: "text_to_video", status: "running",
			raw: { response: { ...baseRaw.response, progress: 40, duration: 15 } }, nowMs: NOW,
		})).toMatchObject({ stage: "generating", progress: 40, statusText: "正在渲染 15 秒视频" });

		expect(buildTaskProgressSnapshot({
			kind: "text_to_video", status: "running",
			raw: { response: { ...baseRaw.response, progress: 85 } }, nowMs: NOW,
		})).toMatchObject({ stage: "fetching", progress: 85, statusText: "已出片，正在取回" });

		expect(buildTaskProgressSnapshot({
			kind: "text_to_video", status: "running",
			raw: { response: { ...baseRaw.response, progress: 60, stage: "downloading" } }, nowMs: NOW,
		})).toMatchObject({ stage: "fetching" });
	});

	it("maps hosting contention to finalizing and omits progress on terminal states", () => {
		expect(buildTaskProgressSnapshot({
			kind: "image_to_video", status: "running",
			raw: { response: { progress: 100 }, hosting: { status: "pending" } }, nowMs: NOW,
		})).toMatchObject({ stage: "finalizing", statusText: "正在收尾" });

		expect(buildTaskProgressSnapshot({
			kind: "text_to_video", status: "succeeded", raw: {}, nowMs: NOW,
		})).toBeNull();
		expect(buildTaskProgressSnapshot({
			kind: "text_to_video", status: "failed", raw: {}, nowMs: NOW,
		})).toBeNull();
	});

	it("uses fixed Phase A milestones for images", () => {
		expect(buildTaskProgressSnapshot({
			kind: "text_to_image", status: "queued", raw: {},
			storedCreatedAt: new Date(NOW - 5_000).toISOString(), nowMs: NOW,
		})).toEqual({
			stage: "queued", progress: 5, elapsedSeconds: 5, queueElapsedSeconds: 0, statusText: "排队中",
		});
		expect(buildTaskProgressSnapshot({
			kind: "image_edit", status: "running", raw: {},
			storedCreatedAt: new Date(NOW - 9_000).toISOString(), nowMs: NOW,
		})).toEqual({
			stage: "preparing", progress: 20, elapsedSeconds: 9, queueElapsedSeconds: 0, statusText: "准备生成",
		});
	});
});
