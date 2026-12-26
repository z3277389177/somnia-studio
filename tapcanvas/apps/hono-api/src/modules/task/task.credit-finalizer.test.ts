import { beforeEach, describe, expect, it, vi } from "vitest";

import type { WorkerEnv } from "../../types";

const mocks = vi.hoisted(() => ({
	queryAll: vi.fn(),
	getVendorTaskRefByTaskId: vi.fn(),
	fetchTaskResultForPolling: vi.fn(),
	upsertTaskResult: vi.fn(),
	upsertTaskStatus: vi.fn(),
	tryReleaseTeamCreditsOnce: vi.fn(),
	settleTeamCreditsOnSuccess: vi.fn(),
	releaseTeamCreditsOnFailure: vi.fn(),
	resolveTeamCreditsCostForTask: vi.fn(),
}));

vi.mock("../../db/db", () => ({
	queryAll: mocks.queryAll,
}));

vi.mock("../team/team.repo", () => ({
	tryReleaseTeamCreditsOnce: mocks.tryReleaseTeamCreditsOnce,
}));

vi.mock("../team/team.service", () => ({
	settleTeamCreditsOnSuccess: mocks.settleTeamCreditsOnSuccess,
	releaseTeamCreditsOnFailure: mocks.releaseTeamCreditsOnFailure,
}));

vi.mock("../billing/billing.service", () => ({
	resolveTeamCreditsCostForTask: mocks.resolveTeamCreditsCostForTask,
}));

vi.mock("./vendor-task-refs.repo", () => ({
	getVendorTaskRefByTaskId: mocks.getVendorTaskRefByTaskId,
}));

vi.mock("./task-result.repo", () => ({
	upsertTaskResult: mocks.upsertTaskResult,
}));

vi.mock("./task-status.repo", () => ({
	upsertTaskStatus: mocks.upsertTaskStatus,
}));

vi.mock("./task.polling", () => ({
	fetchTaskResultForPolling: mocks.fetchTaskResultForPolling,
	isPermanentUpstreamTaskError: (status: number) => status === 400 || status === 403 || status === 404 || status === 422,
}));

vi.mock("./task.billing", async (importOriginal) => ({
	...(await importOriginal<typeof import("./task.billing")>()),
	extractBillingSpecKeyFromTaskRaw: () => null,
}));

import { runCreditTaskFinalizer } from "./task.credit-finalizer";

const TASK_ID = "video-task-1";
const USER_ID = "user-1";
const RESERVED = 10;

function env(): WorkerEnv {
	return { DB: {} } as unknown as WorkerEnv;
}

function reservationRow(ageMs = 0) {
	return {
		teamId: "team-1",
		taskId: TASK_ID,
		taskKind: "text_to_video",
		userId: USER_ID,
		reserved: RESERVED,
		deducted: 0,
		released: 0,
		createdAt: new Date(Date.now() - ageMs).toISOString(),
		note: "vendor:muse model:muse-video spec:video:720p:6s",
		apiKeyId: null,
	};
}

function upstreamResult(status: "succeeded" | "failed") {
	return {
		ok: true,
		vendor: "muse",
		result: {
			id: TASK_ID,
			kind: "text_to_video",
			status,
			assets: status === "succeeded" ? [{ type: "video", url: "https://assets.example.com/clip.mp4" }] : [],
			raw: { provider: "muse_pool", vendor: "muse", model: "muse-video" },
		},
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.queryAll.mockResolvedValue([reservationRow()]);
	mocks.getVendorTaskRefByTaskId.mockResolvedValue({ vendor: "muse", pid: TASK_ID });
	mocks.resolveTeamCreditsCostForTask.mockResolvedValue(RESERVED);
	mocks.tryReleaseTeamCreditsOnce.mockResolvedValue({ released: true });
	mocks.settleTeamCreditsOnSuccess.mockResolvedValue(undefined);
	mocks.releaseTeamCreditsOnFailure.mockResolvedValue(undefined);
	mocks.upsertTaskResult.mockResolvedValue(undefined);
	mocks.upsertTaskStatus.mockResolvedValue(undefined);
});

describe("credit task finalizer", () => {
	it("有 pid 且上游成功时按预留金额结算，不释放", async () => {
		mocks.fetchTaskResultForPolling.mockResolvedValue(upstreamResult("succeeded"));

		const summary = await runCreditTaskFinalizer(env());

		expect(summary).toMatchObject({ scanned: 1, polled: 1, orphanReleased: 0, errors: 0 });
		expect(mocks.resolveTeamCreditsCostForTask).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
			taskKind: "text_to_video",
			modelKey: "muse-video",
			specKey: "video:720p:6s",
		}));
		expect(mocks.settleTeamCreditsOnSuccess).toHaveBeenCalledWith(expect.anything(), USER_ID, expect.objectContaining({
			taskId: TASK_ID,
			taskKind: "text_to_video",
			amount: RESERVED,
		}));
		expect(mocks.releaseTeamCreditsOnFailure).not.toHaveBeenCalled();
		expect(mocks.tryReleaseTeamCreditsOnce).not.toHaveBeenCalled();
	});

	it("无 pid 且预留超龄时仍按孤儿释放", async () => {
		mocks.queryAll.mockResolvedValue([reservationRow(11 * 60_000)]);
		mocks.getVendorTaskRefByTaskId.mockResolvedValue({ vendor: "muse", pid: null });

		const summary = await runCreditTaskFinalizer(env());

		expect(summary.orphanReleased).toBe(1);
		expect(mocks.tryReleaseTeamCreditsOnce).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
			taskId: TASK_ID,
			amount: RESERVED,
			note: "finalizer:orphan_release",
		}));
		expect(mocks.fetchTaskResultForPolling).not.toHaveBeenCalled();
		expect(mocks.settleTeamCreditsOnSuccess).not.toHaveBeenCalled();
		expect(mocks.releaseTeamCreditsOnFailure).not.toHaveBeenCalled();
	});

	it("有 pid 的异步生图任务成功时按备注模型结算", async () => {
		mocks.queryAll.mockResolvedValue([{
			...reservationRow(),
			taskKind: "text_to_image",
			note: "vendor:muse model:muse-image spec:image:1k",
		}]);
		mocks.getVendorTaskRefByTaskId.mockResolvedValue({ vendor: "muse", pid: "pool-img-1" });
		mocks.fetchTaskResultForPolling.mockResolvedValue({
			ok: true,
			vendor: "muse",
			result: {
				id: TASK_ID, kind: "text_to_image", status: "succeeded",
				assets: [{ type: "image", url: "https://assets.example.com/cat.png" }],
				raw: { provider: "muse_pool", vendor: "muse", response: {} },
			},
		});

		await runCreditTaskFinalizer(env());

		expect(mocks.getVendorTaskRefByTaskId).toHaveBeenCalledWith(expect.anything(), USER_ID, "image", TASK_ID);
		expect(mocks.resolveTeamCreditsCostForTask).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
			taskKind: "text_to_image", modelKey: "muse-image", specKey: "image:1k",
		}));
		expect(mocks.settleTeamCreditsOnSuccess).toHaveBeenCalledWith(expect.anything(), USER_ID, expect.objectContaining({
			taskId: TASK_ID, taskKind: "text_to_image", amount: RESERVED,
		}));
	});

	it("轮询拿到 404 时按失败释放预留并标记终态", async () => {
		mocks.fetchTaskResultForPolling.mockRejectedValue(Object.assign(new Error("muse 调用失败: 404"), { status: 404 }));

		const summary = await runCreditTaskFinalizer(env());

		expect(summary.errors).toBe(1);
		expect(mocks.releaseTeamCreditsOnFailure).toHaveBeenCalledWith(expect.anything(), USER_ID, expect.objectContaining({
			taskId: TASK_ID, taskKind: "text_to_video",
		}));
		expect(mocks.upsertTaskStatus).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
			taskId: TASK_ID, status: "failed", data: expect.objectContaining({ reason: "poll_failed_terminal" }),
		}));
	});

	it("有 pid 且上游失败时释放预留", async () => {
		mocks.fetchTaskResultForPolling.mockResolvedValue(upstreamResult("failed"));

		await runCreditTaskFinalizer(env());

		expect(mocks.releaseTeamCreditsOnFailure).toHaveBeenCalledWith(expect.anything(), USER_ID, expect.objectContaining({
			taskId: TASK_ID,
			taskKind: "text_to_video",
		}));
		expect(mocks.settleTeamCreditsOnSuccess).not.toHaveBeenCalled();
		expect(mocks.tryReleaseTeamCreditsOnce).not.toHaveBeenCalled();
	});
});
