// 世界书（角色与世界）工作台接口：项目级条目读/写 + 真实注入预览。
// 条目本体复用 material_assets / material_asset_versions（data.imageUrl + data.wi），
// 与 world-info.loader 的加载口径保持一致，确保预览与实际生图/生视频注入同源。
import { Hono } from "hono";
import { z } from "zod";
import { authMiddleware } from "../../middleware/auth";
import { AppError } from "../../middleware/error";
import type { AppContext, AppEnv } from "../../types";
import { getProjectForUserAccess } from "../project/project.repo";
import {
	MaterialAssetSchema,
	type MaterialAssetDto,
} from "../material/material.schemas";
import {
	createMaterialAssetForOwner,
	deleteMaterialAssetForOwner,
	getActiveProjectLookBibleForUser,
	getMaterialAssetForOwnerAccess,
	getProjectStyleImagesForOwner,
	getProjectStyleLockForOwner,
	listMaterialAssetsForOwner,
	listMaterialVersionsForOwner,
	updateMaterialAssetForOwner,
} from "../material/material.service";
import { createProjectWorldInfoLoader } from "./world-info.loader";
import { isWorldInfoInjectEnabled, resolveWorldInfo } from "./world-info.service";

export const worldInfoRouter = new Hono<AppEnv>();

worldInfoRouter.use("*", authMiddleware);

const WorldInfoEntryKindSchema = z.enum(["character", "scene", "prop", "style", "text"]);

const WorldInfoPromptSchema = z
	.object({
		triggerKeys: z.array(z.string().trim().max(80)).max(32).optional(),
		lockText: z.string().max(4000).optional(),
		negativeText: z.string().max(2000).optional(),
		constant: z.boolean().optional(),
		tailReinforce: z.boolean().optional(),
		priority: z.number().int().min(0).max(1000).optional(),
	})
	.strict();

type WorldInfoPromptInput = z.infer<typeof WorldInfoPromptSchema>;

const CreateWorldInfoEntrySchema = z
	.object({
		projectId: z.string().min(1).max(200),
		kind: WorldInfoEntryKindSchema,
		name: z.string().trim().min(1).max(200),
		imageUrl: z.string().trim().max(2000).optional(),
		wi: WorldInfoPromptSchema.optional(),
	})
	.strict();

const SaveWorldInfoEntrySchema = z
	.object({
		name: z.string().trim().min(1).max(200).optional(),
		imageUrl: z.string().trim().max(2000).nullable().optional(),
		wi: WorldInfoPromptSchema.nullable().optional(),
	})
	.strict();

const PreviewWorldInfoSchema = z
	.object({
		projectId: z.string().min(1).max(200),
		shotText: z.string().max(20000),
	})
	.strict();

function normalizeWi(input: WorldInfoPromptInput | null | undefined): Record<string, unknown> | null {
	if (!input) return null;
	const triggerKeys = Array.from(
		new Set((input.triggerKeys ?? []).map((key) => key.trim()).filter(Boolean)),
	);
	const lockText = (input.lockText ?? "").trim();
	const negativeText = (input.negativeText ?? "").trim();
	const wi: Record<string, unknown> = {};
	if (triggerKeys.length) wi.triggerKeys = triggerKeys;
	if (lockText) wi.lockText = lockText;
	if (negativeText) wi.negativeText = negativeText;
	if (typeof input.constant === "boolean") wi.constant = input.constant;
	if (typeof input.tailReinforce === "boolean") wi.tailReinforce = input.tailReinforce;
	if (typeof input.priority === "number") wi.priority = input.priority;
	return Object.keys(wi).length ? wi : null;
}

async function assertProjectAccess(c: AppContext, userId: string, projectId: string): Promise<void> {
	const project = await getProjectForUserAccess(c.env.DB, projectId, userId);
	if (!project) {
		throw new AppError("Project not found", {
			status: 404,
			code: "project_not_found",
		});
	}
}

function readJsonObject(value: unknown): Record<string, unknown> {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

worldInfoRouter.get("/workspace", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const projectId = String(c.req.query("projectId") || "").trim();
	if (!projectId) return c.json({ error: "projectId is required" }, 400);
	await assertProjectAccess(c, userId, projectId);
	const [entries, styleImages, styleLock, activeLookBible] = await Promise.all([
		listMaterialAssetsForOwner(c, userId, { projectId }),
		getProjectStyleImagesForOwner(c, userId, projectId),
		getProjectStyleLockForOwner(c, userId, projectId),
		getActiveProjectLookBibleForUser(c, userId, projectId),
	]);
	return c.json({
		projectId,
		entries: entries.map((entry) => MaterialAssetSchema.parse(entry)),
		injectionEnabled: isWorldInfoInjectEnabled(c.env as Record<string, unknown>),
		style: { styleImages, styleLock },
		lookBible: activeLookBible
			? {
					assetId: activeLookBible.assetId,
					assetName: activeLookBible.assetName,
					revision: activeLookBible.revision,
					name: activeLookBible.lookBible.name,
					summary: activeLookBible.lookBible.summary,
					sectionCount: activeLookBible.lookBible.sections.length,
					activatedAt: activeLookBible.activatedAt,
				}
			: null,
	});
});

worldInfoRouter.post("/entries", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = CreateWorldInfoEntrySchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	await assertProjectAccess(c, userId, parsed.data.projectId);
	const initialData: Record<string, unknown> = {};
	const imageUrl = (parsed.data.imageUrl ?? "").trim();
	if (imageUrl) initialData.imageUrl = imageUrl;
	const wi = normalizeWi(parsed.data.wi);
	if (wi) initialData.wi = wi;
	const result = await createMaterialAssetForOwner(c, userId, {
		projectId: parsed.data.projectId,
		kind: parsed.data.kind,
		name: parsed.data.name,
		initialData,
	});
	return c.json(
		{
			asset: { ...result.asset, latestVersion: result.version },
			version: result.version,
		},
		201,
	);
});

worldInfoRouter.put("/entries/:assetId", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const assetId = c.req.param("assetId");
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = SaveWorldInfoEntrySchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const { asset } = await getMaterialAssetForOwnerAccess(c, userId, assetId);
	const versions = await listMaterialVersionsForOwner(c, userId, { assetId, limit: 1 });
	const baseData = readJsonObject(versions[0]?.data ?? asset.latestVersion?.data);
	const nextData: Record<string, unknown> = { ...baseData };
	if (parsed.data.imageUrl !== undefined) {
		const imageUrl = String(parsed.data.imageUrl ?? "").trim();
		if (imageUrl) nextData.imageUrl = imageUrl;
		else delete nextData.imageUrl;
	}
	if (parsed.data.wi !== undefined) {
		const wi = normalizeWi(parsed.data.wi);
		if (wi) nextData.wi = wi;
		else delete nextData.wi;
	}
	const dataChanged = JSON.stringify(nextData) !== JSON.stringify(baseData);
	const updated = await updateMaterialAssetForOwner(c, userId, assetId, {
		...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
		...(dataChanged ? { data: nextData } : {}),
	});
	const latestVersion = dataChanged
		? {
				...(versions[0] ?? {}),
				id: versions[0]?.id ?? crypto.randomUUID(),
				assetId,
				projectId: updated.projectId,
				version: updated.currentVersion,
				data: nextData,
				note: null,
				createdAt: updated.updatedAt,
			}
		: (versions[0] ?? null);
	return c.json({
		asset: { ...updated, latestVersion } satisfies MaterialAssetDto,
	});
});

worldInfoRouter.delete("/entries/:assetId", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const assetId = c.req.param("assetId");
	await deleteMaterialAssetForOwner(c, userId, assetId);
	return c.json({ ok: true });
});

worldInfoRouter.post("/preview", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = PreviewWorldInfoSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	await assertProjectAccess(c, userId, parsed.data.projectId);
	const resolved = await resolveWorldInfo({
		shotText: parsed.data.shotText,
		loader: createProjectWorldInfoLoader(c.env.DB, {
			ownerId: userId,
			projectId: parsed.data.projectId,
		}),
	});
	return c.json({
		...resolved,
		injectionEnabled: isWorldInfoInjectEnabled(c.env as Record<string, unknown>),
	});
});
