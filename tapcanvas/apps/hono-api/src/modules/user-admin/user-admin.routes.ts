import { Hono } from "hono";
import type { AppEnv, AppContext } from "../../types";
import { authMiddleware } from "../../middleware/auth";
import {
	AdminAdjustUserCreditsRequestSchema,
	AdminCreditGrantListResponseSchema,
	AdminCreditGrantQuerySchema,
	AdminSetUserMembershipRequestSchema,
	AdminUserListResponseSchema,
	AdminUpdateUserRequestSchema,
	AdminUserSchema,
	LedgerListQuerySchema,
	LedgerListResponseSchema,
	ListAdminUsersQuerySchema,
	TaskLogBundleSchema,
	UserCreditsOverviewSchema,
} from "./user-admin.schemas";
import {
	adjustAdminUserCredits,
	deleteAdminUser,
	getUserCreditsLedger,
	getUserCreditsOverview,
	getUserTaskLog,
	listAdminCreditGrants,
	listAdminUsers,
	setAdminUserMembership,
	updateAdminUser,
} from "./user-admin.service";

export const userAdminRouter = new Hono<AppEnv>();

userAdminRouter.use("*", authMiddleware);

userAdminRouter.get("/credit-grants", async (c) => {
	const parsed = AdminCreditGrantQuerySchema.safeParse(c.req.query());
	if (!parsed.success) {
		return c.json({ error: "Invalid query", issues: parsed.error.issues }, 400);
	}
	const data = await listAdminCreditGrants(c as AppContext, parsed.data);
	return c.json(AdminCreditGrantListResponseSchema.parse(data));
});

userAdminRouter.get("/", async (c) => {
	const parsed = ListAdminUsersQuerySchema.safeParse(c.req.query());
	if (!parsed.success) {
		return c.json(
			{ error: "Invalid query", issues: parsed.error.issues },
			400,
		);
	}

	const includeDeleted = (() => {
		const raw = parsed.data.includeDeleted;
		if (!raw) return false;
		const v = raw.trim().toLowerCase();
		return v === "1" || v === "true" || v === "yes" || v === "on";
	})();

	const items = await listAdminUsers(c as any, {
		q: parsed.data.q,
		page: parsed.data.page,
		pageSize: parsed.data.pageSize,
		includeDeleted,
	});

	return c.json(AdminUserListResponseSchema.parse(items));
});

userAdminRouter.patch("/:userId", async (c) => {
	const actorUserId = c.get("userId");
	if (!actorUserId) return c.json({ error: "Unauthorized" }, 401);

	const userId = c.req.param("userId");
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = AdminUpdateUserRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json(
			{ error: "Invalid request body", issues: parsed.error.issues },
			400,
		);
	}

	const updated = await updateAdminUser(c as any, {
		actorUserId,
		userId,
		...parsed.data,
	});
	return c.json(AdminUserSchema.parse(updated));
});

userAdminRouter.delete("/:userId", async (c) => {
	const actorUserId = c.get("userId");
	if (!actorUserId) return c.json({ error: "Unauthorized" }, 401);
	const userId = c.req.param("userId");
	await deleteAdminUser(c as any, { actorUserId, userId });
	return c.body(null, 204);
});

userAdminRouter.post("/:userId/credits", async (c) => {
	const actorUserId = c.get("userId");
	if (!actorUserId) return c.json({ error: "Unauthorized" }, 401);

	const userId = c.req.param("userId");
	const body = (await c.req.json().catch(() => ({}))) ?? {};
	const parsed = AdminAdjustUserCreditsRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json(
			{ error: "Invalid request body", issues: parsed.error.issues },
			400,
		);
	}

	const updated = await adjustAdminUserCredits(c as AppContext, {
		actorUserId,
		userId,
		delta: parsed.data.delta,
		...(parsed.data.note ? { note: parsed.data.note } : {}),
	});
	return c.json(AdminUserSchema.parse(updated));
});

userAdminRouter.put("/:userId/membership", async (c) => {
	const actorUserId = c.get("userId");
	if (!actorUserId) return c.json({ error: "Unauthorized" }, 401);
	const body: unknown = await c.req.json().catch(() => ({}));
	const parsed = AdminSetUserMembershipRequestSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request body", issues: parsed.error.issues }, 400);
	}
	const updated = await setAdminUserMembership(c as AppContext, {
		actorUserId,
		userId: c.req.param("userId"),
		productId: parsed.data.productId,
		skuId: parsed.data.skuId ?? null,
		endAt: parsed.data.endAt ?? null,
	});
	return c.json(AdminUserSchema.parse(updated));
});

userAdminRouter.get("/:userId/credits", async (c) => {
	const userId = c.req.param("userId");
	const data = await getUserCreditsOverview(c as any, { userId });
	return c.json(UserCreditsOverviewSchema.parse(data));
});

userAdminRouter.get("/:userId/credits/ledger", async (c) => {
	const parsed = LedgerListQuerySchema.safeParse(c.req.query());
	if (!parsed.success) {
		return c.json(
			{ error: "Invalid query", issues: parsed.error.issues },
			400,
		);
	}
	const userId = c.req.param("userId");
	const entryTypes = (parsed.data.entryTypes || "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	const data = await getUserCreditsLedger(c as any, {
		userId,
		entryTypes: entryTypes.length ? entryTypes : null,
		taskIdLike: parsed.data.taskIdLike ?? null,
		since: parsed.data.since ?? null,
		until: parsed.data.until ?? null,
		cursor: parsed.data.cursor ?? null,
		cursorAt: parsed.data.cursorAt ?? null,
		limit: parsed.data.limit,
	});
	return c.json(LedgerListResponseSchema.parse(data));
});

userAdminRouter.get("/:userId/tasks/:taskId/log", async (c) => {
	const userId = c.req.param("userId");
	const taskId = c.req.param("taskId");
	const data = await getUserTaskLog(c as any, { userId, taskId });
	return c.json(TaskLogBundleSchema.parse(data));
});
