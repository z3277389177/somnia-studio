import { Hono } from "hono";
import { z } from "zod";
import { authMiddleware } from "../../middleware/auth";
import type { AppContext, AppEnv } from "../../types";
import { assertAdmin } from "../commercial/security";
import {
	createAdminPromptEntry,
	deleteAdminPromptEntry,
	importPromptLibraryEntries,
	listAdminPromptEntries,
	setAdminPromptEntryVisibility,
	updateAdminPromptEntry,
} from "./prompt-library.admin.repo";
import {
	PromptLibraryEntryInputSchema,
	PromptLibraryImportSchema,
} from "./prompt-library.admin.schemas";
import { PROMPT_LIBRARY_SEEDS } from "./prompt-library.seeds";

const ListQuerySchema = z.object({
	query: z.string().trim().max(200).optional(),
	mediaType: z.enum(["image", "video"]).optional(),
	page: z.coerce.number().int().min(1).default(1),
	pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const promptLibraryAdminRouter = new Hono<AppEnv>();

promptLibraryAdminRouter.use("*", authMiddleware);
promptLibraryAdminRouter.use("*", async (c, next) => {
	assertAdmin(c as AppContext);
	return next();
});

promptLibraryAdminRouter.get("/entries", async (c) => {
	const parsed = ListQuerySchema.safeParse(c.req.query());
	if (!parsed.success) return c.json({ error: "提示词查询参数不合法", issues: parsed.error.issues }, 400);
	return c.json(await listAdminPromptEntries(c.env.DB, parsed.data));
});

promptLibraryAdminRouter.post("/entries/import", async (c) => {
	const body: unknown = await c.req.json().catch(() => null);
	const parsed = PromptLibraryImportSchema.safeParse(body);
	if (!parsed.success) return c.json({ error: "批量导入参数不合法", issues: parsed.error.issues }, 400);
	return c.json(await importPromptLibraryEntries(c as AppContext, parsed.data.items));
});

promptLibraryAdminRouter.post("/entries/import-seeds", async (c) => {
	const body: unknown = await c.req.json().catch(() => ({}));
	const parsed = PromptLibraryImportSchema.safeParse({ items: PROMPT_LIBRARY_SEEDS });
	if (!parsed.success) return c.json({ error: "内置提示词种子不合法", issues: parsed.error.issues }, 500);
	return c.json(await importPromptLibraryEntries(c as AppContext, parsed.data.items));
});

promptLibraryAdminRouter.post("/entries", async (c) => {
	const body: unknown = await c.req.json().catch(() => null);
	const parsed = PromptLibraryEntryInputSchema.safeParse(body);
	if (!parsed.success) return c.json({ error: "提示词参数不合法", issues: parsed.error.issues }, 400);
	return c.json(await createAdminPromptEntry(c as AppContext, parsed.data), 201);
});

promptLibraryAdminRouter.put("/entries/:id", async (c) => {
	const body: unknown = await c.req.json().catch(() => null);
	const parsed = PromptLibraryEntryInputSchema.safeParse(body);
	if (!parsed.success) return c.json({ error: "提示词参数不合法", issues: parsed.error.issues }, 400);
	return c.json(await updateAdminPromptEntry(c as AppContext, c.req.param("id"), parsed.data));
});

promptLibraryAdminRouter.patch("/entries/:id/visibility", async (c) => {
	const body: unknown = await c.req.json().catch(() => null);
	const parsed = z.object({ enabled: z.boolean() }).strict().safeParse(body);
	if (!parsed.success) return c.json({ error: "上下架参数不合法", issues: parsed.error.issues }, 400);
	return c.json(await setAdminPromptEntryVisibility(c as AppContext, c.req.param("id"), parsed.data.enabled));
});

promptLibraryAdminRouter.delete("/entries/:id", async (c) => {
	await deleteAdminPromptEntry(c as AppContext, c.req.param("id"));
	return c.body(null, 204);
});
