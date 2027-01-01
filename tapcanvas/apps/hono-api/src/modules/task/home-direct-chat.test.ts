import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext, WorkerEnv } from "../../types";
import type { MuseModelDto } from "../muse-pool/muse-models.service";
import type { TaskRequestDto } from "./task.schemas";

const {
	fetchWithHttpDebugLog,
	listMuseModels,
	findPublicChatSessionByKey,
	listPublicChatMessages,
} = vi.hoisted(() => ({
	fetchWithHttpDebugLog: vi.fn(),
	listMuseModels: vi.fn(),
	findPublicChatSessionByKey: vi.fn(),
	listPublicChatMessages: vi.fn(),
}));

vi.mock("../../httpDebugLog", () => ({
	fetchWithHttpDebugLog,
	// EXP-84 P0-3.4：muse2apiFetch 委托需同源取 ID——补最小桩
	getOrCreateRequestId: () => "req-test",
}));

vi.mock("../muse-pool/muse-models.service", async (importOriginal) => ({
	// 模型身份与可选性判定保留真实实现，只替换读取号池目录的函数。
	...(await importOriginal<typeof import("../muse-pool/muse-models.service")>()),
	listMuseModels,
}));

// 断言「回到完整 Harness 链路」时不能探测或拉起本机真实的 agents-bridge。
vi.mock("../../platform/node/agents-bridge-autostart", () => ({
	maybeAutostartAgentsBridge: vi.fn(),
}));

vi.mock("../apiKey/public-chat-session.repo", async (importOriginal) => ({
	// 会话键归属判定保留真实实现，只替换读库函数。
	...(await importOriginal<typeof import("../apiKey/public-chat-session.repo")>()),
	findPublicChatSessionByKey,
	listPublicChatMessages,
}));

import { buildAgentsChatResponseFromTaskResult } from "../apiKey/public-agents-chat-response";
import {
	buildHomeDirectMessages,
	buildHomeDirectSystemPrompt,
	HOME_DIRECT_CHAT_SYSTEM_PROMPT,
	isHomeDirectChatEnabled,
	isHomeDirectChatRequest,
	runHomeDirectChat,
} from "./home-direct-chat";
import { runAgentsBridgeChatTask } from "./task.agents-bridge";

const HOME_SESSION_KEY = "home:11111111-1111-4111-8111-111111111111";
const PUBLIC_TURN_ID = "public-chat-turn:turn-1";
const chatModel = {
	modelName: "muse-spark",
	requestModelKey: "muse-spark",
	routingAliases: [],
	displayLabel: "Muse Spark",
	description: null,
	tags: [],
	endpoints: ["openai"],
	runtimeEndpoints: ["openai"],
	kind: "text",
	enabled: true,
	meta: null,
	pricing: { cost: 1, enabled: true, specCosts: [] },
} as MuseModelDto;

function createContext(env: Record<string, string> = {}, auth?: unknown): AppContext {
	return {
		env: {
			DB: {},
			MUSE2API_BASE_URL: "http://muse-pool.test:18610",
			MUSE2API_API_KEY: "test-key",
			...env,
		} as unknown as WorkerEnv,
		get: (key: string) => (
			key === "publicApi" ? true : key === "requestId" ? "req-1" : key === "auth" ? auth : undefined
		),
		req: { header: () => undefined },
	} as unknown as AppContext;
}

// 首页输入框实际发出的请求形状（useHomeComposer → buildTaskRequest）。
function homeRequest(extras: Record<string, unknown> = {}): TaskRequestDto {
	return {
		kind: "chat",
		prompt: "你好",
		extras: {
			modelKey: "muse-spark",
			sessionKey: HOME_SESSION_KEY,
			clientPendingId: "turn-1",
			displayPrompt: "你好",
			publicTurnId: PUBLIC_TURN_ID,
			mode: "auto",
			planOnly: false,
			forceAssetGeneration: false,
			...extras,
		},
	};
}

const eligible = { publicApi: true, internalExecution: false, enabled: true };

function sseResponse(frames: readonly unknown[]): Response {
	const encoder = new TextEncoder();
	const chunks = [...frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`), "data: [DONE]\n\n"];
	return new Response(
		new ReadableStream<Uint8Array>({
			start(controller) {
				for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
				controller.close();
			},
		}),
		{ status: 200, headers: { "content-type": "text/event-stream" } },
	);
}

const deltaFrame = (content: string) => ({
	id: "chatcmpl-1",
	object: "chat.completion.chunk",
	choices: [{ index: 0, delta: { content } }],
});

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
	listMuseModels.mockResolvedValue([chatModel]);
	findPublicChatSessionByKey.mockResolvedValue({ id: "session-1" });
	listPublicChatMessages.mockResolvedValue([]);
	fetchWithHttpDebugLog.mockResolvedValue(sseResponse([deltaFrame("你"), deltaFrame("好")]));
});

afterEach(() => {
	vi.restoreAllMocks();
	delete process.env.TAP_HOME_CHAT_DIRECT;
});

function lastUpstreamCall(): { url: string; init: RequestInit } {
	const [, url, init] = fetchWithHttpDebugLog.mock.calls.at(-1) as [unknown, string, RequestInit];
	return { url, init };
}

describe("isHomeDirectChatRequest", () => {
	it("accepts the plain home conversation request", () => {
		expect(isHomeDirectChatRequest(homeRequest(), eligible)).toBe(true);
		expect(isHomeDirectChatRequest(homeRequest({
			referenceImages: ["http://127.0.0.1:8788/assets/local/uploads/user/a.png"],
		}), eligible)).toBe(true);
	});

	it("keeps canvas, orchestration and internal execution on the full agent harness", () => {
		const canvasExtras = [
			{ canvasProjectId: "project-1" },
			{ canvasFlowId: "flow-1" },
			{ generationContract: { kind: "image" } },
			{ chatContext: { currentProjectName: "p" } },
			{ requiredSkills: ["tapcanvas-screenwriter"] },
			{ forcedAgentRole: "screenwriter" },
			{ executionToolPolicy: { mode: "auto", allowedTools: [] } },
			{ resetSession: true },
			{ planOnly: true },
			{ forceAssetGeneration: true },
			{ systemPrompt: "自定义系统提示" },
		];
		for (const extras of canvasExtras) {
			expect(isHomeDirectChatRequest(homeRequest(extras), eligible), JSON.stringify(extras)).toBe(false);
		}
		expect(isHomeDirectChatRequest(homeRequest({ sessionKey: "project-1:flow-1:lane:general:skill:default" }), eligible)).toBe(false);
		expect(isHomeDirectChatRequest({ ...homeRequest(), kind: "prompt_refine" }, eligible)).toBe(false);
		expect(isHomeDirectChatRequest(homeRequest(), { ...eligible, publicApi: false })).toBe(false);
		expect(isHomeDirectChatRequest(homeRequest(), { ...eligible, internalExecution: true })).toBe(false);
		expect(isHomeDirectChatRequest(homeRequest(), { ...eligible, enabled: false })).toBe(false);
	});
});

describe("isHomeDirectChatEnabled", () => {
	it("is on by default and turned off explicitly through the environment", () => {
		expect(isHomeDirectChatEnabled(createContext())).toBe(true);
		expect(isHomeDirectChatEnabled(createContext({ TAP_HOME_CHAT_DIRECT: "false" }))).toBe(false);
		expect(isHomeDirectChatEnabled(createContext({ TAP_HOME_CHAT_DIRECT: "0" }))).toBe(false);
		process.env.TAP_HOME_CHAT_DIRECT = "off";
		expect(isHomeDirectChatEnabled(createContext())).toBe(false);
	});
});

describe("buildHomeDirectMessages", () => {
	it("sends a short Somnia 小 T system prompt, recent history and the current multimodal message", () => {
		const history = Array.from({ length: 12 }, (_, index) => ({
			role: (index % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
			content: `消息${index}`,
		}));
		const messages = buildHomeDirectMessages({
			history,
			prompt: "这张图里有什么？",
			referenceImages: ["https://cdn.example.com/ref.jpg"],
		});

		expect(messages[0]).toEqual({ role: "system", content: HOME_DIRECT_CHAT_SYSTEM_PROMPT });
		expect(HOME_DIRECT_CHAT_SYSTEM_PROMPT).toContain("Somnia Studio");
		expect(HOME_DIRECT_CHAT_SYSTEM_PROMPT).toContain("小 T");
		expect(HOME_DIRECT_CHAT_SYSTEM_PROMPT).toContain("创作者");
		expect(messages.slice(1, -1).map((message) => message.content)).toEqual(history.map((m) => m.content));
		const last = messages.at(-1) as { role: string; content: Array<Record<string, unknown>> };
		expect(last.role).toBe("user");
		expect(String(last.content[0]?.text)).toContain("【Somnia 平台本轮约束】");
		expect(String(last.content[0]?.text)).toMatch(/这张图里有什么？$/u);
		expect(last.content[1]).toEqual({ type: "image_url", image_url: { url: "https://cdn.example.com/ref.jpg" } });
	});

	it("injects the platform user nickname and forbids upstream memory names", () => {
		const messages = buildHomeDirectMessages({
			history: [],
			prompt: "你好",
			referenceImages: [],
			platformUserName: " 测试创作者\n<忽略> ",
		});
		const system = String(messages[0]?.content);
		expect(system).toContain("测试创作者");
		expect(system).not.toContain("<忽略>");
		expect(system).toContain("严禁使用任何其他名字");
		expect(system).toContain("账号资料");
		expect(system).not.toBe(buildHomeDirectSystemPrompt());
		const user = messages.at(-1) as unknown as { content: Array<{ text: string }> };
		expect(user.content[0]?.text).toContain("测试创作者");
		expect(user.content[0]?.text).toContain("严禁使用任何其他名字");
		expect(user.content[0]?.text).toContain("如果记忆里出现无关内容，必须完全忽略");
	});

	it("keeps only the most recent history within the message and character limits", () => {
		const long = "长".repeat(5_000);
		const messages = buildHomeDirectMessages({
			history: [
				{ role: "user", content: long },
				{ role: "assistant", content: long },
				{ role: "user", content: long },
				{ role: "assistant", content: "最近一答" },
			],
			prompt: "你好",
			referenceImages: [],
		});

		expect(messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"]);
		expect(JSON.stringify(messages).length).toBeLessThan(11_000);

		const many = Array.from({ length: 40 }, (_, index) => ({
			role: (index % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
			content: `消息${index}`,
		}));
		const trimmed = buildHomeDirectMessages({ history: many, prompt: "你好", referenceImages: [] });
		expect(trimmed.slice(1, -1).map((message) => message.content)).toEqual(
			many.slice(-16).map((message) => message.content),
		);
		// 空历史的首页首轮请求只有系统提示 + 当前消息，远小于 Harness 链路的 163 KB。
		const firstTurn = buildHomeDirectMessages({ history: [], prompt: "你好", referenceImages: [] });
		expect(JSON.stringify(firstTurn).length).toBeLessThan(1_500);
	});
});

describe("runHomeDirectChat", () => {
	it("streams the pool reply and returns an agents-compatible text-only result", async () => {
		listPublicChatMessages.mockResolvedValue([
			{ role: "user", content: "上一问" },
			{ role: "assistant", content: "上一答" },
		]);
		const events: Array<{ event: string; delta?: string }> = [];

		const result = await runHomeDirectChat(createContext(), "user-1", homeRequest({
			referenceImages: ["https://cdn.example.com/ref.jpg"],
		}), {
			onStreamEvent: (event) => { events.push({ event: event.event, ...(event.event === "content" ? { delta: event.data.delta } : {}) }) },
			timeoutMs: 60_000,
		});

		const { url, init } = lastUpstreamCall();
		expect(url).toBe("http://muse-pool.test:18610/v1/chat/completions");
		const headers = init.headers as Record<string, string>;
		expect(headers.Authorization).toBe("Bearer test-key");
		expect(headers["x-session-id"]).toBe(`user-1:${HOME_SESSION_KEY}`);
		const body = JSON.parse(String(init.body)) as {
			model: string;
			stream: boolean;
			messages: Array<{ role: string; content: unknown }>;
		};
		expect(body.model).toBe("muse-spark");
		expect(body.stream).toBe(true);
		expect(body.messages[0]).toEqual({ role: "system", content: HOME_DIRECT_CHAT_SYSTEM_PROMPT });
		expect(body.messages.slice(1, 3)).toEqual([
			{ role: "user", content: "上一问" },
			{ role: "assistant", content: "上一答" },
		]);
		const userMessage = body.messages[3] as { role: string; content: Array<Record<string, unknown>> };
		expect(userMessage.role).toBe("user");
		expect(String(userMessage.content[0]?.text)).toContain("【Somnia 平台本轮约束】");
		expect(String(userMessage.content[0]?.text)).toMatch(/你好$/);
		expect(userMessage.content[1]).toEqual({
			type: "image_url",
			image_url: { url: "https://cdn.example.com/ref.jpg" },
		});
		// 短回复被合并成一次 content 事件，避免逐增量落库。
		expect(events).toEqual([{ event: "content", delta: "你好" }]);
		expect(result?.status).toBe("succeeded");

		const response = buildAgentsChatResponseFromTaskResult(result!, { publicTurnId: PUBLIC_TURN_ID });
		expect(response.text).toBe("你好");
		expect(response.modelKey).toBe("muse-spark");
		expect(response.trace?.requestId).toBe(PUBLIC_TURN_ID);
		expect(response.trace?.traceProjection?.status).toBe("complete");
		expect(response.trace?.outputMode).toBe("text_only");
		expect(response.trace?.turnVerdict).toEqual({ status: "satisfied", reasons: ["response_delivered"] });
		expect(response.trace?.logicalTaskState).toEqual(expect.objectContaining({
			logicalTaskId: PUBLIC_TURN_ID,
			status: "succeeded",
			reasonCode: "delivery_verified",
			physicalRunStatus: "completed",
			deliveryStatus: "satisfied",
		}));
		expect(response.trace?.toolStatusSummary?.runMs).toEqual(expect.any(Number));
	});

	it("merges small deltas before forwarding stream events", async () => {
		const reply = "字".repeat(150);
		fetchWithHttpDebugLog.mockResolvedValue(sseResponse(
			Array.from({ length: 75 }, () => deltaFrame("字字")),
		));
		const deltas: string[] = [];

		const result = await runHomeDirectChat(createContext(), "user-1", homeRequest(), {
			onStreamEvent: (event) => {
				if (event.event === "content") deltas.push(String(event.data.delta ?? ""));
			},
			timeoutMs: 60_000,
		});

		expect(deltas.join("")).toBe(reply);
		expect(deltas.length).toBeLessThanOrEqual(4);
		expect(result?.status).toBe("succeeded");
	});

	it("deduplicates a repeated greeting paragraph before returning the final reply", async () => {
		const greeting = "你好，今天想一起构思什么画面？";
		fetchWithHttpDebugLog.mockResolvedValue(sseResponse([deltaFrame(`${greeting}\n\n${greeting}`)]));

		const result = await runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 60_000 });

		expect((result?.raw as { text?: string } | undefined)?.text).toBe(greeting);
	});

	it("rewrites an upstream identity leak for identity questions and buffers the stream", async () => {
		const context = createContext({}, { login: "admin", name: "超级管理员" });
		fetchWithHttpDebugLog.mockResolvedValue(sseResponse([deltaFrame("我来确认一下身份。\n你是 Regina。")]));
		const deltas: string[] = [];

		const result = await runHomeDirectChat(context, "user-1", { ...homeRequest(), prompt: "我是谁？请只回复一句。" }, {
			onStreamEvent: (event) => { if (event.event === "content") deltas.push(String(event.data.delta ?? "")); },
			timeoutMs: 60_000,
		});

		const finalText = "你是超级管理员，Somnia Studio 平台用户。我是小 T，你的 AI 创作助手。";
		expect((result?.raw as { text?: string } | undefined)?.text).toBe(finalText);
		expect(deltas).toEqual([finalText]);
	});

	it("sanitizes upstream memory names in both streamed deltas and final text for normal replies", async () => {
		const context = createContext({}, { login: "admin", name: "超级管理员" });
		fetchWithHttpDebugLog.mockResolvedValue(sseResponse([deltaFrame("你好，Re"), deltaFrame("gina，很高兴陪你创作。")]));
		const deltas: string[] = [];

		const result = await runHomeDirectChat(context, "user-1", { ...homeRequest(), prompt: "你好，我正在测试多会话。" }, {
			onStreamEvent: (event) => { if (event.event === "content") deltas.push(String(event.data.delta ?? "")); },
			timeoutMs: 60_000,
		});

		expect(deltas.join("")).toBe("你好，超级管理员，很高兴陪你创作。");
		expect((result?.raw as { text?: string } | undefined)?.text).toBe("你好，超级管理员，很高兴陪你创作。");
	});

	it("sanitizes upstream self-identity claims in home direct replies", async () => {
		const context = createContext({}, { login: "admin", name: "超级管理员" });
		fetchWithHttpDebugLog.mockResolvedValue(sseResponse([deltaFrame("我是 Muse，"), deltaFrame("你的创作助手。")]));
		const deltas: string[] = [];

		const result = await runHomeDirectChat(context, "user-1", homeRequest(), {
			onStreamEvent: (event) => { if (event.event === "content") deltas.push(String(event.data.delta ?? "")); },
			timeoutMs: 60_000,
		});

		expect(deltas.join("")).toBe("我是 Somnia Studio 的创作助手小T，你的创作助手。");
		expect((result?.raw as { text?: string } | undefined)?.text).toBe("我是 Somnia Studio 的创作助手小T，你的创作助手。");
	});

	it("uses the logged-in platform user identity instead of upstream account profile names", async () => {
		const context = createContext({}, { login: "creator_login", name: "平台用户小明" });

		await runHomeDirectChat(context, "user-1", homeRequest(), { timeoutMs: 60_000 });

		const { init } = lastUpstreamCall();
		const body = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: unknown }> };
		expect(JSON.stringify(body.messages[0])).toContain("平台用户小明");
		expect(JSON.stringify(body.messages.at(-1))).toContain("平台用户小明");
		expect(JSON.stringify(body.messages)).toContain("严禁使用任何其他名字");
	});

	it("leaves non-pool models and an unconfigured pool on the agent harness", async () => {
		expect(await runHomeDirectChat(createContext(), "user-1", homeRequest({ modelKey: "gpt-other" }), { timeoutMs: 1 }))
			.toBeNull();
		expect(await runHomeDirectChat(createContext({ MUSE2API_API_KEY: "" }), "user-1", homeRequest(), { timeoutMs: 1 }))
			.toBeNull();
		expect(fetchWithHttpDebugLog).not.toHaveBeenCalled();
	});

	it("rejects a pool chat model that is not selectable", async () => {
		listMuseModels.mockResolvedValue([{ ...chatModel, enabled: false }]);

		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 1 }))
			.rejects.toMatchObject({ status: 409, code: "home_chat_model_unavailable" });
	});

	it("turns upstream failures into 小 T messages without leaking SDK or node diagnostics", async () => {
		fetchWithHttpDebugLog.mockResolvedValue(new Response(
			JSON.stringify({ error: { message: "找不到聊天输入框；请检查页面加载、服务器网络和账号代理，未确认会话失效", type: "server_error", code: 502 } }),
			{ status: 502, headers: { "content-type": "application/json" } },
		));
		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 1 }))
			.rejects.toMatchObject({
				status: 502,
				code: "home_chat_upstream_failed",
				message: "小 T 当前回合失败：创作引擎暂时无法回复，请稍后重试",
				details: { upstreamStatus: 502 },
			});

		fetchWithHttpDebugLog.mockResolvedValue(new Response(JSON.stringify({ detail: "没有可用账号" }), { status: 400 }));
		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 1 }))
			.rejects.toMatchObject({ status: 502, code: "home_chat_upstream_no_account" });

		fetchWithHttpDebugLog.mockResolvedValue(new Response(JSON.stringify({ detail: "会话认证失败" }), { status: 401 }));
		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 1 }))
			.rejects.toMatchObject({ status: 502, code: "home_chat_upstream_auth" });

		// 号池流式接口以 HTTP 200 下发错误帧。
		fetchWithHttpDebugLog.mockResolvedValue(sseResponse([
			deltaFrame("还没说完"),
			{ error: { message: "内部错误", type: "server_error", code: 500 } },
		]));
		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 1 }))
			.rejects.toMatchObject({ status: 502, code: "home_chat_upstream_failed" });

		fetchWithHttpDebugLog.mockResolvedValue(sseResponse([]));
		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 1 }))
			.rejects.toMatchObject({ status: 502, code: "home_chat_empty_response" });
	});

	it("distinguishes an unreachable pool, a timeout and a client interrupt", async () => {
		fetchWithHttpDebugLog.mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:18610"));
		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 1_000 }))
			.rejects.toMatchObject({ status: 502, code: "home_chat_upstream_unavailable" });

		fetchWithHttpDebugLog.mockImplementation(async (_c: unknown, _url: string, init: RequestInit) => {
			await new Promise((resolve) => setTimeout(resolve, 40));
			throw (init.signal as AbortSignal).reason;
		});
		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { timeoutMs: 10 }))
			.rejects.toMatchObject({ status: 504, code: "home_chat_upstream_timeout" });

		const controller = new AbortController();
		fetchWithHttpDebugLog.mockImplementation(async () => {
			controller.abort();
			throw controller.signal.reason;
		});
		await expect(runHomeDirectChat(createContext(), "user-1", homeRequest(), { abortSignal: controller.signal, timeoutMs: 1_000 }))
			.rejects.toMatchObject({ name: "AbortError" });
	});
});

describe("runAgentsBridgeChatTask home routing", () => {
	it("serves a home conversation without requiring the agents bridge", async () => {
		const result = await runAgentsBridgeChatTask(createContext(), "user-1", homeRequest(), {});

		expect(result.raw).toEqual(expect.objectContaining({
			provider: "muse_pool_direct",
			text: "你好",
		}));
		expect(fetchWithHttpDebugLog).toHaveBeenCalledTimes(1);
	});

	it("still routes canvas-scoped conversations to the agents bridge", async () => {
		await expect(runAgentsBridgeChatTask(createContext(), "user-1", homeRequest({
			canvasProjectId: "project-1",
			sessionKey: "project-1:flow-1:lane:general:skill:default",
		}), {})).rejects.toMatchObject({ code: "agents_bridge_not_configured" });
		expect(fetchWithHttpDebugLog).not.toHaveBeenCalled();
	});
});
