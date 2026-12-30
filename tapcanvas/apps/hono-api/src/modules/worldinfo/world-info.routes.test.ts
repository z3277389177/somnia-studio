import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext, AppEnv, PrismaClient } from "../../types";

const {
	projectAccess,
	listMaterialAssetsForOwner,
	createMaterialAssetForOwner,
	updateMaterialAssetForOwner,
	deleteMaterialAssetForOwner,
	getMaterialAssetForOwnerAccess,
	listMaterialVersionsForOwner,
	getProjectStyleImagesForOwner,
	getProjectStyleLockForOwner,
	getActiveProjectLookBibleForUser,
	createProjectWorldInfoLoader,
	loaderMaterials,
} = vi.hoisted(() => ({
	projectAccess: vi.fn(),
	listMaterialAssetsForOwner: vi.fn(),
	createMaterialAssetForOwner: vi.fn(),
	updateMaterialAssetForOwner: vi.fn(),
	deleteMaterialAssetForOwner: vi.fn(),
	getMaterialAssetForOwnerAccess: vi.fn(),
	listMaterialVersionsForOwner: vi.fn(),
	getProjectStyleImagesForOwner: vi.fn(),
	getProjectStyleLockForOwner: vi.fn(),
	getActiveProjectLookBibleForUser: vi.fn(),
	createProjectWorldInfoLoader: vi.fn(),
	loaderMaterials: [] as unknown[],
}));

vi.mock("../../middleware/auth", () => ({
	authMiddleware: async (c: AppContext, next: () => Promise<void>) => {
		const userId = c.req.header("x-test-user");
		if (userId) c.set("userId", userId);
		await next();
	},
}));

vi.mock("../project/project.repo", () => ({
	getProjectForUserAccess: projectAccess,
}));

vi.mock("../material/material.service", () => ({
	listMaterialAssetsForOwner,
	createMaterialAssetForOwner,
	updateMaterialAssetForOwner,
	deleteMaterialAssetForOwner,
	getMaterialAssetForOwnerAccess,
	listMaterialVersionsForOwner,
	getProjectStyleImagesForOwner,
	getProjectStyleLockForOwner,
	getActiveProjectLookBibleForUser,
}));

vi.mock("./world-info.loader", () => ({
	createProjectWorldInfoLoader,
}));

import { worldInfoRouter } from "./world-info.routes";

const baseAsset = {
	id: "asset-1",
	projectId: "project-1",
	teamId: null,
	folderId: null,
	scope: "personal" as const,
	kind: "character" as const,
	name: "李医生",
	favorite: false,
	currentVersion: 2,
	latestVersion: {
		id: "version-2",
		assetId: "asset-1",
		projectId: "project-1",
		version: 2,
		data: { imageUrl: "https://cdn.example.com/li.png", wi: { triggerKeys: ["老李"], lockText: "白大褂" } },
		note: null,
		createdAt: "2026-12-30T00:00:00.000Z",
	},
	createdAt: "2026-12-29T00:00:00.000Z",
	updatedAt: "2026-12-30T00:00:00.000Z",
};

function createApp(env: Record<string, unknown> = { WORLD_INFO_INJECT: "on" }): Hono<AppEnv> {
	const app = new Hono<AppEnv>();
	app.onError((error, c) => {
		const status = typeof (error as unknown as { status?: unknown }).status === "number"
			? (error as unknown as { status: number }).status
			: 500;
		return c.json({ error: error.message }, status as 400);
	});
	app.route("/world-info", worldInfoRouter);
	return app;
}

function request(
	app: Hono<AppEnv>,
	path: string,
	init: RequestInit = {},
	env: Record<string, unknown> = { WORLD_INFO_INJECT: "on" },
) {
	const headers = new Headers(init.headers);
	headers.set("x-test-user", "user-1");
	const url = `http://world.local${path}`;
	return app.request(
		url,
		{ ...init, headers },
		{ DB: {} as PrismaClient, ...env } as never,
	);
}

describe("世界书工作台路由", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		loaderMaterials.splice(0, loaderMaterials.length);
		projectAccess.mockResolvedValue({ id: "project-1" });
		listMaterialAssetsForOwner.mockResolvedValue([baseAsset]);
		getProjectStyleImagesForOwner.mockResolvedValue(["https://cdn.example.com/style.png"]);
		getProjectStyleLockForOwner.mockResolvedValue({
			styleId: "style-1",
			styleName: "胶片暖调",
			stylePrompt: "柔和暖光",
		});
		getActiveProjectLookBibleForUser.mockResolvedValue({
			assetId: "look-1",
			assetName: "视觉圣经",
			revision: 3,
			lookBible: { name: "民国影调", summary: "低饱和暖调", sections: [{}, {}] },
			activatedAt: "2026-12-30T00:00:00.000Z",
		});
		createProjectWorldInfoLoader.mockImplementation(() => ({
			loadMaterials: async () => loaderMaterials,
		}));
	});

	it("未登录一律 401", async () => {
		const app = createApp();
		const responses = await Promise.all([
			app.request("http://world.local/world-info/workspace?projectId=project-1", {}, { DB: {} } as never),
			app.request("http://world.local/world-info/preview", { method: "POST", body: "{}" }, { DB: {} } as never),
			app.request("http://world.local/world-info/entries", { method: "POST", body: "{}" }, { DB: {} } as never),
		]);
		expect(responses.map((response) => response.status)).toEqual([401, 401, 401]);
	});

	it("workspace 返回条目、风格库上下文、Look Bible 与开关状态", async () => {
		const response = await request(createApp(), "/world-info/workspace?projectId=project-1");
		expect(response.status).toBe(200);
		const data = await response.json();
		expect(data.projectId).toBe("project-1");
		expect(data.entries).toHaveLength(1);
		expect(data.entries[0].latestVersion.data.wi.lockText).toBe("白大褂");
		expect(data.injectionEnabled).toBe(true);
		expect(data.style).toEqual({
			styleImages: ["https://cdn.example.com/style.png"],
			styleLock: { styleId: "style-1", styleName: "胶片暖调", stylePrompt: "柔和暖光" },
		});
		expect(data.lookBible).toMatchObject({ assetId: "look-1", name: "民国影调", revision: 3, sectionCount: 2 });
	});

	it("workspace 缺少 projectId 返回 400，项目不可见返回 404", async () => {
		const app = createApp();
		const missing = await request(app, "/world-info/workspace");
		expect(missing.status).toBe(400);
		projectAccess.mockResolvedValueOnce(null);
		const forbidden = await request(app, "/world-info/workspace?projectId=project-x");
		expect(forbidden.status).toBe(404);
	});

	it("preview 复用真实引擎：命中锁定文、参考图与负向词，并报告命中条目", async () => {
		loaderMaterials.push({
			id: "asset-1",
			kind: "character",
			name: "李医生",
			imageUrl: "https://cdn.example.com/li.png",
			wi: { triggerKeys: ["老李"], lockText: "白大褂", negativeText: "眼镜反光", tailReinforce: true },
		});
		const response = await request(createApp(), "/world-info/preview", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ projectId: "project-1", shotText: "老李推门走进客厅" }),
		});
		expect(response.status).toBe(200);
		const data = await response.json();
		expect(data.prompt).toContain("老李推门走进客厅");
		expect(data.prompt).toContain("白大褂");
		expect(data.negativePrompt).toContain("眼镜反光");
		expect(data.referenceImages).toEqual([
			{ url: "https://cdn.example.com/li.png", role: "character", label: "李医生" },
		]);
		expect(data.hitCount).toBe(1);
		expect(data.hits).toEqual([{ id: "asset-1", name: "李医生", kind: "character", hitKey: "老李", constant: false }]);
		expect(data.injectionEnabled).toBe(true);
		expect(createProjectWorldInfoLoader).toHaveBeenCalledWith({}, { ownerId: "user-1", projectId: "project-1" });
	});

	it("preview 开关关闭时仍返回预览结果并标记 injectionEnabled=false", async () => {
		const response = await request(
			createApp(),
			"/world-info/preview",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ projectId: "project-1", shotText: "空镜" }),
			},
			{},
		);
		const data = await response.json();
		expect(data.injectionEnabled).toBe(false);
		expect(data.prompt).toBe("空镜");
		expect(data.hits).toEqual([]);
	});

	it("新建条目时规范化触发词与空白并写入 imageUrl / wi", async () => {
		createMaterialAssetForOwner.mockResolvedValue({
			asset: { ...baseAsset, id: "asset-2", name: "民国客厅", kind: "scene", latestVersion: null },
			version: { id: "v1", assetId: "asset-2", projectId: "project-1", version: 1, data: {}, note: null, createdAt: "t" },
		});
		const response = await request(createApp(), "/world-info/entries", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				projectId: "project-1",
				kind: "scene",
				name: " 民国客厅 ",
				imageUrl: " https://cdn.example.com/room.png ",
				wi: {
					triggerKeys: [" 客厅 ", "客厅", ""],
					lockText: " 木质楼梯 ",
					negativeText: " 现代家具 ",
					constant: false,
					priority: 120,
				},
			}),
		});
		expect(response.status).toBe(201);
		expect(createMaterialAssetForOwner).toHaveBeenCalledWith(expect.anything(), "user-1", {
			projectId: "project-1",
			kind: "scene",
			name: "民国客厅",
			initialData: {
				imageUrl: "https://cdn.example.com/room.png",
				wi: {
					triggerKeys: ["客厅"],
					lockText: "木质楼梯",
					negativeText: "现代家具",
					constant: false,
					priority: 120,
				},
			},
		});
		const data = await response.json();
		expect(data.asset.latestVersion.id).toBe("v1");
	});

	it("保存条目保留既有 data 字段，支持清空参考图与 wi", async () => {
		getMaterialAssetForOwnerAccess.mockResolvedValue({ asset: baseAsset, ownerId: "user-1" });
		listMaterialVersionsForOwner.mockResolvedValue([baseAsset.latestVersion]);
		updateMaterialAssetForOwner.mockResolvedValue({
			...baseAsset,
			name: "李大夫",
			currentVersion: 3,
			latestVersion: null,
			updatedAt: "2026-12-31T00:00:00.000Z",
		});
		const response = await request(createApp(), "/world-info/entries/asset-1", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				name: "李大夫",
				imageUrl: null,
				wi: { triggerKeys: ["李大夫"], lockText: "灰色长衫", constant: true },
			}),
		});
		expect(response.status).toBe(200);
		expect(updateMaterialAssetForOwner).toHaveBeenCalledWith(expect.anything(), "user-1", "asset-1", {
			name: "李大夫",
			data: { wi: { triggerKeys: ["李大夫"], lockText: "灰色长衫", constant: true } },
		});
		const data = await response.json();
		expect(data.asset.name).toBe("李大夫");
		expect(data.asset.latestVersion).toMatchObject({
			version: 3,
			data: { wi: { triggerKeys: ["李大夫"], lockText: "灰色长衫", constant: true } },
		});
	});

	it("保存条目无实质变化时不追加版本；wi=null 清除 wi", async () => {
		getMaterialAssetForOwnerAccess.mockResolvedValue({ asset: baseAsset, ownerId: "user-1" });
		listMaterialVersionsForOwner.mockResolvedValue([baseAsset.latestVersion]);
		updateMaterialAssetForOwner.mockResolvedValue({ ...baseAsset, currentVersion: 3, latestVersion: null });
		const response = await request(createApp(), "/world-info/entries/asset-1", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ name: "李医生", wi: null }),
		});
		expect(response.status).toBe(200);
		expect(updateMaterialAssetForOwner).toHaveBeenCalledWith(expect.anything(), "user-1", "asset-1", {
			name: "李医生",
			data: { imageUrl: "https://cdn.example.com/li.png" },
		});
	});

	it("删除条目走归属校验服务", async () => {
		deleteMaterialAssetForOwner.mockResolvedValue(undefined);
		const response = await request(createApp(), "/world-info/entries/asset-1", { method: "DELETE" });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(deleteMaterialAssetForOwner).toHaveBeenCalledWith(expect.anything(), "user-1", "asset-1");
	});
});
