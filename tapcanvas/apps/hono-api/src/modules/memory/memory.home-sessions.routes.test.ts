import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

import type { AppContext, AppEnv } from "../../types";

const USER_ID = "home-sessions-user";
const SESSION_KEY = "home:11111111-1111-4111-8111-111111111111";
const IMAGE_URL = "http://127.0.0.1:8788/assets/local/gen/images/u/20261224/out.png";

const { authMiddleware, repo } = vi.hoisted(() => ({
	authMiddleware: vi.fn(async (context: AppContext, next: () => Promise<void>) => {
		context.set("userId", USER_ID);
		await next();
	}),
	repo: {
		appendHomeChatSessionTurn: vi.fn(),
		deleteHomeChatSession: vi.fn(),
		getHomeChatSession: vi.fn(),
		listHomeChatSessions: vi.fn(),
		renameHomeChatSession: vi.fn(),
	},
}));

vi.mock("../../middleware/auth", () => ({
	authMiddleware,
	resolveAuth: vi.fn(),
	tryGetUserDbAuthState: vi.fn(),
}));

vi.mock("./memory.repo", () => repo);

vi.mock("./memory.service", () => ({
	buildUserMemoryContext: vi.fn(),
	formatMemoryContextForPrompt: vi.fn(),
	formatMemoryContextSummary: vi.fn(),
	listUserProjectChatArtifactSessions: vi.fn(),
	listUserProjectChatSessions: vi.fn(),
	searchUserMemoryEntries: vi.fn(),
	writeUserExecutionTrace: vi.fn(),
	writeUserMemoryEntries: vi.fn(),
}));

import { memoryRouter } from "./memory.routes";

const TEST_DB = { db: true };
const TEST_ENV = { DB: TEST_DB, JWT_SECRET: "home-sessions-test-secret" } as unknown as AppEnv;

function createApp(): Hono<AppEnv> {
	const app = new Hono<AppEnv>();
	app.route("/memory", memoryRouter);
	return app;
}

async function request(path: string, init?: RequestInit): Promise<Response> {
	return createApp().request(path, init, TEST_ENV);
}

function postTurn(path: string, body: unknown): Promise<Response> {
	return request(path, { method: "POST", body: JSON.stringify(body) });
}

const summary = {
	sessionId: "session-1",
	sessionKey: SESSION_KEY,
	updatedAt: "2026-12-24T02:00:00.000Z",
	firstUserMessage: "一只猫",
	title: "窗边的猫",
};

const validTurn = {
	clientTurnId: "turn-1",
	kind: "image",
	prompt: "一只在窗边打盹的猫",
	status: "succeeded",
	referenceImages: [" http://127.0.0.1:8788/assets/local/uploads/user/u/20261224/ref.png "],
	modelKey: "muse-image-2.0",
	taskId: "task-1",
	assets: [{ type: "image", url: IMAGE_URL, title: "猫" }],
};

describe("memoryRouter home sessions", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("lists the signed-in user's recent conversations with their titles", async () => {
		repo.listHomeChatSessions.mockResolvedValue([summary]);

		const response = await request("/memory/home-sessions");

		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("private, no-store");
		expect(await response.json()).toEqual({ items: [summary] });
		expect(repo.listHomeChatSessions).toHaveBeenCalledWith(TEST_DB, USER_ID);
	});

	it("renames a conversation for the signed-in user and returns the updated summary", async () => {
		repo.renameHomeChatSession.mockResolvedValue(summary);

		const response = await request(`/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}`, {
			method: "PATCH",
			body: JSON.stringify({ title: "  窗边的猫  " }),
		});

		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("private, no-store");
		expect(await response.json()).toEqual(summary);
		expect(repo.renameHomeChatSession).toHaveBeenCalledWith(TEST_DB, {
			userId: USER_ID,
			sessionKey: SESSION_KEY,
			title: "窗边的猫",
		});
	});

	it("rejects blank or oversized titles", async () => {
		for (const body of [{ title: "   " }, { title: "标".repeat(121) }, {}, null]) {
			const response = await request(`/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			});

			expect(response.status).toBe(400);
		}
		expect(repo.renameHomeChatSession).not.toHaveBeenCalled();
	});

	it("reports missing conversations as 404", async () => {
		repo.renameHomeChatSession.mockResolvedValue(null);
		repo.deleteHomeChatSession.mockResolvedValue(false);

		const patched = await request(`/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}`, {
			method: "PATCH",
			body: JSON.stringify({ title: "新名字" }),
		});
		const deleted = await request(`/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}`, { method: "DELETE" });

		expect(patched.status).toBe(404);
		expect(deleted.status).toBe(404);
	});

	it("deletes a conversation with 204", async () => {
		repo.deleteHomeChatSession.mockResolvedValue(true);

		const response = await request(`/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}`, { method: "DELETE" });

		expect(response.status).toBe(204);
		expect(await response.text()).toBe("");
		expect(repo.deleteHomeChatSession).toHaveBeenCalledWith(TEST_DB, { userId: USER_ID, sessionKey: SESSION_KEY });
	});

	it("persists a finished generation turn for the signed-in user", async () => {
		repo.appendHomeChatSessionTurn.mockResolvedValue({ sessionId: "session-1", userMessageId: "u1", assistantMessageId: "a1" });

		const response = await postTurn(`/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}/turns`, { ...validTurn, ownerId: "someone-else" });

		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("private, no-store");
		expect(await response.json()).toEqual({ sessionId: "session-1", userMessageId: "u1", assistantMessageId: "a1" });
		expect(repo.appendHomeChatSessionTurn).toHaveBeenCalledWith(TEST_DB, {
			userId: USER_ID,
			sessionKey: SESSION_KEY,
			turn: {
				...validTurn,
				referenceImages: ["http://127.0.0.1:8788/assets/local/uploads/user/u/20261224/ref.png"],
			},
		});
	});

	it("persists a failed generation turn with its reason", async () => {
		repo.appendHomeChatSessionTurn.mockResolvedValue({ sessionId: "session-1", userMessageId: "u1", assistantMessageId: "a1" });

		const response = await postTurn(`/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}/turns`, {
			clientTurnId: "turn-2",
			kind: "video",
			prompt: "让画面动起来",
			status: "failed",
			message: "号池繁忙",
			taskId: "task-2",
		});

		expect(response.status).toBe(200);
		expect(repo.appendHomeChatSessionTurn.mock.calls[0][1].turn).toEqual({
			clientTurnId: "turn-2",
			kind: "video",
			prompt: "让画面动起来",
			status: "failed",
			message: "号池繁忙",
			taskId: "task-2",
		});
	});

	it("rejects generation turns that are incomplete or point outside http(s)", async () => {
		const path = `/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}/turns`;
		const { assets, ...withoutAssets } = validTurn;
		const invalidBodies = [
			withoutAssets,
			{ ...validTurn, assets: [] },
			{ ...validTurn, clientTurnId: "turn:1" },
			{ ...validTurn, status: "failed" },
			{ ...validTurn, status: "failed", message: "   " },
			{ ...validTurn, referenceImages: ["data:image/png;base64,AAAA"] },
			{ ...validTurn, assets: [{ type: "image", url: "javascript:alert(1)" }] },
			{ ...validTurn, prompt: " " },
		];

		for (const body of invalidBodies) {
			const response = await postTurn(path, body);

			expect(response.status, JSON.stringify(body)).toBe(400);
		}
		expect(repo.appendHomeChatSessionTurn).not.toHaveBeenCalled();
	});

	it("keeps the home conversation detail private to its owner's cache", async () => {
		const session = { sessionId: "session-1", sessionKey: SESSION_KEY, updatedAt: summary.updatedAt, messages: [] };
		repo.getHomeChatSession.mockResolvedValue(session);

		const response = await request(`/memory/home-sessions/${encodeURIComponent(SESSION_KEY)}`);

		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("private, no-store");
		expect(await response.json()).toEqual(session);
		expect(repo.getHomeChatSession).toHaveBeenCalledWith(TEST_DB, USER_ID, SESSION_KEY);
	});
});
