import { Hono } from "hono";
import type { AppEnv } from "../../types";
import { authMiddleware } from "../../middleware/auth";
import {
	appendHomeChatSessionTurn,
	deleteHomeChatSession,
	getHomeChatSession,
	listHomeChatSessions,
	renameHomeChatSession,
} from "./memory.repo";
import {
	ExecutionTraceWriteRequestSchema,
	HomeChatSessionTitleUpdateSchema,
	HomeChatSessionTurnWriteSchema,
	MemoryContextRequestSchema,
	MemoryEntryUpdateSchema,
	MemoryProjectChatArtifactSessionsRequestSchema,
	MemoryProjectSessionsRequestSchema,
	MemorySearchRequestSchema,
	MemoryWriteRequestSchema,
} from "./memory.schemas";
import {
	buildUserMemoryContext,
	formatMemoryContextForPrompt,
	formatMemoryContextSummary,
	listUserProjectChatArtifactSessions,
	listUserProjectChatSessions,
	deleteUserMemoryEntry,
	searchUserMemoryEntries,
	updateUserMemoryEntry,
	writeUserExecutionTrace,
	writeUserMemoryEntries,
} from "./memory.service";

export const memoryRouter = new Hono<AppEnv>();

memoryRouter.use("*", authMiddleware);

const HOME_SESSION_CACHE_CONTROL = "private, no-store";

memoryRouter.get("/home-sessions", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "请先登录" }, 401);
	c.header("Cache-Control", HOME_SESSION_CACHE_CONTROL);
	return c.json({ items: await listHomeChatSessions(c.env.DB, userId) });
});

memoryRouter.get("/home-sessions/:sessionKey", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "请先登录" }, 401);
	c.header("Cache-Control", HOME_SESSION_CACHE_CONTROL);
	const session = await getHomeChatSession(c.env.DB, userId, c.req.param("sessionKey"));
	if (!session) return c.json({ error: "找不到该会话" }, 404);
	return c.json(session);
});

memoryRouter.patch("/home-sessions/:sessionKey", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "请先登录" }, 401);
	const parsed = HomeChatSessionTitleUpdateSchema.safeParse(await c.req.json().catch(() => null));
	if (!parsed.success) {
		return c.json({ error: "会话标题需为 1–120 个字符", issues: parsed.error.issues }, 400);
	}
	c.header("Cache-Control", HOME_SESSION_CACHE_CONTROL);
	const session = await renameHomeChatSession(c.env.DB, {
		userId,
		sessionKey: c.req.param("sessionKey"),
		title: parsed.data.title,
	});
	if (!session) return c.json({ error: "找不到该会话" }, 404);
	return c.json(session);
});

memoryRouter.delete("/home-sessions/:sessionKey", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "请先登录" }, 401);
	const deleted = await deleteHomeChatSession(c.env.DB, {
		userId,
		sessionKey: c.req.param("sessionKey"),
	});
	if (!deleted) return c.json({ error: "找不到该会话" }, 404);
	return c.body(null, 204);
});

// 首页生图 / 生视频到达终态后写入会话；幂等键 clientTurnId 相同则整对替换（重试）。
memoryRouter.post("/home-sessions/:sessionKey/turns", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "请先登录" }, 401);
	const parsed = HomeChatSessionTurnWriteSchema.safeParse(await c.req.json().catch(() => null));
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const written = await appendHomeChatSessionTurn(c.env.DB, {
		userId,
		sessionKey: c.req.param("sessionKey"),
		turn: parsed.data,
	});
	if (!written) return c.json({ error: "找不到该会话" }, 404);
	c.header("Cache-Control", HOME_SESSION_CACHE_CONTROL);
	return c.json(written);
});

memoryRouter.post("/context", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = MemoryContextRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const context = await buildUserMemoryContext(c, userId, parsed.data);
	return c.json({
		context,
		summaryText: formatMemoryContextSummary(context),
		promptText: formatMemoryContextForPrompt(context),
	});
});

memoryRouter.post("/write", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = MemoryWriteRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const ids = await writeUserMemoryEntries(c, userId, parsed.data);
	return c.json({ success: true, items: ids.map((id) => ({ id })) });
});

memoryRouter.post("/search", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = MemorySearchRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const items = await searchUserMemoryEntries(c, userId, parsed.data);
	return c.json({ items });
});

// 创作记忆页：改标题/摘要/标签或归档恢复。只动用户可读字段，scope 与 content 保持可检索。
memoryRouter.patch("/entries/:id", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = MemoryEntryUpdateSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	if (Object.keys(parsed.data).length === 0) {
		return c.json({ error: "没有可更新的字段" }, 400);
	}
	const item = await updateUserMemoryEntry(c, userId, c.req.param("id"), parsed.data);
	if (!item) return c.json({ error: "找不到该记忆" }, 404);
	return c.json({ item });
});

memoryRouter.delete("/entries/:id", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const deleted = await deleteUserMemoryEntry(c, userId, c.req.param("id"));
	if (!deleted) return c.json({ error: "找不到该记忆" }, 404);
	return c.body(null, 204);
});

memoryRouter.post("/project-chat-artifacts", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = MemoryProjectChatArtifactSessionsRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const items = await listUserProjectChatArtifactSessions(c, userId, parsed.data);
	return c.json({ items });
});

memoryRouter.post("/project-sessions", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = MemoryProjectSessionsRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const items = await listUserProjectChatSessions(c, userId, parsed.data);
	return c.json({ items });
});

memoryRouter.post("/trace", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = ExecutionTraceWriteRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const result = await writeUserExecutionTrace(c, userId, parsed.data);
	if (result.status === "degraded") {
		return c.json({ success: false, item: result, error: "execution trace persistence failed" }, 503);
	}
	return c.json({ success: true, item: result });
});
