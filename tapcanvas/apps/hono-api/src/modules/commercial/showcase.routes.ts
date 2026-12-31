import { Hono } from "hono";
import type { AppContext, AppEnv } from "../../types";
import { assertWrite, fail } from "./security";
import {
	availableModerationActions, createModerationAppeal, createShowcaseVersion, decideAppeal, decideModerationCase,
	getAdminHomepageDecoration, HomepageDecorationInputSchema, listModerationAppeals, listModerationCases,
	listShowcaseVersions, publishShowcaseVersion, rollbackShowcaseVersion, saveHomepageDecoration,
} from "./showcase.service";
import { queryOne } from "../../db/db";

export const showcaseAdminRouter = new Hono<AppEnv>();
showcaseAdminRouter.get("/versions", async c => c.json({ items: await listShowcaseVersions(c, c.req.query("slot") || undefined), nextCursor: null }));
showcaseAdminRouter.post("/versions", async c => {
	assertWrite(c);
	return c.json(await createShowcaseVersion(c, await c.req.json().catch(() => ({}))), 201);
});
showcaseAdminRouter.get("/homepage-decoration", async c => c.json(await getAdminHomepageDecoration(c as AppContext)));
showcaseAdminRouter.put("/homepage-decoration", async c => {
	const parsed = HomepageDecorationInputSchema.safeParse(await c.req.json().catch(() => ({})));
	if (!parsed.success) return c.json({ error: "首页装修参数不合法", issues: parsed.error.issues }, 400);
	return c.json(await saveHomepageDecoration(c as AppContext, parsed.data));
});
showcaseAdminRouter.post("/:id/publish", async c => {
	const input = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
	return c.json(await publishShowcaseVersion(c, c.req.param("id"), input, input as never), 202);
});
showcaseAdminRouter.post("/:id/rollback", async c => {
	const input = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
	assertWrite(c);
	return c.json(await rollbackShowcaseVersion(c, c.req.param("id"), input), 201);
});

export const moderationAdminRouter = new Hono<AppEnv>();
moderationAdminRouter.get("/cases", async c => c.json({ items: await listModerationCases(c, { objectType: c.req.query("objectType") || undefined, state: c.req.query("state") || undefined }), nextCursor: null }));
moderationAdminRouter.post("/cases", async c => {
	assertWrite(c);
	const raw = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
	const objectType = String(raw.objectType || "project");
	if (!["project", "asset"].includes(objectType)) fail("OBJECT_TYPE_UNSUPPORTED", "仅支持项目或素材", 422);
	const objectId = String(raw.objectId || "").trim();
	const table = objectType === "project" ? "projects" : "assets";
	const row = await queryOne<{ id: string; updated_at?: string; created_at?: string }>(c.env.DB, `SELECT id,${objectType === "project" ? "updated_at" : "updated_at"} FROM ${table} WHERE id=?`, [objectId]);
	if (!row) fail("OBJECT_NOT_FOUND", "对象不存在", 404);
	const objectVersion = String(raw.objectVersion || row.updated_at || "v1");
	const id = crypto.randomUUID();
	await c.env.DB.$transaction(async tx => {
		await tx.$executeRawUnsafe(`INSERT INTO moderation_cases(id,object_type,object_id,object_version,state,public_reason,evidence_ref,revision,updated_at) VALUES($1,$2,$3,$4,'PENDING_REVIEW',$5,$6,1,now()) ON CONFLICT(object_type,object_id,object_version) DO UPDATE SET state='PENDING_REVIEW',public_reason=EXCLUDED.public_reason,revision=moderation_cases.revision+1,updated_at=now()`, id, objectType, objectId, objectVersion, raw.reason ? String(raw.reason).slice(0, 500) : null, raw.evidenceRef ? String(raw.evidenceRef).slice(0, 500) : null);
	});
	const created = await queryOne<{ id: string; state: string; revision: number }>(c.env.DB, `SELECT id,state,revision FROM moderation_cases WHERE object_type=? AND object_id=? AND object_version=?`, [objectType, objectId, objectVersion]);
	return c.json({ id: created?.id || id, state: created?.state || "PENDING_REVIEW", revision: created?.revision || 1, availableActions: availableModerationActions(created?.state || "PENDING_REVIEW") }, 201);
});
moderationAdminRouter.post("/cases/:id/decisions", async c => {
	const input = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
	return c.json(await decideModerationCase(c, c.req.param("id"), input, input as never), 202);
});
moderationAdminRouter.get("/appeals", async c => c.json({ items: await listModerationAppeals(c), nextCursor: null }));
moderationAdminRouter.post("/appeals/:id/decisions", async c => c.json(await decideAppeal(c, c.req.param("id"), await c.req.json().catch(() => ({}))), 202));

export const accountWorksRouter = new Hono<AppEnv>();
accountWorksRouter.post("/:id/appeals", async c => {
	const raw = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
	return c.json(await createModerationAppeal(c, c.get("userId")!, c.req.param("id"), raw), 201);
});
export { createModerationAppeal };
