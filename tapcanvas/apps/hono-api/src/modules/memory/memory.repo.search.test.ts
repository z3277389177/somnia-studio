import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "../../types";

const dbMocks = vi.hoisted(() => ({
	execute: vi.fn(async (_db: unknown, _sql: string, _bindings: unknown[] = []): Promise<void> => undefined),
	queryOne: vi.fn(),
	queryAll: vi.fn(),
}));

vi.mock("../../db/db", () => dbMocks);

import { ensureMemorySchema, searchMemoryEntries } from "./memory.repo";

const db = {} as unknown as PrismaClient;

beforeAll(async () => {
	await ensureMemorySchema(db);
});

describe("searchMemoryEntries", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		dbMocks.queryAll.mockResolvedValue([]);
	});

	it("中文关键词同时按标题 / 摘要 / 内容子串与标签匹配", async () => {
		await searchMemoryEntries(db, "user-1", { query: "青橙", limit: 20 });

		const [, sql, bindings] = dbMocks.queryAll.mock.calls[0] as [unknown, string, unknown[]];
		expect(sql).toContain("LOWER(COALESCE(memory_entries.title, '')) LIKE ?");
		expect(sql).toContain("LOWER(COALESCE(memory_entries.summary_text, '')) LIKE ?");
		expect(sql).toContain("LOWER(COALESCE(memory_entries.content_json, '')) LIKE ?");
		// 绑定顺序必须与 SQL 文本一致：SELECT 排名参数在最前，随后是 WHERE 参数，最后 LIMIT。
		expect(bindings[0]).toBe("青橙");
		expect(bindings[1]).toBe("user-1");
		expect(bindings[2]).toBe("active");
		expect(bindings.filter((value) => value === "%青橙%")).toHaveLength(4);
		expect(bindings.at(-1)).toBe(20);
	});
});
