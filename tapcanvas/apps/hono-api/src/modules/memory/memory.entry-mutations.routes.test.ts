import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

import type { AppContext, AppEnv } from "../../types";

const USER_ID = "entry-mutations-user";

const { authMiddleware, service } = vi.hoisted(() => ({
	authMiddleware: vi.fn(async (context: AppContext, next: () => Promise<void>) => {
		context.set("userId", USER_ID);
		await next();
	}),
	service: {
		deleteUserMemoryEntry: vi.fn(),
		updateUserMemoryEntry: vi.fn(),
	},
}));

vi.mock("../../middleware/auth", () => ({
	authMiddleware,
	resolveAuth: vi.fn(),
	tryGetUserDbAuthState: vi.fn(),
}));

vi.mock("../../db/db", () => ({
	execute: vi.fn(),
	executeWithChanges: vi.fn(),
	queryAll: vi.fn(),
	queryOne: vi.fn(),
}));

vi.mock("./memory.repo", () => ({
	appendHomeChatSessionTurn: vi.fn(),
	deleteHomeChatSession: vi.fn(),
	deleteMemoryEntry: service.deleteUserMemoryEntry,
	getHomeChatSession: vi.fn(),
	listHomeChatSessions: vi.fn(),
	renameHomeChatSession: vi.fn(),
	updateMemoryEntry: service.updateUserMemoryEntry,
}));

vi.mock("./memory.service", () => ({
	buildUserMemoryContext: vi.fn(),
	deleteUserMemoryEntry: service.deleteUserMemoryEntry,
	formatMemoryContextForPrompt: vi.fn(),
	formatMemoryContextSummary: vi.fn(),
	listUserProjectChatArtifactSessions: vi.fn(),
	listUserProjectChatSessions: vi.fn(),
	searchUserMemoryEntries: vi.fn(),
	updateUserMemoryEntry: service.updateUserMemoryEntry,
	writeUserExecutionTrace: vi.fn(),
	writeUserMemoryEntries: vi.fn(),
}));

import { memoryRouter } from "./memory.routes";

const TEST_ENV = { DB: { db: true }, JWT_SECRET: "entry-mutations-test-secret" } as unknown as AppEnv;

async function request(method: "PATCH" | "DELETE", path: string, body?: unknown): Promise<Response> {
	const app = new Hono<AppEnv>();
	app.route("/memory", memoryRouter);
	return app.request(path, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }, TEST_ENV);
}

describe("PATCH /memory/entries/:id", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("校验通过后按当前用户更新并回传条目", async () => {
		const item = { id: "memory-1", title: "新标题", status: "archived" };
		service.updateUserMemoryEntry.mockResolvedValue(item);
		const res = await request("PATCH", "/memory/entries/memory-1", { title: "新标题", status: "archived" });

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ item });
		expect(service.updateUserMemoryEntry).toHaveBeenCalledWith(expect.anything(), USER_ID, "memory-1", {
			title: "新标题",
			status: "archived",
		});
	});

	it("空 body 返回 400", async () => {
		const res = await request("PATCH", "/memory/entries/memory-1", {});
		expect(res.status).toBe(400);
		expect(service.updateUserMemoryEntry).not.toHaveBeenCalled();
	});

	it("非法状态值返回 400", async () => {
		const res = await request("PATCH", "/memory/entries/memory-1", { status: "deleted" });
		expect(res.status).toBe(400);
	});

	it("条目不存在或不属于当前用户时返回 404", async () => {
		service.updateUserMemoryEntry.mockResolvedValue(null);
		const res = await request("PATCH", "/memory/entries/other", { title: "x" });
		expect(res.status).toBe(404);
	});
});

describe("DELETE /memory/entries/:id", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("删除成功返回 204", async () => {
		service.deleteUserMemoryEntry.mockResolvedValue(true);
		const res = await request("DELETE", "/memory/entries/memory-1");
		expect(res.status).toBe(204);
		expect(service.deleteUserMemoryEntry).toHaveBeenCalledWith(expect.anything(), USER_ID, "memory-1");
	});

	it("条目不存在或不属于当前用户时返回 404", async () => {
		service.deleteUserMemoryEntry.mockResolvedValue(false);
		const res = await request("DELETE", "/memory/entries/other");
		expect(res.status).toBe(404);
	});
});
