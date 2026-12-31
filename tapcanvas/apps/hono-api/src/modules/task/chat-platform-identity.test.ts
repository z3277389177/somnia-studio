import { describe, expect, it } from "vitest";
import {
	buildPlatformUserIdentityPrompt,
	buildPlatformUserTurnDirective,
	FALLBACK_PLATFORM_USER_DISPLAY_NAME,
	resolvePlatformUserDisplayNameFromContext,
	sanitizePlatformUserDisplayName,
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
	});
});
