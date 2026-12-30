import { expect, it, vi } from "vitest";
import type { PrismaClient } from "../../types";
import { ensureChapterSchema } from "./chapter.repo";

it("章节和分镜的初始化共用各自的事务连接，提交失败后可以重试", async () => {
	const tx = { $executeRawUnsafe: vi.fn(), $queryRawUnsafe: vi.fn().mockResolvedValue([{ count: 1 }]) };
	const transaction = vi.fn(async (work: (client: typeof tx) => Promise<void>) => {
		await work(tx);
		if (transaction.mock.calls.length === 2) throw new Error("commit failed");
	});
	const db = { $transaction: transaction } as unknown as PrismaClient;
	await expect(ensureChapterSchema(db)).rejects.toThrow("commit failed");
	await Promise.all([ensureChapterSchema(db), ensureChapterSchema(db)]);
	expect(transaction).toHaveBeenCalledTimes(3);
	const locks = tx.$executeRawUnsafe.mock.calls.filter(([sql]) => sql.includes("advisory"));
	expect(locks.map(([sql, namespace, key]) => [sql.includes("pg_advisory_xact_lock"), namespace, key]))
		.toEqual([[true, 42001, 1], [true, 42001, 2], [true, 42001, 2]]);
});
