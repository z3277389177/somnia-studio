import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppEnv, WorkerEnv } from "../../types";
import type { MuseModelDto } from "../muse-pool/muse-models.service";

const {
	beginChatBilling,
	settleChatBilling,
	releaseChatBilling,
	startPublicChatExecutionRecorder,
	registerAgentsChatPublication,
	completeAgentsChatPublication,
	deferAgentsChatPublication,
	persistAgentsChatConversationTurn,
	persistInterruptedAgentsChatRun,
	buildUserMemoryContext,
	listAssetsForUser,
	getFlowForOwner,
	listFlowsByOwner,
	loadPublicChatEnabledModelCatalogSummary,
	listEquippedWorkflowCapabilities,
	listDisabledSkillKeys,
	listReplacedSkillKeys,
	getBuiltInCapabilityAvailability,
	fetchWithHttpDebugLog,
	listMuseModels,
	findPublicChatSessionByKey,
	listPublicChatMessages,
} = vi.hoisted(() => ({
	beginChatBilling: vi.fn(),
	settleChatBilling: vi.fn(),
	releaseChatBilling: vi.fn(),
	startPublicChatExecutionRecorder: vi.fn(),
	registerAgentsChatPublication: vi.fn(),
	completeAgentsChatPublication: vi.fn(),
	deferAgentsChatPublication: vi.fn(),
	persistAgentsChatConversationTurn: vi.fn(),
	persistInterruptedAgentsChatRun: vi.fn(),
	buildUserMemoryContext: vi.fn(),
	listAssetsForUser: vi.fn(),
	getFlowForOwner: vi.fn(),
	listFlowsByOwner: vi.fn(),
	loadPublicChatEnabledModelCatalogSummary: vi.fn(),
	listEquippedWorkflowCapabilities: vi.fn(),
	listDisabledSkillKeys: vi.fn(),
	listReplacedSkillKeys: vi.fn(),
	getBuiltInCapabilityAvailability: vi.fn(),
	fetchWithHttpDebugLog: vi.fn(),
	listMuseModels: vi.fn(),
	findPublicChatSessionByKey: vi.fn(),
	listPublicChatMessages: vi.fn(),
}));

vi.mock("../billing/chat-billing", () => ({
	beginChatBilling,
	settleChatBilling,
	releaseChatBilling,
}));

vi.mock("./public-chat-execution-recorder", () => ({
	startPublicChatExecutionRecorder,
}));

vi.mock("./agents-chat-publication-outbox", () => ({
	registerAgentsChatPublication,
	completeAgentsChatPublication,
	deferAgentsChatPublication,
}));

vi.mock("../apiKey/public-agents-chat-response", async (importOriginal) => ({
	// 回合结果到公开响应的投影保留真实实现，只替换落库函数。
	...(await importOriginal<typeof import("../apiKey/public-agents-chat-response")>()),
	persistAgentsChatConversationTurn,
	persistInterruptedAgentsChatRun,
}));

// Agent Harness 前置事实：与 task.agents-bridge.stream.test.ts 相同的替身。
vi.mock("../memory/memory.service", () => ({
	buildUserMemoryContext,
	formatMemoryContextForPrompt: () => "",
	resetUserConversation: vi.fn(),
}));

vi.mock("../asset/asset.repo", () => ({ listAssetsForUser }));

vi.mock("../flow/flow.repo", () => ({ getFlowForOwner, listFlowsByOwner }));

vi.mock("../model-catalog/model-catalog.public-chat-summary", () => ({
	loadPublicChatEnabledModelCatalogSummary,
}));

vi.mock("../agents/capability-bay.service", () => ({
	listEquippedWorkflowCapabilities,
	listDisabledSkillKeys,
	listReplacedSkillKeys,
	getBuiltInCapabilityAvailability,
}));

vi.mock("../../platform/node/prisma", () => ({
	getPrismaClient: () => ({
		users: {
			findUnique: vi.fn().mockResolvedValue(null),
		},
	}),
}));

// 首页直连的号池 I/O。
vi.mock("../../httpDebugLog", () => ({ fetchWithHttpDebugLog, getOrCreateRequestId: () => "req-test" }));

vi.mock("../muse-pool/muse-models.service", async (importOriginal) => ({
	...(await importOriginal<typeof import("../muse-pool/muse-models.service")>()),
	listMuseModels,
}));

vi.mock("../apiKey/public-chat-session.repo", async (importOriginal) => ({
	...(await importOriginal<typeof import("../apiKey/public-chat-session.repo")>()),
	findPublicChatSessionByKey,
	listPublicChatMessages,
}));

vi.mock("../../platform/node/agents-bridge-autostart", () => ({
	maybeAutostartAgentsBridge: vi.fn(),
}));

import {
	buildStablePublicChatTurnId,
	handlePublicAgentsChatRoute,
	hasAssistantOutputStarted,
	isBillableChatTurn,
	shouldSettleChatTurn,
} from "./public-agents-chat";
import {
	buildInflightChatTurnKey,
	interruptInflightChatTurn,
	registerInflightChatTurn,
} from "./chat-turn-inflight";
import {
	buildCanonicalAgentsBridgeFailure,
	stringifyCanonicalAgentsBridgeSuccess,
} from "./task.agents-bridge.test-fixtures";

const USER_ID = "user-1";
const ENV = {
	DB: {},
	NODE_ENV: "test",
	AGENTS_BRIDGE_BASE_URL: "http://agents.test",
	AGENTS_BRIDGE_TIMEOUT_MS: "5000",
	TAPCANVAS_API_BASE_URL: "https://api.tapcanvas.test",
	MUSE2API_BASE_URL: "http://muse-pool.test:18610",
	MUSE2API_API_KEY: "test-key",
} as unknown as WorkerEnv;
// 关掉首页直连开关后，同一句首页对话会落到完整 Agent Harness。
const HARNESS_ENV = { ...ENV, TAP_HOME_CHAT_DIRECT: "false" } as unknown as WorkerEnv;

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

// 真实的 Hono 应用 + 真实的路由 / 执行器，只替换计费、落库与上游 I/O。
const app = new Hono<AppEnv>();
app.use("*", async (c, next) => {
	c.set("userId", USER_ID);
	c.set("publicApi", true);
	c.set("auth", { sub: USER_ID });
	c.set("requestId", "req-billing-test");
	await next();
});
app.post("/chat", (c) => handlePublicAgentsChatRoute(c));
app.onError((error) => new Response(
	JSON.stringify({
		error: error instanceof Error ? error.message : String(error),
		code: (error as { code?: string }).code,
	}),
	{
		status: (error as { status?: number }).status ?? 500,
		headers: { "content-type": "application/json" },
	},
));

let turnCounter = 0;

type Turn = { sessionKey: string; clientPendingId: string; publicTurnId: string };

function nextTurn(): Turn {
	turnCounter += 1;
	const clientPendingId = `turn-${turnCounter}`;
	const sessionKey = `home:00000000-0000-4000-8000-${String(turnCounter).padStart(12, "0")}`;
	return {
		sessionKey,
		clientPendingId,
		publicTurnId: buildStablePublicChatTurnId({ userId: USER_ID, sessionKey, clientPendingId }),
	};
}

function chatBody(turn: Turn, stream: boolean): string {
	return JSON.stringify({
		prompt: "你好",
		displayPrompt: "你好",
		sessionKey: turn.sessionKey,
		modelKey: "muse-spark",
		clientPendingId: turn.clientPendingId,
		stream,
	});
}

async function chat(turn: Turn, options: Readonly<{ env?: WorkerEnv; stream?: boolean }> = {}): Promise<{ status: number; body: string }> {
	const response = await app.request("/chat", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: chatBody(turn, options.stream ?? true),
	}, options.env ?? ENV);
	return { status: response.status, body: await response.text() };
}

// Harness 流式响应：读到指定 SSE 帧后连续触发两次中断，用来覆盖「已出首字结算」与重复中断幂等。
async function interruptStreamingHarnessChat(
	turn: Turn,
	needle: string,
): Promise<{ body: string; firstInterrupt: boolean; secondInterrupt: boolean }> {
	const response = await app.request("/chat", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: chatBody(turn, true),
	}, HARNESS_ENV);
	const reader = response.body?.getReader();
	if (!reader) throw new Error("missing chat response body");
	const decoder = new TextDecoder();
	let body = "";
	let firstInterrupt = false;
	let secondInterrupt = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		body += decoder.decode(value, { stream: true });
		if (!firstInterrupt && body.includes(needle)) {
			const key = buildInflightChatTurnKey(USER_ID, turn.sessionKey);
			firstInterrupt = interruptInflightChatTurn(key, turn.publicTurnId, "chat_turn_user_interrupt");
			secondInterrupt = interruptInflightChatTurn(key, turn.publicTurnId, "chat_turn_user_interrupt");
		}
	}
	body += decoder.decode();
	return { body, firstInterrupt, secondInterrupt };
}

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

const bridgeSummary = {
	totalToolCalls: 0,
	succeededToolCalls: 0,
	failedToolCalls: 0,
	deniedToolCalls: 0,
	blockedToolCalls: 0,
	runMs: 10,
};

function stubBridgeResponse(payload: Record<string, unknown>, logicalTaskId: string): void {
	vi.stubGlobal("fetch", vi.fn(async () => new Response(
		stringifyCanonicalAgentsBridgeSuccess(payload, { logicalTaskId }),
		{ status: 200, headers: { "content-type": "application/json" } },
	)));
}

const bridgeContentFrame = (delta: string) =>
	`event: content\ndata: ${JSON.stringify({ delta })}\n\n`;
const bridgeBlockDeltaFrame = (textDelta: string) =>
	`event: block\ndata: ${JSON.stringify({ op: "delta", id: "text-main", textDelta })}\n\n`;

// 返回一条持续打开（不主动 close）的 bridge SSE 流，模拟模型正在生成、等待用户中断。
function hangingBridgeSse(frames: readonly string[] = []): Response {
	const encoder = new TextEncoder();
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const frame of frames) controller.enqueue(encoder.encode(frame));
		},
	});
	return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function expectBilling(outcome: "settled" | "released"): void {
	expect(settleChatBilling).toHaveBeenCalledTimes(outcome === "settled" ? 1 : 0);
	expect(releaseChatBilling).toHaveBeenCalledTimes(outcome === "released" ? 1 : 0);
}

function verdictResponse(turnVerdict: string, logicalStatus: string): Parameters<typeof isBillableChatTurn>[0] {
	return {
		id: "task-1",
		vendor: "agents",
		text: "回复",
		trace: {
			logicalTaskState: {
				version: 1,
				logicalTaskId: "task-1",
				status: logicalStatus,
				reasonCode: "reason",
				physicalRunStatus: "completed",
				deliveryStatus: "satisfied",
				taskNodeId: "root",
				taskRevision: 0,
				updatedAt: "2026-12-24T00:00:00.000Z",
				continuationTicket: null,
			},
			turnVerdict: { status: turnVerdict, reasons: ["reason"] },
		},
	} as unknown as Parameters<typeof isBillableChatTurn>[0];
}

describe("shouldSettleChatTurn", () => {
	it("系统失败/超时/空回复释放，用户停止仅已出首字结算", () => {
		expect(shouldSettleChatTurn({ billable: false, userInterrupted: false, assistantContentStarted: false })).toBe(false);
		expect(shouldSettleChatTurn({ billable: false, userInterrupted: true, assistantContentStarted: false })).toBe(false);
		expect(shouldSettleChatTurn({ billable: false, userInterrupted: true, assistantContentStarted: true })).toBe(true);
		expect(shouldSettleChatTurn({ billable: true, userInterrupted: false, assistantContentStarted: false })).toBe(true);
	});
});

describe("hasAssistantOutputStarted", () => {
	const event = (name: string, data: unknown) => ({ event: name, data }) as Parameters<typeof hasAssistantOutputStarted>[0];

	it("counts non-empty assistant text and produced results as first token", () => {
		expect(hasAssistantOutputStarted(event("content", { delta: "你" }))).toBe(true);
		expect(hasAssistantOutputStarted(event("block", { op: "delta", textDelta: "好" }))).toBe(true);
		expect(hasAssistantOutputStarted(event("block", { op: "start", block: { type: "text", text: "你好" } }))).toBe(true);
		expect(hasAssistantOutputStarted(event("block", { op: "set", block: { type: "media", items: [] } }))).toBe(true);
		expect(hasAssistantOutputStarted(event("item.updated", { delta: "好" }))).toBe(true);
		expect(hasAssistantOutputStarted(event("artifact-update", { artifact: {} }))).toBe(true);
		expect(hasAssistantOutputStarted(event("result", { response: {} }))).toBe(true);
	});

	it("ignores empty deltas and non-output lifecycle events", () => {
		expect(hasAssistantOutputStarted(event("content", { delta: "" }))).toBe(false);
		expect(hasAssistantOutputStarted(event("block", { op: "delta", textDelta: "" }))).toBe(false);
		expect(hasAssistantOutputStarted(event("block", { op: "start", block: { type: "text", text: "" } }))).toBe(false);
		expect(hasAssistantOutputStarted(event("block", { op: "end", id: "text-main" }))).toBe(false);
		expect(hasAssistantOutputStarted(event("thinking", { text: "请求已发送" }))).toBe(false);
		expect(hasAssistantOutputStarted(event("tool", { toolName: "Read", phase: "started" }))).toBe(false);
		expect(hasAssistantOutputStarted(event("done", { reason: "finished" }))).toBe(false);
	});
});

describe("isBillableChatTurn", () => {
	it("bills turns that delivered a reply, asked for input or suspended for a durable continuation", () => {
		expect(isBillableChatTurn(verdictResponse("satisfied", "succeeded"))).toBe(true);
		expect(isBillableChatTurn(verdictResponse("partial", "waiting_input"))).toBe(true);
		expect(isBillableChatTurn(verdictResponse("partial", "active"))).toBe(true);
		expect(isBillableChatTurn(verdictResponse("partial", "waiting_external"))).toBe(true);
	});

	it("never bills a failed or cancelled turn", () => {
		expect(isBillableChatTurn(verdictResponse("failed", "failed"))).toBe(false);
		expect(isBillableChatTurn(verdictResponse("satisfied", "failed"))).toBe(false);
		expect(isBillableChatTurn(verdictResponse("satisfied", "cancelled"))).toBe(false);
	});
});

describe("public chat turn billing", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		beginChatBilling.mockResolvedValue({
			effectId: "turn-1",
			reservationTaskId: "turn-1",
			reservedCredits: 500,
			modelKey: "muse-spark",
		});
		settleChatBilling.mockResolvedValue(undefined);
		releaseChatBilling.mockResolvedValue(undefined);
		let sequence = 0;
		startPublicChatExecutionRecorder.mockResolvedValue({
			recordBridgeEvent: vi.fn(async () => undefined),
			recordDurableBridgeEvent: vi.fn(async () => ({ seq: (sequence += 1) })),
			finishSucceeded: vi.fn(async () => undefined),
			finishFailed: vi.fn(async () => undefined),
		});
		registerAgentsChatPublication.mockResolvedValue(null);
		completeAgentsChatPublication.mockResolvedValue(undefined);
		deferAgentsChatPublication.mockResolvedValue(undefined);
		persistAgentsChatConversationTurn.mockResolvedValue(undefined);
		persistInterruptedAgentsChatRun.mockResolvedValue(undefined);
		buildUserMemoryContext.mockResolvedValue({
			rollups: { session: [], chapter: [], book: [], project: [] },
			userPreferences: [],
			projectFacts: [],
			bookFacts: [],
			chapterFacts: [],
			artifactRefs: [],
			recentConversation: [],
		});
		listAssetsForUser.mockResolvedValue([]);
		loadPublicChatEnabledModelCatalogSummary.mockResolvedValue({ summary: null, error: null });
		listEquippedWorkflowCapabilities.mockResolvedValue([]);
		listDisabledSkillKeys.mockResolvedValue([]);
		listReplacedSkillKeys.mockResolvedValue([]);
		getBuiltInCapabilityAvailability.mockResolvedValue({
			systemDisabledKeys: [],
			userDisabledKeys: [],
			disabledKeys: [],
		});
		listMuseModels.mockResolvedValue([chatModel]);
		findPublicChatSessionByKey.mockResolvedValue({ id: "session-1" });
		listPublicChatMessages.mockResolvedValue([]);
		fetchWithHttpDebugLog.mockResolvedValue(sseResponse([deltaFrame("你"), deltaFrame("好")]));
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	describe("首页直连号池（home-direct-chat）", () => {
		it("上游正常回复：按模型单价结算", async () => {
			const result = await chat(nextTurn());

			expect(result.status).toBe(200);
			expect(result.body).toContain(`event: result`);
			expect(result.body).toContain("你好");
			expectBilling("settled");
		});

		it("上游返回 502：全额解冻，不扣费", async () => {
			fetchWithHttpDebugLog.mockResolvedValue(new Response("upstream unavailable", { status: 502 }));

			const result = await chat(nextTurn());

			expect(result.body).toContain("home_chat_upstream_failed");
			expect(result.body).not.toContain(`event: result\n`);
			expectBilling("released");
		});

		it("上游超时：全额解冻，不扣费", async () => {
			// 号池迟迟不回字节，撞上空闲超时（下限 5s，这里把计时器缩短到 20ms）。
			vi.spyOn(AbortSignal, "timeout").mockImplementation(((ms: number) => {
				const controller = new AbortController();
				setTimeout(() => controller.abort(new DOMException("signal timed out", "TimeoutError")), Math.min(ms, 20));
				return controller.signal;
			}) as typeof AbortSignal.timeout);
			fetchWithHttpDebugLog.mockImplementation((_c: unknown, _url: string, init: RequestInit) =>
				new Promise((_resolve, reject) => {
					init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
				}));

			const result = await chat(nextTurn());

			expect(result.body).toContain("home_chat_upstream_timeout");
			expectBilling("released");
		});

		it("非流式请求同样只在拿到回复后结算", async () => {
			const succeeded = await chat(nextTurn(), { stream: false });
			expectBilling("settled");
			expect(JSON.parse(succeeded.body).text).toBe("你好");

			vi.clearAllMocks();
			fetchWithHttpDebugLog.mockResolvedValue(new Response("upstream unavailable", { status: 502 }));
			const failed = await chat(nextTurn(), { stream: false });
			expectBilling("released");
			expect(failed.status).toBe(502);
		});
	});

	describe("Agent Harness", () => {
		it("回合成功：按模型单价结算", async () => {
			const turn = nextTurn();
			stubBridgeResponse({
				id: "agent-billing-success",
				text: "你好，有什么可以帮你？",
				trace: { toolCalls: [], summary: bridgeSummary, turns: [] },
			}, turn.publicTurnId);

			const result = await chat(turn, { env: HARNESS_ENV });

			expect(result.body).toContain("你好，有什么可以帮你？");
			expect(fetchWithHttpDebugLog).not.toHaveBeenCalled();
			expectBilling("settled");
		});

		it("回合以失败判定结束（turnVerdict=failed）：全额解冻，不扣费", async () => {
			const turn = nextTurn();
			stubBridgeResponse({
				id: "agent-billing-failed",
				text: "",
				trace: {
					...buildCanonicalAgentsBridgeFailure("runtime_completion_explicit_failure"),
					toolCalls: [],
					summary: bridgeSummary,
					turns: [],
				},
			}, turn.publicTurnId);

			const result = await chat(turn, { env: HARNESS_ENV });

			expect(result.body).toContain('"status":"failed"');
			expectBilling("released");
		});

		it("执行器不可用（bridge 抛错）：全额解冻，不扣费", async () => {
			vi.stubGlobal("fetch", vi.fn(async () => new Response("bridge unavailable", { status: 502 })));

			const result = await chat(nextTurn(), { env: HARNESS_ENV });

			expect(result.body).toContain(`event: error`);
			expectBilling("released");
		});

		it("非流式请求里失败判定的回合同样解冻", async () => {
			const turn = nextTurn();
			stubBridgeResponse({
				id: "agent-billing-failed",
				text: "",
				trace: {
					...buildCanonicalAgentsBridgeFailure("runtime_completion_explicit_failure"),
					toolCalls: [],
					summary: bridgeSummary,
					turns: [],
				},
			}, turn.publicTurnId);

			const result = await chat(turn, { env: HARNESS_ENV, stream: false });

			expect(JSON.parse(result.body).trace.turnVerdict.status).toBe("failed");
			expectBilling("released");
		});
	});

	describe("回合被中断", () => {
		it.each([
			["chat_turn_user_interrupt", "released"],
			["provider_stream_interrupted", "released"],
		] as const)("中断原因 %s → %s", async (reasonCode, outcome) => {
			const turn = nextTurn();
			fetchWithHttpDebugLog.mockImplementation((_c: unknown, _url: string, init: RequestInit) =>
				new Promise((_resolve, reject) => {
					init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
				}));

			const pending = chat(turn);
			await vi.waitFor(() => expect(fetchWithHttpDebugLog).toHaveBeenCalledTimes(1));
			interruptInflightChatTurn(buildInflightChatTurnKey(USER_ID, turn.sessionKey), turn.publicTurnId, reasonCode);
			const result = await pending;

			expect(result.body).toContain("turn_interrupted");
			// 未输出首字前用户停止与上游中断都全额退；已出首字后用户停止才结算。
			expectBilling(outcome);
		});

		it("用户停止前已输出首字：照常结算", async () => {
			const turn = nextTurn();
			fetchWithHttpDebugLog.mockImplementation((_c: unknown, _url: string, init: RequestInit) => {
				const encoder = new TextEncoder();
				const stream = new ReadableStream<Uint8Array>({
					start(controller) {
						const delta = "这是模型已经输出的首字与后续内容，长度超过刷新阈值，确保事件已发出。";
						controller.enqueue(encoder.encode(`data: ${JSON.stringify(deltaFrame(delta))}\n\n`));
						init.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
					},
				});
				return Promise.resolve(new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }));
			});

			const pending = chat(turn);
			await vi.waitFor(() => expect(fetchWithHttpDebugLog).toHaveBeenCalledTimes(1));
			await new Promise(resolve => setTimeout(resolve, 150));
			interruptInflightChatTurn(buildInflightChatTurnKey(USER_ID, turn.sessionKey), turn.publicTurnId, "chat_turn_user_interrupt");
			await pending;

			expectBilling("settled");
		});

		describe("Agent Harness 与同步路径", () => {
			it("流式：首 token 前主动停止 → 全额解冻，重复中断只解冻一次", async () => {
				const turn = nextTurn();
				const fetchMock = vi.fn(async () => hangingBridgeSse());
				vi.stubGlobal("fetch", fetchMock);
				const pending = chat(turn, { env: HARNESS_ENV });
				await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

				const key = buildInflightChatTurnKey(USER_ID, turn.sessionKey);
				expect(interruptInflightChatTurn(key, turn.publicTurnId, "chat_turn_user_interrupt")).toBe(true);
				expect(interruptInflightChatTurn(key, turn.publicTurnId, "chat_turn_user_interrupt")).toBe(false);
				const result = await pending;

				expect(result.body).toContain("turn_interrupted");
				expectBilling("released");
			});

			it("流式：首 token（content 增量）已产出后主动停止 → 正常结算，重复中断只结算一次", async () => {
				const turn = nextTurn();
				vi.stubGlobal("fetch", vi.fn(async () => hangingBridgeSse([
					bridgeContentFrame("这是模型已经输出的首字与后续内容。"),
				])));

				const result = await interruptStreamingHarnessChat(turn, "event: content");

				expect(result.firstInterrupt).toBe(true);
				expect(result.secondInterrupt).toBe(false);
				expect(result.body).toContain("turn_interrupted");
				expectBilling("settled");
			});

			it("流式：首 token 来自 content-block 增量时同样结算", async () => {
				const turn = nextTurn();
				vi.stubGlobal("fetch", vi.fn(async () => hangingBridgeSse([
					bridgeBlockDeltaFrame("首字"),
				])));

				const result = await interruptStreamingHarnessChat(turn, "event: block");

				expect(result.firstInterrupt).toBe(true);
				expect(result.body).toContain("turn_interrupted");
				expectBilling("settled");
			});

			it("流式：系统恢复中断（provider_stream_interrupted）仍按失败解冻", async () => {
				const turn = nextTurn();
				vi.stubGlobal("fetch", vi.fn(async () => hangingBridgeSse([
					bridgeContentFrame("已经输出的内容"),
				])));
				const response = await app.request("/chat", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: chatBody(turn, true),
				}, HARNESS_ENV);
				const reader = response.body!.getReader();
				const decoder = new TextDecoder();
				let body = "";
				let interrupted = false;
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					body += decoder.decode(value, { stream: true });
					if (!interrupted && body.includes("event: content")) {
						interrupted = true;
						interruptInflightChatTurn(
							buildInflightChatTurnKey(USER_ID, turn.sessionKey),
							turn.publicTurnId,
							"provider_stream_interrupted",
						);
					}
				}

				expect(body).toContain("turn_interrupted");
				expectBilling("released");
			});

			it("非流式：未产出首 token 前主动停止 → 全额解冻", async () => {
				const turn = nextTurn();
				const fetchMock = vi.fn(async () => hangingBridgeSse());
				vi.stubGlobal("fetch", fetchMock);
				const pending = chat(turn, { env: HARNESS_ENV, stream: false });
				await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

				expect(interruptInflightChatTurn(
					buildInflightChatTurnKey(USER_ID, turn.sessionKey),
					turn.publicTurnId,
					"chat_turn_user_interrupt",
				)).toBe(true);
				await pending;

				expectBilling("released");
			});

			it("非流式：产出首 token 后主动停止 → 正常结算", async () => {
				const turn = nextTurn();
				let contentSeen = false;
				startPublicChatExecutionRecorder.mockResolvedValue({
					recordBridgeEvent: vi.fn(async (event: { event?: string }) => {
						if (event?.event === "content") contentSeen = true;
					}),
					recordDurableBridgeEvent: vi.fn(async () => ({ seq: 1 })),
					finishSucceeded: vi.fn(async () => undefined),
					finishFailed: vi.fn(async () => undefined),
				});
				vi.stubGlobal("fetch", vi.fn(async () => hangingBridgeSse([
					bridgeContentFrame("已经输出的首字与部分内容"),
				])));
				const pending = chat(turn, { env: HARNESS_ENV, stream: false });
				await vi.waitFor(() => expect(contentSeen).toBe(true));
				await new Promise(resolve => setTimeout(resolve, 20));

				expect(interruptInflightChatTurn(
					buildInflightChatTurnKey(USER_ID, turn.sessionKey),
					turn.publicTurnId,
					"chat_turn_user_interrupt",
				)).toBe(true);
				await pending;

				expectBilling("settled");
			});
		});
	});

	it("同一会话已有回合在飞、本条未启动即被拒绝：全额解冻", async () => {
		const turn = nextTurn();
		const prior = registerInflightChatTurn(buildInflightChatTurnKey(USER_ID, turn.sessionKey), "prior-turn");
		try {
			const result = await chat(turn);

			expect(result.status).toBe(409);
			expect(result.body).toContain("chat_turn_inflight");
			expect(fetchWithHttpDebugLog).not.toHaveBeenCalled();
			expectBilling("released");
		} finally {
			prior?.release();
		}
	});
});
