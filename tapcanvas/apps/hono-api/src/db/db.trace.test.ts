import { describe, expect, it, vi } from "vitest";
import { runWithRequestTrace } from "../trace-context";
import { execute, queryAll, redactSqlTemplate } from "./db";

type CapturedEvent = { stage: string; meta?: Record<string, unknown> };

function makeTraceContext(options?: { requestId?: string; dbSlowThresholdMs?: number }) {
	const events: CapturedEvent[] = [];
	const ctx = {
		requestId: options?.requestId ?? "req-db-1",
		startedAtMs: Date.now(),
		dbSlowThresholdMs: options?.dbSlowThresholdMs ?? 500,
		appendEvent: (stage: string, meta?: Record<string, unknown> | null) => {
			events.push({ stage, meta: meta ?? undefined });
		},
	};
	return { ctx, events };
}

describe("db.ts AsyncLocalStorage 追踪（CESH-143）", () => {
	it("慢 SQL 记录脱敏模板与耗时，不记录绑定参数", async () => {
		const { ctx, events } = makeTraceContext({ dbSlowThresholdMs: 1 });
		const db = {
			$queryRawUnsafe: vi.fn(async () => {
				await new Promise((resolve) => setTimeout(resolve, 15));
				return [{ id: "u1" }];
			}),
			$executeRawUnsafe: vi.fn(async () => 1),
		};
		const rows = await runWithRequestTrace(ctx, () =>
			queryAll(
				db as never,
				"SELECT * FROM users WHERE email = ? AND note = 'literal-secret'",
				["secret@example.com"],
			),
		);
		expect(rows).toEqual([{ id: "u1" }]);
		expect(events).toHaveLength(1);
		expect(events[0].stage).toBe("db:slow");
		expect(events[0].meta?.sql).toBe(
			"SELECT * FROM users WHERE email = $1 AND note = '?'",
		);
		expect(events[0].meta?.sql).not.toContain("secret@example.com");
		expect(events[0].meta?.sql).not.toContain("literal-secret");
		expect(typeof events[0].meta?.durationMs).toBe("number");
		expect(events[0].meta?.thresholdMs).toBe(1);
		expect(Object.keys(events[0].meta ?? {}).sort()).toEqual(["durationMs", "sql", "thresholdMs"]);
	});

	it("慢阈值以下不记录事件", async () => {
		const { ctx, events } = makeTraceContext({ dbSlowThresholdMs: 500 });
		const db = {
			$queryRawUnsafe: vi.fn(async () => [{ id: "u1" }]),
			$executeRawUnsafe: vi.fn(async () => 1),
		};
		await runWithRequestTrace(ctx, () => queryAll(db as never, "SELECT * FROM users WHERE id = ?", ["u1"]));
		expect(events).toEqual([]);
	});

	it("失败 SQL 记录 db:error 且错误摘要脱敏", async () => {
		const { ctx, events } = makeTraceContext();
		const db = {
			$queryRawUnsafe: vi.fn(async () => {
				throw new Error("duplicate key value violates unique constraint token=abc123 secret");
			}),
			$executeRawUnsafe: vi.fn(async () => {
				throw Object.assign(new Error("update failed password=hunter2"), { code: "P2010" });
			}),
		};
		await expect(
			runWithRequestTrace(ctx, () =>
				queryAll(db as never, "SELECT * FROM users WHERE email = ?", ["victim@example.com"]),
			),
		).rejects.toThrow("duplicate key");
		await expect(
			runWithRequestTrace(ctx, () =>
				execute(db as never, "UPDATE users SET password_hash = ? WHERE email = ?", ["hash-secret", "victim@example.com"]),
			),
		).rejects.toThrow("update failed");

		expect(events).toHaveLength(2);
		expect(events[0].stage).toBe("db:error");
		expect(events[0].meta?.sql).toBe("SELECT * FROM users WHERE email = $1");
		expect(events[0].meta?.error).toContain("token=***");
		expect(events[0].meta?.error).not.toContain("abc123");
		expect(events[0].meta?.error).not.toContain("victim@example.com");

		expect(events[1].stage).toBe("db:error");
		expect(events[1].meta?.sql).toBe("UPDATE users SET password_hash = $1 WHERE email = $2");
		expect(events[1].meta?.error).toContain("P2010");
		expect(events[1].meta?.error).toContain("password=***");
		expect(events[1].meta?.error).not.toContain("hunter2");
		expect(events[1].meta?.error).not.toContain("hash-secret");
	});

	it("无请求上下文时不产生事件（既有行为不变）", async () => {
		const db = {
			$queryRawUnsafe: vi.fn(async () => [{ id: "u1" }]),
			$executeRawUnsafe: vi.fn(async () => 1),
		};
		await queryAll(db as never, "SELECT * FROM users WHERE id = ?", ["u1"]);
		await execute(db as never, "UPDATE users SET name = ? WHERE id = ?", ["x", "u1"]);
		expect(db.$queryRawUnsafe).toHaveBeenCalledWith("SELECT * FROM users WHERE id = $1", "u1");
		expect(db.$executeRawUnsafe).toHaveBeenCalledWith("UPDATE users SET name = $1 WHERE id = $2", "x", "u1");
	});

	it("redactSqlTemplate 折叠空白并截断超长 SQL", () => {
		expect(redactSqlTemplate("SELECT   *\n FROM users WHERE a = 'x'")).toBe(
			"SELECT * FROM users WHERE a = '?'",
		);
		const long = redactSqlTemplate(`SELECT ${"a, ".repeat(400)} 1`);
		expect(long).toContain("truncated,len=");
	});
});
