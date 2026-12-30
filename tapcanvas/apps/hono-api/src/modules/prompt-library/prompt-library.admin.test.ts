import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	PromptLibraryEntryInputSchema,
	PromptLibraryImportSchema,
	computePromptCanonicalHash,
	normalizePromptLibraryEntryInput,
} from "./prompt-library.admin.schemas";
import { PROMPT_LIBRARY_SEEDS } from "./prompt-library.seeds";

describe("提示词库运营种子与参数规范化", () => {
	it("内置种子包含 25–30 条、key 唯一且封面全部来自用户端本地素材", () => {
		expect(PROMPT_LIBRARY_SEEDS.length).toBeGreaterThanOrEqual(25);
		expect(PROMPT_LIBRARY_SEEDS.length).toBeLessThanOrEqual(30);
		const keys = new Set(PROMPT_LIBRARY_SEEDS.map((seed) => seed.key));
		expect(keys.size).toBe(PROMPT_LIBRARY_SEEDS.length);
		const covers = new Set<string>();
		const publicRoot = path.resolve(process.cwd(), "../web/public");
		for (const seed of PROMPT_LIBRARY_SEEDS) {
			expect(seed.mediaType === "image" || seed.mediaType === "video").toBe(true);
			expect(seed.categories?.length ?? 0).toBeGreaterThan(0);
			expect(seed.models?.length ?? 0).toBeGreaterThan(0);
			expect(seed.media?.length ?? 0).toBeGreaterThan(0);
			for (const media of seed.media ?? []) {
				expect(media.url.startsWith("/")).toBe(true);
				covers.add(media.url);
				expect(fs.existsSync(path.join(publicRoot, media.url))).toBe(true);
			}
			expect(seed.promptText.length).toBeGreaterThan(60);
		}
		expect(covers.size).toBeGreaterThanOrEqual(15);
	});

	it("规范化补齐默认模型、作者与指标，并按 key 生成稳定 canonical hash", () => {
		const input = PromptLibraryEntryInputSchema.parse({
			key: "demo-entry",
			title: "  演示条目  ",
			promptText: "  一条用于验证规范化的中文提示词  ",
			mediaType: "image",
			categories: ["国风漫剧", "国风漫剧", " 角色定妆 "],
		});
		const normalized = normalizePromptLibraryEntryInput(input);
		expect(normalized.title).toBe("演示条目");
		expect(normalized.description).toBeNull();
		expect(normalized.authorLabel).toBe("Somnia Studio");
		expect(normalized.models).toEqual([{ slug: "muse-image-2.0", name: "Muse Image 2.0" }]);
		expect(normalized.categories).toEqual(["国风漫剧", "角色定妆"]);
		expect(normalized.metrics).toEqual({ likes: 0, views: 0, shares: 0, comments: 0, bookmarks: 0, quotes: 0 });
		expect(computePromptCanonicalHash({ key: "demo-entry", mediaType: "image", promptText: "a" }))
			.toBe(computePromptCanonicalHash({ key: "demo-entry", mediaType: "video", promptText: "b" }));
		expect(computePromptCanonicalHash({ mediaType: "image", promptText: " 同一 提示词 " }))
			.toBe(computePromptCanonicalHash({ mediaType: "image", promptText: "同一 提示词" }));
	});

	it("拒绝空标题、外链外的非法媒体地址与空批量导入", () => {
		expect(PromptLibraryEntryInputSchema.safeParse({
			title: "",
			promptText: "x",
			mediaType: "image",
		}).success).toBe(false);
		expect(PromptLibraryEntryInputSchema.safeParse({
			title: "测试",
			promptText: "x",
			mediaType: "image",
			media: [{ kind: "image", url: "javascript:alert(1)" }],
		}).success).toBe(false);
		expect(PromptLibraryImportSchema.safeParse({ items: [] }).success).toBe(false);
	});
});
