import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";

const { getProjectForUserAccess, listProjectCreditRows, summarizeProjectCredits, getMyTeam, listCreditDeductCategoryRows } = vi.hoisted(() => ({
	getProjectForUserAccess: vi.fn(),
	listProjectCreditRows: vi.fn(),
	summarizeProjectCredits: vi.fn(),
	getMyTeam: vi.fn(),
	listCreditDeductCategoryRows: vi.fn(),
}));

vi.mock("../project/project.repo", () => ({ getProjectForUserAccess }));
vi.mock("../team/team.service", () => ({ getMyTeam }));
vi.mock("../product/product.service", () => ({ listProductsForCatalog: vi.fn() }));
vi.mock("./account.settings", () => ({ readAccountSettings: vi.fn(), resolveConfiguredPlatformOwnerId: vi.fn() }));
vi.mock("../team/team-credit-batch.service", () => ({ grantTeamCreditsInTransaction: vi.fn() }));
vi.mock("./account.repo", async (importOriginal) => {
	const original = await importOriginal<typeof import("./account.repo")>();
	return { ...original, listProjectCreditRows, summarizeProjectCredits, listCreditDeductCategoryRows };
});

import { categorizeCreditTaskKind } from "./account.credit-categories";
import { getCreditCategorySummary, listProjectCredits } from "./account.service";

function createContext(): AppContext {
	return {
		env: { DB: {} } as AppContext["env"],
		get: () => undefined,
	} as unknown as AppContext;
}

describe("credit category classification", () => {
	it.each([
		["agents_chat", "chat"],
		["chat", "chat"],
		["prompt_refine", "chat"],
		["text_to_image", "image"],
		["image_edit", "image"],
		["image_to_video", "video"],
		["text_to_video", "video"],
		["video_enhance", "video"],
		["video_compose", "compose"],
		["oneclickfilm", "compose"],
		["text_to_audio", "other"],
		[null, "other"],
	])("classifies %s as %s", (taskKind, expected) => {
		expect(categorizeCreditTaskKind(taskKind)).toBe(expected);
	});
});

describe("project credit detail aggregation", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		getMyTeam.mockResolvedValue({ team: { id: "team-personal" } });
		summarizeProjectCredits.mockResolvedValue({
			frozen_credits: 12,
			deducted_credits: 30,
			released_credits: 8,
			settling_count: 1,
			settled_count: 2,
			failed_task_count: 1,
		});
	});

	it("rejects a project the user cannot access", async () => {
		getProjectForUserAccess.mockResolvedValue(null);
		await expect(listProjectCredits(createContext(), "user-1", "project-x", undefined, 20))
			.rejects.toMatchObject({ code: "project_not_found", status: 404 });
		expect(listProjectCreditRows).not.toHaveBeenCalled();
	});

	it("aggregates rows for the personal team and exposes settlement/retry metadata", async () => {
		getProjectForUserAccess.mockResolvedValue({ id: "project-1", name: "雨夜短片", team_id: null });
		listProjectCreditRows.mockResolvedValue([
			{
				id: "ledger-1",
				team_id: "team-personal",
				entry_type: "deduct",
				amount: 6,
				task_id: "task_1",
				task_kind: "text_to_image",
				actor_user_id: "user-1",
				note: "vendor:muse",
				created_at: "2026-12-30T10:00:00.000Z",
				settles_reservation: true,
				settlement_state: "settled",
				task_status: "failed",
				node_id: "node-1",
				workflow_execution_id: "exec-1",
				failure_reason: "muse 请求超时",
			},
			{
				id: "ledger-2",
				team_id: "team-personal",
				entry_type: "reserve",
				amount: 12,
				task_id: "task_2",
				task_kind: "text_to_video",
				actor_user_id: "user-1",
				note: null,
				created_at: "2026-12-30T09:00:00.000Z",
				settles_reservation: false,
				settlement_state: "settling",
				task_status: null,
				node_id: null,
				workflow_execution_id: null,
				failure_reason: null,
			},
		]);

		const result = await listProjectCredits(createContext(), "user-1", "project-1", undefined, 20);

		expect(listProjectCreditRows).toHaveBeenCalledWith("team-personal", "project-1", undefined, 20);
		expect(result.project).toEqual({ id: "project-1", name: "雨夜短片" });
		expect(result.summary).toEqual({
			frozenCredits: 12,
			deductedCredits: 30,
			releasedCredits: 8,
			settlingCount: 1,
			settledCount: 2,
			failedTaskCount: 1,
		});
		expect(result.nextCursor).toBeNull();
		expect(result.items[0]).toMatchObject({
			id: "ledger-1",
			settlementState: "settled",
			category: "image",
			taskStatus: "failed",
			nodeId: "node-1",
			workflowExecutionId: "exec-1",
			failureReason: "muse 请求超时",
		});
		expect(result.items[1]).toMatchObject({
			settlementState: "settling",
			category: "video",
			taskStatus: null,
		});
	});

	it("pages rows and uses the shared project team when the project is team-shared", async () => {
		getProjectForUserAccess.mockResolvedValue({ id: "project-1", name: "团队项目", team_id: "team-shared" });
		listProjectCreditRows.mockResolvedValue([
			{ id: "ledger-1", team_id: "team-shared", entry_type: "deduct", amount: 1, task_id: null, task_kind: "chat", actor_user_id: null, note: null, created_at: "2026-12-30T10:00:00.000Z", settles_reservation: false, settlement_state: "settled", task_status: null, node_id: null, workflow_execution_id: null, failure_reason: null },
			{ id: "ledger-2", team_id: "team-shared", entry_type: "deduct", amount: 1, task_id: null, task_kind: "chat", actor_user_id: null, note: null, created_at: "2026-12-30T09:00:00.000Z", settles_reservation: false, settlement_state: "settled", task_status: null, node_id: null, workflow_execution_id: null, failure_reason: null },
		]);

		const result = await listProjectCredits(createContext(), "user-1", "project-1", undefined, 1);

		expect(getMyTeam).not.toHaveBeenCalled();
		expect(listProjectCreditRows).toHaveBeenCalledWith("team-shared", "project-1", undefined, 1);
		expect(result.items).toHaveLength(1);
		expect(result.nextCursor).toBe("ledger-1");
	});
});

describe("account credit category summary", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		getMyTeam.mockResolvedValue({ team: { id: "team-personal" } });
	});

	it("aggregates deducted credits into the five fixed categories", async () => {
		listCreditDeductCategoryRows.mockResolvedValue([
			{ task_kind: "agents_chat", credits: 10, entries: 2 },
			{ task_kind: "text_to_image", credits: 5, entries: 1 },
			{ task_kind: "text_to_video", credits: 20, entries: 1 },
			{ task_kind: "video_compose", credits: 7, entries: 1 },
			{ task_kind: "text_to_audio", credits: 3, entries: 1 },
			{ task_kind: null, credits: 1, entries: 1 },
		]);

		const result = await getCreditCategorySummary(createContext(), "user-1");

		expect(result.totalCredits).toBe(46);
		expect(result.categories).toEqual([
			{ key: "chat", label: "对话", credits: 10, entries: 2 },
			{ key: "image", label: "生图", credits: 5, entries: 1 },
			{ key: "video", label: "生视频", credits: 20, entries: 1 },
			{ key: "compose", label: "合成", credits: 7, entries: 1 },
			{ key: "other", label: "其他", credits: 4, entries: 2 },
		]);
	});
});
