import { Hono } from "hono";
import type { AppEnv } from "../../types";
import type { AppContext } from "../../types";
import { authMiddleware } from "../../middleware/auth";
import {
	ACCOUNT_SETTINGS_DICT_TYPE,
	resolveConfiguredPlatformOwnerId,
} from "../account/account.settings";
import {
	ConsumeSubscriptionQuotaRequestSchema,
	DictionaryItemSchema,
	ProductEntitlementSchema,
	SubscriptionDailyQuotaSchema,
	SubscriptionSchema,
	UpsertDictionaryItemRequestSchema,
	UpsertProductEntitlementRequestSchema,
} from "./commerce.schemas";
import {
	consumeSubscriptionQuotaForOwner,
	deleteCommerceDictionaryItem,
	listActiveSubscriptionsForOwner,
	listCommerceDictionaryItems,
	listSubscriptionDailyQuotasForOwner,
	upsertCommerceDictionaryItem,
	upsertProductEntitlementForCatalog,
} from "./commerce.service";

export const commerceRouter = new Hono<AppEnv>();
commerceRouter.use("*", authMiddleware);

function isAdmin(c: AppContext): boolean {
	const auth = c.get("auth") as { role?: string } | undefined;
	return auth?.role === "admin";
}

function resolveReadOwnerScope(c: AppContext, userId: string): string | undefined {
	return isAdmin(c) ? undefined : userId;
}

commerceRouter.get("/dictionaries", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const dictType = c.req.query("dictType") || undefined;
	const admin = isAdmin(c);
	if (dictType === ACCOUNT_SETTINGS_DICT_TYPE && !admin) {
		return c.json({ error: "Forbidden", code: "platform_account_admin_required" }, 403);
	}
	const ownerScope = dictType === ACCOUNT_SETTINGS_DICT_TYPE
		? resolveConfiguredPlatformOwnerId(c)
		: resolveReadOwnerScope(c, userId);
	const items = await listCommerceDictionaryItems(c, ownerScope, dictType);
	const visibleItems = admin ? items : items.filter((item) => item.dictType !== ACCOUNT_SETTINGS_DICT_TYPE);
	return c.json(visibleItems.map((item) => DictionaryItemSchema.parse(item)));
});

commerceRouter.post("/dictionaries", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = UpsertDictionaryItemRequestSchema.safeParse(body);
	if (!parsed.success) return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	const platformSettings = parsed.data.dictType === ACCOUNT_SETTINGS_DICT_TYPE;
	if (platformSettings && !isAdmin(c)) {
		return c.json({ error: "Forbidden", code: "platform_account_admin_required" }, 403);
	}
	const ownerId = platformSettings ? resolveConfiguredPlatformOwnerId(c) : userId;
	const item = await upsertCommerceDictionaryItem(c, ownerId, parsed.data);
	return c.json(DictionaryItemSchema.parse(item));
});

commerceRouter.delete("/dictionaries/:id", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	await deleteCommerceDictionaryItem(c, userId, c.req.param("id"));
	return c.body(null, 204);
});

commerceRouter.post("/products/:productId/entitlement", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	if (!isAdmin(c)) return c.json({ error: "Forbidden" }, 403);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = UpsertProductEntitlementRequestSchema.safeParse(body);
	if (!parsed.success) return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	const dto = await upsertProductEntitlementForCatalog(c, c.req.param("productId"), {
		entitlementType: parsed.data.entitlementType,
		config: parsed.data.config,
	});
	return c.json(ProductEntitlementSchema.parse(dto));
});

commerceRouter.get("/subscriptions/active", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const rows = await listActiveSubscriptionsForOwner(c, userId);
	return c.json(rows.map((row) => SubscriptionSchema.parse(row)));
});

commerceRouter.get("/subscriptions/:id/quotas", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const rows = await listSubscriptionDailyQuotasForOwner(c, userId, c.req.param("id"));
	return c.json(rows.map((row) => SubscriptionDailyQuotaSchema.parse(row)));
});

commerceRouter.post("/subscriptions/:id/consume", async (c) => {
	const userId = c.get("userId");
	if (!userId) return c.json({ error: "Unauthorized" }, 401);
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = ConsumeSubscriptionQuotaRequestSchema.safeParse(body);
	if (!parsed.success) return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	const quota = await consumeSubscriptionQuotaForOwner(c, userId, {
		subscriptionId: c.req.param("id"),
		amount: parsed.data.amount,
		idempotencyKey: parsed.data.idempotencyKey,
		reason: parsed.data.reason,
	});
	return c.json(SubscriptionDailyQuotaSchema.parse(quota));
});
