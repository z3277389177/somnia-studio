import { describe, it, expect } from "vitest";
import { isWorldInfoInjectEnabled, resolveWorldInfo, type WorldInfoLoader } from "./world-info.service";

function loaderOf(parts: { materials?: unknown; bibles?: unknown; style?: unknown }): WorldInfoLoader {
	return {
		loadMaterials: async () => (parts.materials as any) ?? [],
		loadCharacterBibles: async () => (parts.bibles as any) ?? [],
		loadStyleBible: async () => (parts.style as any) ?? null,
	};
}

describe("resolveWorldInfo（编排：加载→命中→拼装）", () => {
	it("无任何条目 → prompt 原样返回（no-op 安全，保障现有项目零影响）", async () => {
		const r = await resolveWorldInfo({ shotText: "李医生进客厅", loader: loaderOf({}) });
		expect(r.prompt).toBe("李医生进客厅");
		expect(r.hitCount).toBe(0);
		expect(r.referenceImages).toEqual([]);
		expect(r.negativePrompt).toBe("");
	});

	it("脚本命中某素材触发词 → 锁定文注入、脚本保留、参考图带出", async () => {
		const r = await resolveWorldInfo({
			shotText: "李医生进客厅",
			loader: loaderOf({
				materials: [
					{
						id: "m1",
						kind: "character",
						name: "李医生",
						imageUrl: "https://x/lyi.png",
						wi: { triggerKeys: ["李医生"], lockText: "白大褂·金丝眼镜", tailReinforce: true },
					},
				],
			}),
		});
		expect(r.hitCount).toBe(1);
		expect(r.prompt).toContain("白大褂"); // 锁定文进了 prompt
		expect(r.prompt).toContain("李医生进客厅"); // 原脚本保留
		expect(r.referenceImages.map((x) => x.url)).toContain("https://x/lyi.png");
	});

	it("命中角色 → 锁定文在 prompt 尾部 recency 重述（最后一次出现晚于脚本）", async () => {
		const r = await resolveWorldInfo({
			shotText: "李医生缓缓坐下",
			loader: loaderOf({
				bibles: [{ characterBibleId: "cb1", name: "李医生", outfit: "白大褂" }],
			}),
		});
		const iScript = r.prompt.indexOf("缓缓坐下");
		const iTail = r.prompt.lastIndexOf("白大褂");
		expect(iTail).toBeGreaterThan(iScript);
	});

	it("loader 未提供 bibles/style（可选）→ 不报错，正常工作", async () => {
		const loader: WorldInfoLoader = { loadMaterials: async () => [] };
		const r = await resolveWorldInfo({ shotText: "空镜", loader });
		expect(r.prompt).toBe("空镜");
	});

	it("命中结果附带 hits（名称/类型/命中词/常驻标记），供工作台实时预览", async () => {
		const r = await resolveWorldInfo({
			shotText: "老李推门走进客厅",
			loader: loaderOf({
				materials: [
					{
						id: "m1",
						kind: "character",
						name: "李医生",
						wi: { triggerKeys: ["老李"], lockText: "白大褂" },
					},
					{
						id: "m2",
						kind: "style",
						name: "胶片暖调",
						wi: { constant: true, lockText: "柔和暖光" },
					},
					{
						id: "m3",
						kind: "scene",
						name: "民国客厅",
						wi: { triggerKeys: ["咖啡馆"], lockText: "木楼梯" },
					},
				],
			}),
		});
		expect(r.hitCount).toBe(2);
		expect(r.hits).toEqual([
			{ id: "m1", name: "李医生", kind: "character", hitKey: "老李", constant: false },
			{ id: "m2", name: "胶片暖调", kind: "style", constant: true },
		]);
	});
});

describe("isWorldInfoInjectEnabled", () => {
	it.each([
		[{ WORLD_INFO_INJECT: "1" }, true],
		[{ WORLD_INFO_INJECT: "TRUE" }, true],
		[{ WORLD_INFO_INJECT: "on" }, true],
		[{ WORLD_INFO_INJECT: "off" }, false],
		[{}, false],
		[null, false],
	])("env=%j → %s", (env, expected) => {
		expect(isWorldInfoInjectEnabled(env as Record<string, unknown> | null)).toBe(expected);
	});
});
