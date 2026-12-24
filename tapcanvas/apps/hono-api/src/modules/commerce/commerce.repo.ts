import type { PrismaClient } from "../../types";
import { getPrismaClient } from "../../platform/node/prisma";

export type DictionaryRow = {
	id: string;
	owner_id: string;
	dict_type: string;
	code: string;
	name: string;
	value_json: string | null;
	enabled: number;
	sort_order: number;
	created_at: string;
	updated_at: string;
};

export type PointsAccountRow = {
	owner_id: string;
	balance: number;
	total_earned: number;
	total_spent: number;
	updated_at: string;
};

export type PointsLedgerRow = {
	id: string;
	owner_id: string;
	change_amount: number;
	balance_after: number;
	source_type: string;
	source_id: string | null;
	note: string | null;
	idempotency_key: string;
	created_at: string;
};

export type ProductEntitlementRow = {
	id: string;
	product_id: string;
	owner_id: string;
	entitlement_type: string;
	config_json: string | null;
	created_at: string;
	updated_at: string;
};

export type SubscriptionRow = {
	id: string;
	owner_id: string;
	plan_code: string;
	status: string;
	start_at: string;
	end_at: string;
	billing_cycle: string;
	duration_days: number;
	daily_limit: number;
	monthly_credits: number;
	daily_gift_credits: number;
	concurrency_limit: number;
	capacity_label: string;
	credit_grant_count: number;
	credit_grants_issued: number;
	next_credit_grant_at: string | null;
	timezone: string;
	created_at: string;
	updated_at: string;
	canceled_at: string | null;
};

export type SubscriptionDailyQuotaRow = {
	id: string;
	subscription_id: string;
	owner_id: string;
	quota_date: string;
	daily_limit: number;
	used_count: number;
	created_at: string;
	updated_at: string;
};

export async function listDictionaryRows(db: PrismaClient, ownerId: string | undefined, dictType?: string): Promise<DictionaryRow[]> {
	void db;
	return getPrismaClient().commerce_dictionaries.findMany({
		where: {
			...(ownerId ? { owner_id: ownerId } : {}),
			...(dictType ? { dict_type: dictType } : {}),
		},
		orderBy: dictType
			? [{ sort_order: "asc" }, { code: "asc" }]
			: [{ dict_type: "asc" }, { sort_order: "asc" }, { code: "asc" }],
	});
}

export async function getDictionaryById(db: PrismaClient, ownerId: string, id: string): Promise<DictionaryRow | null> {
	void db;
	return getPrismaClient().commerce_dictionaries.findFirst({
		where: { owner_id: ownerId, id },
	});
}

export async function getDictionaryByIdAnyOwner(db: PrismaClient, id: string): Promise<DictionaryRow | null> {
	void db;
	return getPrismaClient().commerce_dictionaries.findUnique({ where: { id } });
}

export async function upsertDictionaryRow(db: PrismaClient, input: {
	id: string;
	ownerId: string;
	dictType: string;
	code: string;
	name: string;
	valueJson: string | null;
	enabled: boolean;
	sortOrder: number;
	nowIso: string;
}): Promise<void> {
	void db;
	await getPrismaClient().commerce_dictionaries.upsert({
		where: {
			owner_id_dict_type_code: {
				owner_id: input.ownerId,
				dict_type: input.dictType,
				code: input.code,
			},
		},
		create: {
			id: input.id,
			owner_id: input.ownerId,
			dict_type: input.dictType,
			code: input.code,
			name: input.name,
			value_json: input.valueJson,
			enabled: input.enabled ? 1 : 0,
			sort_order: input.sortOrder,
			created_at: input.nowIso,
			updated_at: input.nowIso,
		},
		update: {
			id: input.id,
			name: input.name,
			value_json: input.valueJson,
			enabled: input.enabled ? 1 : 0,
			sort_order: input.sortOrder,
			updated_at: input.nowIso,
		},
	});
}

export async function deleteDictionaryRow(db: PrismaClient, ownerId: string, id: string): Promise<void> {
	void db;
	await getPrismaClient().commerce_dictionaries.deleteMany({
		where: { owner_id: ownerId, id },
	});
}

export async function getPointsAccount(db: PrismaClient, ownerId: string): Promise<PointsAccountRow | null> {
	void db;
	return getPrismaClient().points_accounts.findUnique({ where: { owner_id: ownerId } });
}

export async function ensurePointsAccount(db: PrismaClient, ownerId: string, nowIso: string): Promise<void> {
	void db;
	await getPrismaClient().points_accounts.upsert({
		where: { owner_id: ownerId },
		create: {
			owner_id: ownerId,
			balance: 0,
			total_earned: 0,
			total_spent: 0,
			updated_at: nowIso,
		},
		update: {},
	});
}

export async function listPointsLedger(db: PrismaClient, ownerId: string, limit: number): Promise<PointsLedgerRow[]> {
	void db;
	return getPrismaClient().points_ledger.findMany({
		where: { owner_id: ownerId },
		orderBy: { created_at: "desc" },
		take: limit,
	});
}

export async function getPointsLedgerByIdempotencyKey(db: PrismaClient, ownerId: string, idempotencyKey: string): Promise<PointsLedgerRow | null> {
	void db;
	return getPrismaClient().points_ledger.findUnique({
		where: {
			owner_id_idempotency_key: {
				owner_id: ownerId,
				idempotency_key: idempotencyKey,
			},
		},
	});
}

export async function updatePointsAccountAndInsertLedger(db: PrismaClient, input: {
	ownerId: string;
	changeAmount: number;
	sourceType: string;
	sourceId: string | null;
	note: string | null;
	idempotencyKey: string;
	nowIso: string;
	apiKeyId?: string | null;
}): Promise<void> {
	void db;
	await getPrismaClient().$transaction(async (tx) => {
		await tx.points_accounts.upsert({
			where: { owner_id: input.ownerId },
			create: {
				owner_id: input.ownerId,
				balance: 0,
				total_earned: 0,
				total_spent: 0,
				updated_at: input.nowIso,
			},
			update: {},
		});
		const account = await tx.points_accounts.findUnique({
			where: { owner_id: input.ownerId },
		});
		const currentBalance = Number(account?.balance ?? 0) || 0;
		const nextBalance = currentBalance + input.changeAmount;
		if (nextBalance < 0) throw new Error("points_balance_not_enough");

		const earnedDelta = input.changeAmount > 0 ? input.changeAmount : 0;
		const spentDelta = input.changeAmount < 0 ? -input.changeAmount : 0;
		await tx.points_accounts.update({
			where: { owner_id: input.ownerId },
			data: {
				balance: nextBalance,
				total_earned: { increment: earnedDelta },
				total_spent: { increment: spentDelta },
				updated_at: input.nowIso,
			},
		});
		await tx.points_ledger.create({
			data: {
				id: crypto.randomUUID(),
				owner_id: input.ownerId,
				change_amount: input.changeAmount,
				balance_after: nextBalance,
				source_type: input.sourceType,
				source_id: input.sourceId,
				note: input.note,
				idempotency_key: input.idempotencyKey,
				created_at: input.nowIso,
				api_key_id: input.apiKeyId ?? null,
			},
		});
	});
}

export async function getProductEntitlement(db: PrismaClient, ownerId: string, productId: string): Promise<ProductEntitlementRow | null> {
	void db;
	return getPrismaClient().product_entitlements.findUnique({
		where: {
			owner_id_product_id: { owner_id: ownerId, product_id: productId },
		},
	});
}

export async function getProductEntitlementByProductId(db: PrismaClient, productId: string): Promise<ProductEntitlementRow | null> {
	void db;
	return getPrismaClient().product_entitlements.findFirst({
		where: { product_id: productId },
	});
}

export async function upsertProductEntitlement(db: PrismaClient, input: {
	id: string;
	ownerId: string;
	productId: string;
	entitlementType: string;
	configJson: string | null;
	nowIso: string;
}): Promise<void> {
	void db;
	await getPrismaClient().product_entitlements.upsert({
		where: {
			owner_id_product_id: {
				owner_id: input.ownerId,
				product_id: input.productId,
			},
		},
		create: {
			id: input.id,
			product_id: input.productId,
			owner_id: input.ownerId,
			entitlement_type: input.entitlementType,
			config_json: input.configJson,
			created_at: input.nowIso,
			updated_at: input.nowIso,
		},
		update: {
			entitlement_type: input.entitlementType,
			config_json: input.configJson,
			updated_at: input.nowIso,
		},
	});
}

export async function insertSubscription(db: PrismaClient, input: {
	id: string;
	ownerId: string;
	planCode: string;
	status: string;
	startAt: string;
	endAt: string;
	durationDays: number;
	dailyLimit: number;
	timezone: string;
	nowIso: string;
}): Promise<void> {
	void db;
	await getPrismaClient().subscriptions.create({
		data: {
			id: input.id,
			owner_id: input.ownerId,
			plan_code: input.planCode,
			status: input.status,
			start_at: input.startAt,
			end_at: input.endAt,
			duration_days: input.durationDays,
			daily_limit: input.dailyLimit,
			timezone: input.timezone,
			created_at: input.nowIso,
			updated_at: input.nowIso,
			canceled_at: null,
		},
	});
}

export async function insertSubscriptionDailyQuota(db: PrismaClient, input: {
	id: string;
	subscriptionId: string;
	ownerId: string;
	quotaDate: string;
	dailyLimit: number;
	usedCount: number;
	nowIso: string;
}): Promise<void> {
	void db;
	await getPrismaClient().subscription_daily_quotas.upsert({
		where: {
			subscription_id_quota_date: {
				subscription_id: input.subscriptionId,
				quota_date: input.quotaDate,
			},
		},
		create: {
			id: input.id,
			subscription_id: input.subscriptionId,
			owner_id: input.ownerId,
			quota_date: input.quotaDate,
			daily_limit: input.dailyLimit,
			used_count: input.usedCount,
			created_at: input.nowIso,
			updated_at: input.nowIso,
		},
		update: {},
	});
}

export async function listActiveSubscriptions(db: PrismaClient, ownerId: string, nowIso: string): Promise<SubscriptionRow[]> {
	void db;
	return getPrismaClient().subscriptions.findMany({
		where: {
			owner_id: ownerId,
			status: "active",
			start_at: { lte: nowIso },
			end_at: { gte: nowIso },
		},
		orderBy: { start_at: "desc" },
	});
}

export async function getSubscriptionById(db: PrismaClient, ownerId: string, id: string): Promise<SubscriptionRow | null> {
	void db;
	return getPrismaClient().subscriptions.findFirst({
		where: { owner_id: ownerId, id },
	});
}

export async function getDailyQuotaByDate(db: PrismaClient, ownerId: string, subscriptionId: string, quotaDate: string): Promise<SubscriptionDailyQuotaRow | null> {
	void db;
	return getPrismaClient().subscription_daily_quotas.findFirst({
		where: { owner_id: ownerId, subscription_id: subscriptionId, quota_date: quotaDate },
	});
}

export async function listDailyQuotas(db: PrismaClient, ownerId: string, subscriptionId: string): Promise<SubscriptionDailyQuotaRow[]> {
	void db;
	return getPrismaClient().subscription_daily_quotas.findMany({
		where: { owner_id: ownerId, subscription_id: subscriptionId },
		orderBy: { quota_date: "asc" },
	});
}

export async function getQuotaEventByIdempotencyKey(db: PrismaClient, ownerId: string, subscriptionId: string, idempotencyKey: string): Promise<{ id: string } | null> {
	void db;
	return getPrismaClient().subscription_quota_events.findFirst({
		where: {
			owner_id: ownerId,
			subscription_id: subscriptionId,
			idempotency_key: idempotencyKey,
		},
		select: { id: true },
	});
}

export async function consumeDailyQuota(db: PrismaClient, input: {
	ownerId: string;
	subscriptionId: string;
	quotaDate: string;
	amount: number;
	idempotencyKey: string;
	reason: string | null;
	nowIso: string;
}): Promise<void> {
	void db;
	await getPrismaClient().$transaction(async (tx) => {
		const quota = await tx.subscription_daily_quotas.findFirst({
			where: {
				owner_id: input.ownerId,
				subscription_id: input.subscriptionId,
				quota_date: input.quotaDate,
			},
		});
		if (!quota) throw new Error("quota_not_found");
		const used = Number(quota.used_count ?? 0) || 0;
		const limit = Number(quota.daily_limit ?? 0) || 0;
		if (used + input.amount > limit) throw new Error("quota_exceeded");
		await tx.subscription_daily_quotas.update({
			where: { id: quota.id },
			data: {
				used_count: { increment: input.amount },
				updated_at: input.nowIso,
			},
		});
		await tx.subscription_quota_events.create({
			data: {
				id: crypto.randomUUID(),
				subscription_id: input.subscriptionId,
				owner_id: input.ownerId,
				quota_date: input.quotaDate,
				delta: input.amount,
				idempotency_key: input.idempotencyKey,
				reason: input.reason,
				created_at: input.nowIso,
			},
		});
	});
}

