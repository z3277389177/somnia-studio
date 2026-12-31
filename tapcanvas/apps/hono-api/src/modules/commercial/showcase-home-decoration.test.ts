import { describe, expect, it } from "vitest";
import {
	HomepageDecorationInputSchema,
	SHOWCASE_SLOTS,
	normalizeHomepageDecorationInput,
} from "./showcase.service";

describe("门面展示位与首页装修", () => {
	it("在兼容既有 4 个展示位的前提下新增 home-showcase", () => {
		expect(SHOWCASE_SLOTS).toEqual(["login-video", "home-ambient", "hub-carousel", "public-templates", "home-showcase"]);
	});

	it("首页装修输入会裁剪空白、空串转 null 并保留卡片顺序", () => {
		const parsed = HomepageDecorationInputSchema.parse({
			greetingSubtitle: "  说说你的创意  ",
			heroPlaceholder: "",
			skillCards: [
				{ title: " 电影感分镜 ", subtitle: "  ", imageUrl: "/theme-assets/skill-storyboard.webp", link: "/skills" },
				{ title: "角色定妆", subtitle: null, imageUrl: null, link: null },
			],
		});
		expect(normalizeHomepageDecorationInput(parsed)).toEqual({
			greetingSubtitle: "说说你的创意",
			heroPlaceholder: null,
			skillCards: [
				{ title: "电影感分镜", subtitle: null, imageUrl: "/theme-assets/skill-storyboard.webp", link: "/skills" },
				{ title: "角色定妆", subtitle: null, imageUrl: null, link: null },
			],
		});
	});

	it("拒绝空卡片标题与未登记字段", () => {
		expect(HomepageDecorationInputSchema.safeParse({ skillCards: [{ title: "   " }] }).success).toBe(false);
		expect(HomepageDecorationInputSchema.safeParse({ greetingSubtitle: "ok", extra: true }).success).toBe(false);
	});
});
