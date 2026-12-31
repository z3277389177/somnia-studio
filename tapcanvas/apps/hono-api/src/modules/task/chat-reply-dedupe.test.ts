import { describe, expect, it } from "vitest";
import { dedupeDuplicateAssistantReply, isNearDuplicateParagraph } from "./chat-reply-dedupe";

describe("chat reply dedupe", () => {
	it("keeps one copy of identical or near-duplicate greeting paragraphs", () => {
		const greeting = "你好，Regina。今天想继续推进第001章，还是先构思一个新的画面或视频想法？";
		expect(dedupeDuplicateAssistantReply(`${greeting}\n\n${greeting}`)).toBe(greeting);
		const variant = "你好，Regina。我在，想继续打磨第001章的画面，还是先聊聊新的创作想法？";
		expect(dedupeDuplicateAssistantReply(`${variant}\n\n${greeting}`)).toBe(variant);
		expect(isNearDuplicateParagraph(greeting, variant)).toBe(true);
	});

	it("keeps legitimate multi-paragraph answers intact", () => {
		const reply = "第一步是准备素材。\n\n第二步是生成分镜图。\n\n第三步是合成视频。";
		expect(dedupeDuplicateAssistantReply(reply)).toBe(reply);
		expect(dedupeDuplicateAssistantReply("   ")).toBe("   ");
		expect(dedupeDuplicateAssistantReply("单段回答")).toBe("单段回答");
	});
});
