import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../types";
import { authMiddleware } from "../../middleware/auth";
import { isAdminRequest } from "../team/team.service";
import {
	getMusePoolReadiness,
	isNonSelectableCatalogModel,
	isSelectableMuseModel,
	listMuseModels,
	updateMuseModelStatus,
	type MuseModelKind,
} from "./muse-models.service";

export const museModelsRouter = new Hono<AppEnv>();

const UpdateMuseModelStatusSchema = z.object({
	modelKey: z.string().trim().min(1),
	enabled: z.boolean(),
});

museModelsRouter.use("*", authMiddleware);

// 号池就绪状态：未配置、不可达、无可用账号、无可执行模型都会以 reasons 说明，不抛错。
museModelsRouter.get("/readiness", async (c) => {
	return c.json(await getMusePoolReadiness(c.env));
});

museModelsRouter.get("/", async (c) => {
	const enabledRaw = c.req.query("enabled");
	const kindRaw = String(c.req.query("kind") || "").trim();
	const refreshRaw = String(c.req.query("refresh") || "").trim().toLowerCase();
	const selectableRaw = String(c.req.query("selectable") || "").trim().toLowerCase();
	const includeActionModelsRaw = String(c.req.query("include_action_models") || "").trim().toLowerCase();
	const cacheControl = String(c.req.header("Cache-Control") || "").trim().toLowerCase();
	const enabled =
		enabledRaw === "true"
			? true
			: enabledRaw === "false"
				? false
				: undefined;
	const kind: MuseModelKind | undefined =
		kindRaw === "text" || kindRaw === "image" || kindRaw === "video" || kindRaw === "audio"
			? kindRaw
			: undefined;
	const items = await listMuseModels(c.env, {
		enabled,
		kind,
		fresh: refreshRaw === "true" || cacheControl.includes("no-cache"),
	});
	// 动作型模型默认不出现在生成选择器里；视频工具选择器显式传 include_action_models=true。
	const visible = items.filter(
		(item) =>
			(includeActionModelsRaw === "true" || !isNonSelectableCatalogModel(item.modelName)) &&
			(selectableRaw !== "true" || isSelectableMuseModel(item)),
	);
	return c.json(visible);
});

// 模型开关写入 hono 自有的定价行，与 /billing/model-costs 同为管理员操作。
museModelsRouter.put("/status", async (c) => {
	if (!isAdminRequest(c)) {
		return c.json({ error: "Forbidden", code: "forbidden" }, 403);
	}
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = UpdateMuseModelStatusSchema.safeParse(body);
	if (!parsed.success) {
		return c.json(
			{
				error: "Invalid request body",
				issues: parsed.error.issues,
			},
			400,
		);
	}
	return c.json(await updateMuseModelStatus(c.env, parsed.data));
});
