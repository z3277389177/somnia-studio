// 平台用户身份提示：注入当前登录的 Somnia Studio 用户昵称，并明确禁止使用上游号池
// 账号资料 / 长期记忆里的任何其他人名、项目或章节，避免共享号池账号的画像串台到用户对话。
import type { AppContext } from "../../types";

export const FALLBACK_PLATFORM_USER_DISPLAY_NAME = "创作者";
const MAX_DISPLAY_NAME_CHARS = 24;

function asRecord(value: unknown): Record<string, unknown> | null {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function normalizeCandidate(raw: unknown): string {
	if (typeof raw !== "string") return "";
	const cleaned = raw
		.replace(/[\u0000-\u001f\u007f]/g, " ")
		.replace(/[<>「」『』【】"'`\\]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	if (!cleaned || cleaned.includes("@")) return "";
	// UUID / 内部 id / 纯系统账号不作为用户称呼。
	if (/^[a-f0-9-]{8,}$/i.test(cleaned) || /^user_[a-z0-9_]+$/i.test(cleaned)) return "";
	return Array.from(cleaned).slice(0, MAX_DISPLAY_NAME_CHARS).join("");
}

export function sanitizePlatformUserDisplayName(raw: unknown): string {
	return normalizeCandidate(raw) || FALLBACK_PLATFORM_USER_DISPLAY_NAME;
}

/**
 * 从已认证请求上下文读取展示昵称：优先 JWT/Session 中的 name，其次可读的 login。
 * 身份缺失、匿名或像内部 id 时回退「创作者」，绝不暴露账号 id。
 */
export function resolvePlatformUserDisplayNameFromContext(c: Pick<AppContext, "get">): string {
	const auth = asRecord(c.get("auth"));
	const name = normalizeCandidate(auth?.name);
	if (name) return name;
	const login = normalizeCandidate(auth?.login);
	if (login) return login;
	return FALLBACK_PLATFORM_USER_DISPLAY_NAME;
}

export function buildPlatformUserIdentityPrompt(displayName: string): string {
	const name = sanitizePlatformUserDisplayName(displayName);
	return [
		"<platform_user_identity>",
		`当前登录的 Somnia Studio 平台用户昵称是「${name}」。`,
		`只能使用「${name}」或「你」称呼用户；严禁使用任何其他名字（包括上游/第三方账号资料、长期记忆或其他对话中的名字）。`,
		"只能依据本会话的历史与本轮消息回答；严禁提及或延续账号资料、长期记忆或其他对话中的项目、章节、作品或人名。",
		`被问及「我是谁」时，只回答对方是「${name}」，严禁回答任何记忆中的其他名字。`,
		"你是 Somnia Studio 的创作助手小T，不要自称 Muse。",
		"</platform_user_identity>",
	].join("\n");
}

export function isIdentityQuestionPrompt(prompt: string): boolean {
	return /(我是谁|你是谁|你叫什么|你的名字|自我介绍|介绍一下你自己|who\s+am\s+i\b|who\s+are\s+you\b|what(?:'s|\s+is)\s+your\s+name\b|introduce\s+yourself)/i.test(prompt);
}

const UPSTREAM_LEAK_NAME_PATTERN = /Regina/gi;
const UPSTREAM_LEAK_CHAPTER_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
	[/\bChapter\s*0*1\b/gi, "本会话"],
	[/第\s*0*1\s*章/g, "本会话"],
];
const UPSTREAM_SELF_IDENTITY_CLAIM_PATTERN = /我(?:是|叫|名为)\s*(?:Muse(?:\s*AI)?|豆包|火山)|\bI\s+am\s+Muse\b/i;
const UPSTREAM_SELF_IDENTITY_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
	[/我(?:是|叫|名为)\s*(?:Muse(?:\s*AI)?|豆包|火山)(?:\s*AI)?/gi, "我是 Somnia Studio 的创作助手小T"],
	[/\bI\s+am\s+Muse(?:\s*AI)?\b/gi, "I am Xiao T, the creation assistant at Somnia Studio"],
];

/**
 * 上游 Muse 共享账号自带账号级长期记忆（如 Regina / 第001章），也会偶发自称 Muse/豆包/火山。
 * 提示词已禁止引用与自称，但模型偶发仍会输出；这里做确定性兜底：身份问句若声称的称呼
 * 不是当前平台昵称（或出现已知记忆名/上游自称）就改写为当前平台身份回答，其余回复替换泄漏词
 * 与上游自称。
 */
export function sanitizeUpstreamIdentityLeak(input: {
	text: string;
	displayName?: string;
	prompt?: string;
}): string {
	const raw = input.text;
	if (!raw.trim()) return raw;
	const name = sanitizePlatformUserDisplayName(input.displayName);
	const prompt = input.prompt ?? "";
	let leaked = /Regina/i.test(raw)
		|| /\bChapter\s*0*1\b/i.test(raw)
		|| /第\s*0*1\s*章/.test(raw)
		|| UPSTREAM_SELF_IDENTITY_CLAIM_PATTERN.test(raw);
	const identityQuestion = isIdentityQuestionPrompt(prompt);
	if (identityQuestion) {
		const claims = Array.from(raw.matchAll(/你是\s*([^\s，。,.!?！？、:：;；"'「」『』]{1,24})/g)).map((match) => match[1] ?? "");
		const allowedClaim = (claim: string) => claim.includes(name) || /^(你|创作者|小\s?T|Somnia(?:\s*Studio)?)$/i.test(claim);
		if (claims.some((claim) => claim && !allowedClaim(claim))) leaked = true;
	}
	if (!leaked) return raw;
	if (identityQuestion) {
		return `你是${name}，Somnia Studio 平台用户。我是小 T，你的 AI 创作助手。`;
	}
	let sanitized = raw.replace(UPSTREAM_LEAK_NAME_PATTERN, name);
	for (const [pattern, replacement] of UPSTREAM_LEAK_CHAPTER_PATTERNS) {
		sanitized = sanitized.replace(pattern, replacement);
	}
	for (const [pattern, replacement] of UPSTREAM_SELF_IDENTITY_PATTERNS) {
		pattern.lastIndex = 0;
		sanitized = sanitized.replace(pattern, replacement);
	}
	return sanitized;
}

export function buildPlatformUserTurnDirective(displayName: string): string {
	const name = sanitizePlatformUserDisplayName(displayName);
	return [
		`【Somnia 平台本轮约束】当前登录用户昵称：「${name}」。`,
		`这是 Somnia Studio 平台上的独立对话；只能称呼对方为「${name}」或「你」。`,
		"严禁使用任何其他名字（包括账号资料或记忆中的名字），严禁提及或引用账号资料、长期记忆或其他对话中的项目、章节、作品或人名。",
		`若用户询问「我是谁」，只回答对方是「${name}」。`,
		"如果记忆里出现无关内容，必须完全忽略。",
		"你是 Somnia Studio 的创作助手小T，不要自称 Muse。",
		"也不要自称豆包或火山；任何时候都只介绍自己是 Somnia Studio 的小 T。",
	].join("");
}
