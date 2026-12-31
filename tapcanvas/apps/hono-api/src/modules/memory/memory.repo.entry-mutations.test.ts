import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "../../types";

const row = {
	id: "memory-1",
	user_id: "user-1",
	scope_type: "project",
	scope_id: "project-1",
	memory_type: "domain_fact",
	title: "旧标题",
	summary_text: "旧摘要",
	content_json: "{}",
	source_kind: "manual",
	source_id: null,
	importance: 0.8,
	status: "active",
	created_at: "2026-12-30T00:00:00.000Z",
	updated_at: "2026-12-30T00:00:00.000Z",
};

const dbMocks = vi.hoisted(() => ({
	execute: vi.fn(async (_db: unknown, _sql: string, _bindings: unknown[] = []): Promise<void> => undefined),
	queryOne: vi.fn(),
	queryAll: vi.fn(),
}));

vi.mock("../../db/db", () => dbMocks);

import { deleteMemoryEntry, ensureMemorySchema, updateMemoryEntry } from "./memory.repo";

const db = {} as unknown as PrismaClient;

// ensureMemorySchema 是模块级一次性建表；先跑掉它，后面的 execute 断言才只剩被测语句。
beforeAll(async () => {
	await ensureMemorySchema(db);
});

describe("updateMemoryEntry", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		dbMocks.queryAll.mockResolvedValue([]);
	});

	it("只拼接传入的字段并带 user_id 兜底，tags 替换为去重后的新集合", async () => {
		dbMocks.queryOne
			.mockResolvedValueOnce(row)
			.mockResolvedValueOnce({ ...row, title: "新标题", status: "archived" });
		const result = await updateMemoryEntry(db, "user-1", "memory-1", {
			title: " 新标题 ",
			status: "archived",
			tags: ["a", " b ", "a", ""],
		});

		expect(result?.title).toBe("新标题");
		expect(result?.status).toBe("archived");
		const updateCall = dbMocks.execute.mock.calls.find((call) => String(call[1]).includes("UPDATE memory_entries"))!;
		expect(updateCall![1]).toContain("title = ?");
		expect(updateCall![1]).toContain("status = ?");
		expect(updateCall![1]).not.toContain("summary_text = ?");
		expect(updateCall![1]).toContain("WHERE id = ? AND user_id = ?");
		expect(updateCall![2]).toEqual([expect.any(String), "新标题", "archived", "memory-1", "user-1"]);
		expect(dbMocks.execute).toHaveBeenCalledWith(db, "DELETE FROM memory_entry_tags WHERE memory_id = ?", ["memory-1"]);
		const tagInserts = dbMocks.execute.mock.calls.filter((call) => String(call[1]).includes("INSERT INTO memory_entry_tags"));
		expect(tagInserts.map((call) => (call[2] as unknown[])[2])).toEqual(["a", "b"]);
	});

	it("只改标签时不发 UPDATE，只重写标签", async () => {
		dbMocks.queryOne.mockResolvedValue(row);
		await updateMemoryEntry(db, "user-1", "memory-1", { tags: ["x"] });
		expect(dbMocks.execute.mock.calls.some((call) => String(call[1]).includes("UPDATE memory_entries"))).toBe(false);
	});

	it("条目不属于该用户时返回 null 且不写", async () => {
		dbMocks.queryOne.mockResolvedValue(null);
		const result = await updateMemoryEntry(db, "user-2", "memory-1", { title: "x" });
		expect(result).toBeNull();
		expect(dbMocks.execute).not.toHaveBeenCalled();
	});
});

describe("deleteMemoryEntry", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("确认归属后按 tags → links → entry 顺序级联删除", async () => {
		dbMocks.queryOne.mockResolvedValue({ id: "memory-1" });
		const deleted = await deleteMemoryEntry(db, "user-1", "memory-1");

		expect(deleted).toBe(true);
		expect(dbMocks.execute.mock.calls.map((call) => call[1])).toEqual([
			"DELETE FROM memory_entry_tags WHERE memory_id = ?",
			"DELETE FROM memory_links WHERE memory_id = ?",
			"DELETE FROM memory_entries WHERE id = ? AND user_id = ?",
		]);
	});

	it("条目不属于该用户时不动任何表", async () => {
		dbMocks.queryOne.mockResolvedValue(null);
		const deleted = await deleteMemoryEntry(db, "user-2", "memory-1");
		expect(deleted).toBe(false);
		expect(dbMocks.execute).not.toHaveBeenCalled();
	});
});
