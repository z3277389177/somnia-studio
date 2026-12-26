import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "../../types";

const dbMocks = vi.hoisted(() => ({
	execute: vi.fn(),
	queryAll: vi.fn(),
	queryOne: vi.fn(),
}));

vi.mock("../../db/db", () => ({
	execute: dbMocks.execute,
	executeWithChanges: vi.fn(),
	queryAll: dbMocks.queryAll,
	queryOne: dbMocks.queryOne,
}));

vi.mock("./execution-trace-schema", () => ({
	assertExecutionTraceSchemaReady: vi.fn(async (): Promise<void> => undefined),
}));

import { ensurePublicChatSessionSchema } from "../apiKey/public-chat-session.repo";
import {
	appendHomeChatSessionTurn,
	buildHomeTurnMessageIds,
	deleteHomeChatSession,
	ensureMemorySchema,
	getHomeChatSession,
	listHomeChatSessions,
	persistConversationTurn,
	renameHomeChatSession,
} from "./memory.repo";

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";
const SESSION_KEY = "home:11111111-1111-4111-8111-111111111111";
const SUBMITTED_AT = "2026-12-24T02:00:00.000Z";
const REFERENCE_URL = "http://127.0.0.1:8788/assets/local/uploads/user/u/20261224/ref.png";
const IMAGE_URL = "http://127.0.0.1:8788/assets/local/gen/images/u/20261224/out.png";

const sessionRow = {
	id: "session-1",
	user_id: USER_ID,
	session_key: SESSION_KEY,
	title: null,
	created_at: SUBMITTED_AT,
	updated_at: SUBMITTED_AT,
};

// 事务内拿到的客户端与 db 不同，用它区分「是否在事务里执行」。
const transactionClient = { kind: "transaction" };
const db = {
	$transaction: vi.fn(async (run: (client: unknown) => Promise<void>) => run(transactionClient)),
} as unknown as PrismaClient;

const turnIds = buildHomeTurnMessageIds({ userId: USER_ID, sessionKey: SESSION_KEY, clientTurnId: "turn-1", kind: "image" });

function executedSql(client: unknown): Array<{ sql: string; params: unknown[] }> {
	return dbMocks.execute.mock.calls
		.filter(([callClient]) => callClient === client)
		.map(([, sql, params]) => ({ sql: String(sql).replace(/\s+/g, " ").trim(), params }));
}

describe("home chat session repo", () => {
	beforeEach(async () => {
		// 先跑完建表语句，后面的断言只看被测操作本身发出的 SQL。
		await ensurePublicChatSessionSchema(db);
		await ensureMemorySchema(db);
		vi.clearAllMocks();
		dbMocks.queryAll.mockResolvedValue([]);
		dbMocks.queryOne.mockImplementation(async (_client: unknown, sql: string, params: unknown[]) => {
			if (sql.includes('AS "sessionId"')) {
				return {
					sessionId: "session-1",
					sessionKey: SESSION_KEY,
					updatedAt: SUBMITTED_AT,
					firstUserMessage: "你好",
					title: "新的名字",
				};
			}
			if (sql.includes("FROM public_chat_sessions")) {
				return params[0] === sessionRow.user_id && params[1] === sessionRow.session_key ? sessionRow : null;
			}
			return null;
		});
	});

	it("lists up to 30 home sessions with their custom title, newest first", async () => {
		dbMocks.queryAll.mockResolvedValue([
			{ sessionId: "session-1", sessionKey: SESSION_KEY, updatedAt: SUBMITTED_AT, firstUserMessage: "你好", title: "灵感采集" },
		]);

		const items = await listHomeChatSessions(db, USER_ID);

		expect(items).toEqual([
			{ sessionId: "session-1", sessionKey: SESSION_KEY, updatedAt: SUBMITTED_AT, firstUserMessage: "你好", title: "灵感采集" },
		]);
		const [, sql, params] = dbMocks.queryAll.mock.calls.at(-1)!;
		expect(sql).toContain('session.title AS "title"');
		expect(sql).toContain("ORDER BY session.updated_at DESC, session.id DESC LIMIT 30");
		expect(params).toEqual([
			USER_ID,
			"^(home:)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
		]);
	});

	it("renames only a session the caller owns", async () => {
		const summary = await renameHomeChatSession(db, { userId: USER_ID, sessionKey: SESSION_KEY, title: "新的名字" });

		expect(summary).toMatchObject({ sessionId: "session-1", title: "新的名字" });
		expect(executedSql(db)).toEqual([
			{
				sql: "UPDATE public_chat_sessions SET title = ?, updated_at = ? WHERE user_id = ? AND id = ?",
				params: ["新的名字", expect.any(String), USER_ID, "session-1"],
			},
		]);
	});

	it("treats another user's session and non-home session keys as missing", async () => {
		await expect(renameHomeChatSession(db, { userId: OTHER_USER_ID, sessionKey: SESSION_KEY, title: "x" })).resolves.toBeNull();
		await expect(deleteHomeChatSession(db, { userId: OTHER_USER_ID, sessionKey: SESSION_KEY })).resolves.toBe(false);
		await expect(getHomeChatSession(db, OTHER_USER_ID, SESSION_KEY)).resolves.toBeNull();
		expect(dbMocks.execute).not.toHaveBeenCalled();
		expect(dbMocks.queryAll).not.toHaveBeenCalled();
		expect((db as { $transaction: unknown }).$transaction).not.toHaveBeenCalled();

		for (const sessionKey of ["project:1:conversation:abc", "canvas-main:default", ""]) {
			await expect(renameHomeChatSession(db, { userId: USER_ID, sessionKey, title: "x" })).resolves.toBeNull();
		}
		expect(dbMocks.queryOne).toHaveBeenCalledTimes(3);
	});

	it("deletes the turn runs, messages and session of one home session inside a single transaction", async () => {
		await expect(deleteHomeChatSession(db, { userId: USER_ID, sessionKey: SESSION_KEY })).resolves.toBe(true);

		expect((db as { $transaction: unknown }).$transaction).toHaveBeenCalledTimes(1);
		expect(executedSql(transactionClient)).toEqual([
			{ sql: "DELETE FROM public_chat_turn_runs WHERE user_id = ? AND session_id = ?", params: [USER_ID, "session-1"] },
			{ sql: "DELETE FROM public_chat_messages WHERE user_id = ? AND session_id = ?", params: [USER_ID, "session-1"] },
			{ sql: "DELETE FROM public_chat_sessions WHERE user_id = ? AND id = ?", params: [USER_ID, "session-1"] },
		]);
	});

	it("writes a generation turn as one atomic pair carrying references, model and task", async () => {
		const written = await appendHomeChatSessionTurn(db, {
			userId: USER_ID,
			sessionKey: SESSION_KEY,
			turn: {
				clientTurnId: "turn-1",
				kind: "image",
				prompt: "一只在窗边打盹的猫",
				status: "succeeded",
				referenceImages: [REFERENCE_URL],
				modelKey: "muse-image-2.0",
				taskId: "task-1",
				assets: [{ type: "image", url: IMAGE_URL, title: "猫" }],
			},
		});

		expect(written).toEqual({ sessionId: "session-1", ...turnIds });
		const statements = executedSql(transactionClient);
		expect(statements.map((statement) => statement.sql)).toEqual([
			"DELETE FROM public_chat_messages WHERE user_id = ? AND session_id = ? AND id IN (?, ?)",
			expect.stringMatching(/^INSERT INTO public_chat_messages .* role, content, assets_json/),
			"UPDATE public_chat_sessions SET updated_at = ? WHERE id = ? AND user_id = ?",
			expect.stringMatching(/^INSERT INTO public_chat_messages/),
			"UPDATE public_chat_sessions SET updated_at = ? WHERE id = ? AND user_id = ?",
			"UPDATE public_chat_sessions SET updated_at = ? WHERE user_id = ? AND id = ?",
		]);
		expect(statements[0].params).toEqual([USER_ID, "session-1", turnIds.userMessageId, turnIds.assistantMessageId]);
		expect(statements[1].params).toEqual([
			turnIds.userMessageId,
			USER_ID,
			"session-1",
			"user",
			"一只在窗边打盹的猫",
			JSON.stringify([{ type: "image", title: null, url: REFERENCE_URL, thumbnailUrl: null, vendor: null, modelKey: null, taskId: null }]),
			expect.any(String),
			null,
			null,
		]);
		expect(statements[3].params).toEqual([
			turnIds.assistantMessageId,
			USER_ID,
			"session-1",
			"assistant",
			"已生成 1 张图片",
			JSON.stringify([{ type: "image", title: "猫", url: IMAGE_URL, thumbnailUrl: null, vendor: null, modelKey: "muse-image-2.0", taskId: "task-1" }]),
			expect.any(String),
			"succeeded",
			"task-1",
		]);
		expect(statements[5].params).toEqual([expect.any(String), USER_ID, "session-1"]);
	});

	it("replaces an earlier failed outcome under the same clientTurnId and keeps its position", async () => {
		dbMocks.queryOne.mockImplementation(async (_client: unknown, sql: string, params: unknown[]) => {
			if (sql.includes("SELECT created_at FROM public_chat_messages")) {
				return params[1] === turnIds.userMessageId ? { created_at: SUBMITTED_AT } : null;
			}
			return params[0] === USER_ID ? sessionRow : null;
		});
		const request = { userId: USER_ID, sessionKey: SESSION_KEY };

		await appendHomeChatSessionTurn(db, { ...request, turn: { clientTurnId: "turn-1", kind: "image", prompt: "一只猫", status: "failed", message: "号池繁忙" } });
		await appendHomeChatSessionTurn(db, {
			...request,
			turn: { clientTurnId: "turn-1", kind: "image", prompt: "一只猫", status: "succeeded", assets: [{ type: "image", url: IMAGE_URL }] },
		});

		const inserts = executedSql(transactionClient).filter((statement) => statement.sql.startsWith("INSERT"));
		expect(inserts.map((statement) => statement.params.slice(0, 5))).toEqual([
			[turnIds.userMessageId, USER_ID, "session-1", "user", "一只猫"],
			[turnIds.assistantMessageId, USER_ID, "session-1", "assistant", "号池繁忙"],
			[turnIds.userMessageId, USER_ID, "session-1", "user", "一只猫"],
			[turnIds.assistantMessageId, USER_ID, "session-1", "assistant", "已生成 1 张图片"],
		]);
		expect(inserts.every((statement) => statement.params.at(-3) === SUBMITTED_AT)).toBe(true);
		expect(inserts[1].params[5]).toBeNull();
	});

	it("writes a pending placeholder with a non-empty assistant text and task id", async () => {
		await appendHomeChatSessionTurn(db, {
			userId: USER_ID,
			sessionKey: SESSION_KEY,
			turn: { clientTurnId: "turn-pending", kind: "video", prompt: "让画面动起来", status: "pending", taskId: "task-pending-1" },
		});

		const pendingIds = buildHomeTurnMessageIds({ userId: USER_ID, sessionKey: SESSION_KEY, clientTurnId: "turn-pending", kind: "video" });
		const inserts = executedSql(transactionClient).filter((statement) => statement.sql.startsWith("INSERT"));
		expect(inserts.map((statement) => statement.params.slice(0, 5))).toEqual([
			[pendingIds.userMessageId, USER_ID, "session-1", "user", "让画面动起来"],
			[pendingIds.assistantMessageId, USER_ID, "session-1", "assistant", "正在生成视频…"],
		]);
		expect(inserts[1].params.slice(7)).toEqual(["pending", "task-pending-1"]);
	});

	it("does not create sessions for keys outside the home scope", async () => {
		await expect(appendHomeChatSessionTurn(db, {
			userId: USER_ID,
			sessionKey: "project:1:conversation:abc",
			turn: { clientTurnId: "turn-1", kind: "image", prompt: "一只猫", status: "failed", message: "号池繁忙" },
		})).resolves.toBeNull();

		expect(dbMocks.execute).not.toHaveBeenCalled();
	});

	it("keeps the reference images of a home chat turn on the user message", async () => {
		await persistConversationTurn(db, {
			userId: USER_ID,
			sessionKey: SESSION_KEY,
			turnId: "req-1",
			userText: "参考这张图写一句提示词",
			userAssets: [{ type: "image", title: null, url: REFERENCE_URL, thumbnailUrl: null, vendor: null, modelKey: null, taskId: null }],
			assistantText: "一只猫，午后窗边。",
		});

		const inserts = executedSql(db).filter((statement) => statement.sql.startsWith("INSERT INTO public_chat_messages"));
		expect(inserts.map((statement) => [statement.params[3], statement.params[5]])).toEqual([
			["user", JSON.stringify([{ type: "image", title: null, url: REFERENCE_URL, thumbnailUrl: null, vendor: null, modelKey: null, taskId: null }])],
			["assistant", null],
		]);
	});

	it("restores rich assets and the generation kind of every message", async () => {
		// listPublicChatMessages 按时间倒序取行，再翻转成时间正序。
		dbMocks.queryAll.mockResolvedValue([
			{
				id: "public-chat-user_message:chat-1",
				user_id: USER_ID,
				session_id: "session-1",
				role: "user",
				content: "你好",
				assets_json: null,
				created_at: SUBMITTED_AT,
			},
			{
				id: turnIds.assistantMessageId,
				user_id: USER_ID,
				session_id: "session-1",
				role: "assistant",
				content: "已生成 1 张图片",
				assets_json: JSON.stringify([{ type: "image", url: IMAGE_URL, modelKey: "muse-image-2.0", taskId: "task-1" }]),
				created_at: SUBMITTED_AT,
			},
			{
				id: turnIds.userMessageId,
				user_id: USER_ID,
				session_id: "session-1",
				role: "user",
				content: "一只在窗边打盹的猫",
				assets_json: JSON.stringify([{ type: "image", url: REFERENCE_URL }]),
				created_at: SUBMITTED_AT,
			},
		]);

		const session = await getHomeChatSession(db, USER_ID, SESSION_KEY);

		expect(session?.messages.map((message) => [
			message.role,
			message.generationKind ?? null,
			message.clientTurnId ?? null,
			message.assets.map((asset) => asset.url),
		])).toEqual([
			["user", "image", "turn-1", [REFERENCE_URL]],
			["assistant", "image", "turn-1", [IMAGE_URL]],
			["user", null, null, []],
		]);
		expect(session?.messages[1]?.assets[0]).toMatchObject({ modelKey: "muse-image-2.0", taskId: "task-1" });
	});

	it("derives unique message ids that still carry the clientTurnId", () => {
		const base = { userId: USER_ID, sessionKey: SESSION_KEY, clientTurnId: "turn-1", kind: "image" as const };

		const digest = createHash("sha256").update(JSON.stringify([USER_ID, SESSION_KEY, "turn-1"])).digest("hex");
		expect(turnIds).toEqual({
			userMessageId: `home-turn:image:${digest}:turn-1:user`,
			assistantMessageId: `home-turn:image:${digest}:turn-1:assistant`,
		});
		expect(buildHomeTurnMessageIds(base)).toEqual(turnIds);
		expect(buildHomeTurnMessageIds({ ...base, clientTurnId: "turn-2" })).not.toEqual(turnIds);
		expect(buildHomeTurnMessageIds({ ...base, kind: "video" }).userMessageId).toMatch(/^home-turn:video:[0-9a-f]{64}:turn-1:user$/);
		expect(buildHomeTurnMessageIds({ ...base, sessionKey: "home:22222222-2222-4222-8222-222222222222" })).not.toEqual(turnIds);
		expect(buildHomeTurnMessageIds({ ...base, userId: OTHER_USER_ID })).not.toEqual(turnIds);
	});
});
