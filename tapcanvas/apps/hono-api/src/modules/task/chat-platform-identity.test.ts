import { describe, expect, it } from "vitest";
import {
	buildPlatformUserIdentityPrompt,
	buildPlatformUserTurnDirective,
	FALLBACK_PLATFORM_USER_DISPLAY_NAME,
	isIdentityQuestionPrompt,
	resolvePlatformUserDisplayNameFromContext,
	sanitizePlatformUserDisplayName,
	sanitizeUpstreamIdentityLeak,
} from "./chat-platform-identity";

describe("chat platform identity", () => {
	it("prefers the authenticated name and falls back to a readable creator label", () => {
		const withName = { get: (key: string) => (key === "auth" ? { name: " 小明 ", login: "xm@example.com" } : undefined) };
		const loginOnly = { get: (key: string) => (key === "auth" ? { login: "dreamer01" } : undefined) };
		const internalId = { get: (key: string) => (key === "auth" ? { login: "user_abcdef0123456789" } : undefined) };
		const anonymous = { get: () => undefined };

		expect(resolvePlatformUserDisplayNameFromContext(withName as never)).toBe("小明");
		expect(resolvePlatformUserDisplayNameFromContext(loginOnly as never)).toBe("dreamer01");
		expect(resolvePlatformUserDisplayNameFromContext(internalId as never)).toBe(FALLBACK_PLATFORM_USER_DISPLAY_NAME);
		expect(resolvePlatformUserDisplayNameFromContext(anonymous as never)).toBe(FALLBACK_PLATFORM_USER_DISPLAY_NAME);
	});

	it("sanitizes untrusted nickname text before injecting it into prompts", () => {
		expect(sanitizePlatformUserDisplayName(" 测试\n用户 <script> ")).toBe("测试 用户 script");
		expect(sanitizePlatformUserDisplayName("a@b.com")).toBe(FALLBACK_PLATFORM_USER_DISPLAY_NAME);
		expect(sanitizePlatformUserDisplayName("")).toBe(FALLBACK_PLATFORM_USER_DISPLAY_NAME);
		expect(sanitizePlatformUserDisplayName("字".repeat(80)).length).toBe(24);
	});

	it("builds identity and anti-cross-session constraints for system and turn prompts", () => {
		const system = buildPlatformUserIdentityPrompt("小明");
		expect(system).toContain("「小明」");
		expect(system).toContain("严禁使用任何其他名字");
		expect(system).toContain("长期记忆");
		const turn = buildPlatformUserTurnDirective("小明");
		expect(turn).toContain("【Somnia 平台本轮约束】");
		expect(turn).toContain("「小明」");
		expect(turn).toContain("如果记忆里出现无关内容，必须完全忽略");
		expect(turn).toContain("只回答对方是「小明」");
		expect(turn).toContain("你是 Somnia Studio 的创作助手小T，不要自称 Muse。");
		expect(system).toContain("只回答对方是「小明」");
		expect(system).toContain("你是 Somnia Studio 的创作助手小T，不要自称 Muse。");
	});

	it("rewrites upstream memory identity leaks deterministically", () => {
		expect(sanitizeUpstreamIdentityLeak({
			text: "我来确认一下你的身份信息，然后用一句话回答。\n你是 Regina。",
			displayName: "超级管理员",
			prompt: "我是谁？请只回复一句。",
		})).toBe("你是超级管理员，Somnia Studio 平台用户。我是小 T，你的 AI 创作助手。");
		expect(sanitizeUpstreamIdentityLeak({
			text: "你好，Regina。今天想继续推进第001章吗？",
			displayName: "超级管理员",
			prompt: "帮我写一段创意",
		})).toBe("你好，超级管理员。今天想继续推进本会话吗？");
		expect(sanitizeUpstreamIdentityLeak({
			text: "你是超级管理员，今天适合拍城市短片。",
			displayName: "超级管理员",
			prompt: "我是谁？",
		})).toBe("你是超级管理员，今天适合拍城市短片。");
		expect(sanitizeUpstreamIdentityLeak({
			text: "你好，今天想一起构思什么？",
			displayName: "超级管理员",
			prompt: "你好",
		})).toBe("你好，今天想一起构思什么？");
	});

	it("rewrites upstream self-identity claims and answers identity questions as 小 T", () => {
		expect(sanitizeUpstreamIdentityLeak({
			text: "你好，我是 Muse，很高兴认识你。",
			displayName: "小明",
			prompt: "你好",
		})).toBe("你好，我是 Somnia Studio 的创作助手小T，很高兴认识你。");
		expect(sanitizeUpstreamIdentityLeak({
			text: "I am Muse, your assistant.",
			displayName: "小明",
			prompt: "Hello",
		})).toBe("I am Xiao T, the creation assistant at Somnia Studio, your assistant.");
		expect(sanitizeUpstreamIdentityLeak({
			text: "我叫豆包，可以帮你创作。",
			displayName: "小明",
			prompt: "自我介绍",
		})).toBe("你是小明，Somnia Studio 平台用户。我是小 T，你的 AI 创作助手。");
		expect(sanitizeUpstreamIdentityLeak({
			text: "我是小 T，Somnia Studio 的创作助手。",
			displayName: "小明",
			prompt: "你叫什么名字？",
		})).toBe("我是小 T，Somnia Studio 的创作助手。");
		expect(isIdentityQuestionPrompt("请做个自我介绍")).toBe(true);
		expect(isIdentityQuestionPrompt("你的名字是什么")).toBe(true);
		expect(isIdentityQuestionPrompt("今天画什么")).toBe(false);
	});
});
