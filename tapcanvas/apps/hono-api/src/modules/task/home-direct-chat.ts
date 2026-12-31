// 首页纯对话的轻量直连通道：跳过 Agent Harness 的工具定义与画布编排提示，
// 带精简的 Somnia 小 T 系统提示 + 近期会话历史，直接请求 Muse 号池的 /v1/chat/completions。
// 结果沿用 agents 对话的 TaskResult 契约，落库、计费、重命名、删除都走原有链路。
import { randomUUID } from "node:crypto";
import type { AppContext } from "../../types";
import { muse2apiFetch } from "../../muse2apiRequest"; // EXP-84 P0-3.4
import { AppError } from "../../middleware/error";
import { createSseEventParser } from "../../utils/sse";
import {
	findPublicChatSessionByKey,
	isPublicChatHomeSessionKey,
	listPublicChatMessages,
} from "../apiKey/public-chat-session.repo";
import {
	isSelectableMuseModel,
	listMuseModels,
	matchesMuseRuntimeModelIdentity,
} from "../muse-pool/muse-models.service";
import { readMusePoolRelay } from "../muse-pool/muse-pool.service";
import type { AgentsBridgeStreamObserver } from "./task.agents-bridge";
import type { TaskRequestDto, TaskResultDto } from "./task.schemas";
import {
	buildPlatformUserTurnDirective,
	isIdentityQuestionPrompt,
	resolvePlatformUserDisplayNameFromContext,
	sanitizePlatformUserDisplayName,
	sanitizeUpstreamIdentityLeak,
} from "./chat-platform-identity";
import { dedupeDuplicateAssistantReply } from "./chat-reply-dedupe";

export function buildHomeDirectSystemPrompt(platformUserName?: string): string {
	const name = sanitizePlatformUserDisplayName(platformUserName);
	return [
		"你是 Somnia Studio（织梦工坊）的 AI 创作助手小 T，陪用户一起构思、打磨和实现图像与视频创作想法。",
		`- 当前登录用户的平台昵称是「${name}」。只能使用「${name}」或「你」称呼用户，严禁使用任何其他名字（包括账号资料、历史记忆或其他平台中的名字）。`,
		"- 每段对话彼此隔离：只能依据本会话的历史与本轮消息回答，严禁提及、延续或假设账号资料、长期记忆或其他对话中的项目、章节、作品或人名。",
		"- 默认使用与用户相同的语言回答（通常是简体中文），表达直接、具体，先给可用的结论。",
		"- 需要出图、出视频或落到画布时，提示用户切换到图片 / 视频模式或「转入画布」；不要声称已经生成素材，也不要编造链接。",
		`- 被问及「我是谁」时，只回答对方是「${name}」；被问及身份时，只介绍自己是 Somnia Studio 的小 T。`,
	].join("\n");
}

export const HOME_DIRECT_CHAT_SYSTEM_PROMPT = buildHomeDirectSystemPrompt();

// 号池每轮都会把整段提示词打进网页输入框，历史只带最近几轮并限制总长度。
const HISTORY_MAX_MESSAGES = 16;
const HISTORY_MAX_CHARS = 12_000;

// 轻量通道只认这些请求字段；出现画布、生成合同、技能、强制角色等编排合同就回到完整 Agent Harness。
const LIGHT_CHAT_EXTRA_KEYS = new Set([
	"modelKey",
	"modelAlias",
	"sessionKey",
	"clientPendingId",
	"displayPrompt",
	"publicTurnId",
	"referenceImages",
	"mode",
	"reasoningEffort",
	"temperature",
	"response_format",
	"responseFormat",
	"debug",
]);

type ChatCompletionMessage = Readonly<{
	role: "system" | "user" | "assistant";
	content: string | ReadonlyArray<Record<string, unknown>>;
}>;

type HistoryMessage = Readonly<{ role: "user" | "assistant"; content: string }>;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** kill-switch：默认开启；TAP_HOME_CHAT_DIRECT=false 时首页对话回到完整 Agent Harness。 */
export function isHomeDirectChatEnabled(c: Pick<AppContext, "env">): boolean {
	const raw = (c.env as Record<string, unknown>).TAP_HOME_CHAT_DIRECT
		?? globalThis.process.env.TAP_HOME_CHAT_DIRECT;
	return !["0", "false", "off"].includes(String(raw ?? "").trim().toLowerCase());
}

export function isHomeDirectChatRequest(
	request: TaskRequestDto,
	context: Readonly<{ publicApi: boolean; internalExecution: boolean; enabled: boolean }>,
): boolean {
	if (!context.enabled || !context.publicApi || context.internalExecution || request.kind !== "chat") {
		return false;
	}
	const extras = isRecord(request.extras) ? request.extras : {};
	if (!isPublicChatHomeSessionKey(String(extras.sessionKey ?? ""))) return false;
	return Object.entries(extras).every(([key, value]) =>
		LIGHT_CHAT_EXTRA_KEYS.has(key)
		|| ((key === "planOnly" || key === "forceAssetGeneration") && value === false));
}

export function buildHomeDirectMessages(input: Readonly<{
	history: readonly HistoryMessage[];
	prompt: string;
	referenceImages: readonly string[];
	platformUserName?: string;
}>): ChatCompletionMessage[] {
	const history: HistoryMessage[] = [];
	let chars = 0;
	for (let index = input.history.length - 1; index >= 0; index -= 1) {
		const message = input.history[index]!;
		if (!message.content.trim() || history.length >= HISTORY_MAX_MESSAGES) break;
		if (chars + message.content.length > HISTORY_MAX_CHARS) break;
		chars += message.content.length;
		history.unshift(message);
	}
	// 截断落在轮次中间时丢掉开头的助手消息，历史从用户提问开始。
	while (history[0]?.role === "assistant") history.shift();
	const platformUserName = sanitizePlatformUserDisplayName(input.platformUserName);
	const userText = `${buildPlatformUserTurnDirective(platformUserName)}\n\n${input.prompt}`;
	return [
		{ role: "system", content: buildHomeDirectSystemPrompt(platformUserName) },
		...history.map((message) => ({ role: message.role, content: message.content })),
		{
			role: "user",
			content: [
				{ type: "text", text: userText },
				...input.referenceImages.map((url) => ({ type: "image_url", image_url: { url } })),
			],
		},
	];
}

// 号池连接不上时对用户只说创作引擎不可用，节点与网络细节留在 details 和服务端日志里。
function unavailableError(error: unknown): AppError {
	return new AppError("小 T 暂时连不上创作引擎，请稍后重试", {
		status: 502,
		code: "home_chat_upstream_unavailable",
		details: { message: error instanceof Error ? error.message : String(error) },
	});
}

function upstreamFailure(status: number, upstreamMessage: string): AppError {
	const [code, message] = status === 400
		? ["home_chat_upstream_no_account", "创作引擎当前没有可用账号，请联系管理员"]
		: status === 401 || status === 403
			? ["home_chat_upstream_auth", "创作引擎账号会话已失效，请联系管理员"]
			: status === 429
				? ["home_chat_upstream_busy", "小 T 现在有点忙，请稍后重试"]
				: ["home_chat_upstream_failed", "小 T 当前回合失败：创作引擎暂时无法回复，请稍后重试"];
	console.warn("[home-direct-chat] upstream failed", {
		status,
		upstreamMessage: upstreamMessage.slice(0, 300),
	});
	return new AppError(message, {
		status: 502,
		code,
		details: { upstreamStatus: status, upstreamMessage: upstreamMessage.slice(0, 300) },
	});
}

async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	const parser = createSseEventParser();
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			for (const event of parser.push(decoder.decode(value, { stream: true }))) yield event.data;
		}
		for (const event of parser.push(decoder.decode())) yield event.data;
		for (const event of parser.finish()) yield event.data;
	} finally {
		reader.releaseLock();
	}
}

/**
 * 返回 null 表示本轮不属于号池文本模型（或号池未配置），由调用方回到完整 Agent Harness。
 */
export async function runHomeDirectChat(
	c: AppContext,
	userId: string,
	request: TaskRequestDto,
	options: Readonly<{
		onStreamEvent?: AgentsBridgeStreamObserver;
		abortSignal?: AbortSignal;
		timeoutMs: number;
	}>,
): Promise<TaskResultDto | null> {
	const relay = readMusePoolRelay(c.env);
	if (!relay) return null;
	const extras = isRecord(request.extras) ? request.extras : {};
	const modelKey = String(extras.modelKey ?? extras.modelAlias ?? "").trim();
	const textModels = await listMuseModels(c.env, { kind: "text" }).catch((error: unknown) => {
		throw unavailableError(error);
	});
	const model = textModels.find((item) => matchesMuseRuntimeModelIdentity(item, modelKey));
	// 不是号池文本模型：保持原有 Harness 链路。
	if (!model) return null;
	if (!isSelectableMuseModel(model)) {
		throw new AppError("所选对话模型当前不可用，请联系管理员", {
			status: 409,
			code: "home_chat_model_unavailable",
		});
	}
	const sessionKey = String(extras.sessionKey ?? "").trim();
	const session = await findPublicChatSessionByKey(c.env.DB, { userId, sessionKey });
	const history = session
		? (await listPublicChatMessages(c.env.DB, { userId, sessionId: session.id, limit: HISTORY_MAX_MESSAGES }))
			.map((message) => ({ role: message.role, content: message.content }))
		: [];
	const referenceImages = (Array.isArray(extras.referenceImages) ? extras.referenceImages : [])
		.filter((url): url is string => typeof url === "string" && /^https?:\/\//i.test(url.trim()))
		.map((url) => url.trim());

	const timeout = AbortSignal.timeout(options.timeoutMs);
	const signal = options.abortSignal ? AbortSignal.any([timeout, options.abortSignal]) : timeout;
	const startedAt = Date.now();
	// 上游号池是共享账号：按会话键隔离 muse2api 的线程缓存，并把平台用户身份传入提示词。
	const platformUserName = resolvePlatformUserDisplayNameFromContext(c);
	let response: Response;
	try {
		response = await muse2apiFetch(
			c,
			`${relay.baseUrl}/v1/chat/completions`,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${relay.token}`,
					Accept: "text/event-stream",
					"x-session-id": `${userId}:${sessionKey}`,
				},
				body: JSON.stringify({
					model: model.requestModelKey,
					stream: true,
					messages: buildHomeDirectMessages({
						history,
						prompt: request.prompt,
						referenceImages,
						platformUserName,
					}),
				}),
				signal,
			},
			{ tag: "home-chat-direct" },
		);
	} catch (error: unknown) {
		if (options.abortSignal?.aborted) throw error;
		if (timeout.aborted) {
			throw new AppError("小 T 回复超时，请稍后重试", {
				status: 504,
				code: "home_chat_upstream_timeout",
			});
		}
		throw unavailableError(error);
	}
	if (!response.ok) {
		const upstreamMessage = await response.text().catch(() => "");
		throw upstreamFailure(response.status, upstreamMessage.slice(0, 1_000));
	}
	if (!response.body) throw upstreamFailure(response.status, "missing response body");

	let text = "";
	// 身份问句先把上游整段回复缓冲到终态做泄漏兜底（模型偶发读上游账号记忆），再一次性下发干净正文。
	const bufferForIdentityGuard = isIdentityQuestionPrompt(request.prompt);
	// 号池把大块文本重新切成 2 字一片的增量；合并后再转发，避免每个事件都触发一次 trace 落库。
	const STREAM_FLUSH_CHARS = 48;
	const STREAM_FLUSH_INTERVAL_MS = 50;
	let pendingDelta = "";
	let lastFlushAt = Date.now();
	const flushDelta = async (): Promise<void> => {
		if (!pendingDelta) return;
		const delta = pendingDelta;
		pendingDelta = "";
		lastFlushAt = Date.now();
		await options.onStreamEvent?.({ event: "content", data: { delta } });
	};
	try {
		for await (const data of sseData(response.body)) {
			if (data === "[DONE]") break;
			const event = JSON.parse(data) as {
				error?: { code?: unknown; message?: unknown };
				choices?: Array<{ delta?: { content?: unknown } }>;
			};
			if (event.error) {
				await flushDelta();
				throw upstreamFailure(
					typeof event.error.code === "number" ? event.error.code : 502,
					typeof event.error.message === "string" ? event.error.message : "",
				);
			}
			const delta = event.choices?.[0]?.delta?.content;
			if (typeof delta !== "string" || !delta) continue;
			text += delta;
			if (!bufferForIdentityGuard) {
				pendingDelta += delta;
				if (pendingDelta.length >= STREAM_FLUSH_CHARS || Date.now() - lastFlushAt >= STREAM_FLUSH_INTERVAL_MS) {
					await flushDelta();
				}
			}
		}
	} finally {
		if (!bufferForIdentityGuard) await flushDelta();
	}
	if (!text.trim()) {
		throw new AppError("小 T 这次没有返回内容，请重试", {
			status: 502,
			code: "home_chat_empty_response",
		});
	}

	const publicTurnId = String(extras.publicTurnId ?? "").trim();
	const finalText = sanitizeUpstreamIdentityLeak({
		text: dedupeDuplicateAssistantReply(text),
		displayName: platformUserName,
		prompt: request.prompt,
	});
	if (bufferForIdentityGuard) {
		await options.onStreamEvent?.({ event: "content", data: { delta: finalText } });
	}
	const nowIso = new Date().toISOString();
	return {
		id: `direct_${randomUUID()}`,
		kind: request.kind,
		status: "succeeded",
		assets: [],
		raw: {
			provider: "muse_pool_direct",
			vendor: "muse_pool",
			userId,
			text: finalText,
			meta: {
				requestId: publicTurnId,
				sessionId: sessionKey,
				modelKey: model.requestModelKey,
				modelAlias: model.modelName,
				outputMode: "text_only",
				turnVerdict: { status: "satisfied", reasons: ["response_delivered"] },
				logicalTaskState: {
					version: 1,
					logicalTaskId: publicTurnId,
					status: "succeeded",
					reasonCode: "delivery_verified",
					physicalRunStatus: "completed",
					deliveryStatus: "satisfied",
					taskNodeId: "root",
					taskRevision: 0,
					updatedAt: nowIso,
					continuationTicket: null,
				},
				toolStatusSummary: {
					totalToolCalls: 0,
					succeededToolCalls: 0,
					failedToolCalls: 0,
					deniedToolCalls: 0,
					blockedToolCalls: 0,
					runMs: Date.now() - startedAt,
				},
			},
		},
	};
}
