import { AppError } from "../../middleware/error";
import type { AppContext } from "../../types";
import { getProductById } from "../product/product.repo";
import { isAdminRequest } from "../team/team.service";
import {
	ACCOUNT_SETTINGS_DICT_TYPE,
	resolveConfiguredPlatformOwnerId,
} from "../account/account.settings";
import {
	consumeDailyQuota,
	deleteDictionaryRow,
	getDailyQuotaByDate,
	getDictionaryById,
	getDictionaryByIdAnyOwner,
	getProductEntitlementByProductId,
	getProductEntitlement,
	getQuotaEventByIdempotencyKey,
	getSubscriptionById,
	listActiveSubscriptions,
	listDailyQuotas,
	listDictionaryRows,
	upsertDictionaryRow,
	upsertProductEntitlement,
	type DictionaryRow,
	type ProductEntitlementRow,
	type SubscriptionDailyQuotaRow,
	type SubscriptionRow,
} from "./commerce.repo";
import {
	CommerceEntitlementTypeSchema,
	MembershipConfigSchema,
} from "./commerce.schemas";
import type {
	CommerceEntitlementType,
	DictionaryItemDto,
	ProductEntitlementDto,
	SubscriptionDailyQuotaDto,
	SubscriptionDto,
} from "./commerce.schemas";

function mapDictionaryRowToDto(row: DictionaryRow): DictionaryItemDto {
	return {
		id: row.id,
		ownerId: row.owner_id,
		dictType: row.dict_type,
		code: row.code,
		name: row.name,
		valueJson: row.value_json,
		enabled: Number(row.enabled ?? 0) !== 0,
		sortOrder: Number(row.sort_order ?? 0) || 0,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

function mapSubscriptionRowToDto(row: SubscriptionRow): SubscriptionDto {
	return {
		id: row.id,
		ownerId: row.owner_id,
		planCode: row.plan_code,
		status: row.status as "active" | "expired" | "canceled",
		startAt: row.start_at,
		endAt: row.end_at,
		billingCycle: row.billing_cycle as "monthly" | "annual",
		durationDays: Number(row.duration_days ?? 0) || 0,
		monthlyCredits: Number(row.monthly_credits ?? 0) || 0,
		dailyGiftCredits: Number(row.daily_gift_credits ?? 0) || 0,
		concurrencyLimit: Number(row.concurrency_limit ?? 0) || 0,
		capacityLabel: row.capacity_label,
		creditGrantCount: Number(row.credit_grant_count ?? 0) || 0,
		creditGrantsIssued: Number(row.credit_grants_issued ?? 0) || 0,
		nextCreditGrantAt: row.next_credit_grant_at,
		timezone: row.timezone,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
		canceledAt: row.canceled_at,
	};
}

function mapDailyQuotaRowToDto(row: SubscriptionDailyQuotaRow): SubscriptionDailyQuotaDto {
	const dailyLimit = Number(row.daily_limit ?? 0) || 0;
	const usedCount = Number(row.used_count ?? 0) || 0;
	return {
		id: row.id,
		subscriptionId: row.subscription_id,
		ownerId: row.owner_id,
		quotaDate: row.quota_date,
		dailyLimit,
		usedCount,
		remaining: Math.max(0, dailyLimit - usedCount),
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

function mapProductEntitlementRowToDto(row: ProductEntitlementRow): ProductEntitlementDto {
	return {
		productId: row.product_id,
		entitlementType: row.entitlement_type as CommerceEntitlementType,
		configJson: row.config_json,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

function toIsoDate(input: Date): string {
	return input.toISOString().slice(0, 10);
}

export async function listCommerceDictionaryItems(c: AppContext, ownerId: string | undefined, dictType?: string) {
	if (dictType === ACCOUNT_SETTINGS_DICT_TYPE && !isAdminRequest(c)) {
		throw new AppError("平台账户配置仅管理员可读取", { status: 403, code: "platform_account_admin_required" });
	}
	const rows = await listDictionaryRows(c.env.DB, ownerId, dictType);
	return rows.map(mapDictionaryRowToDto);
}

export async function upsertCommerceDictionaryItem(c: AppContext, ownerId: string, input: {
	id?: string;
	dictType: string;
	code: string;
	name: string;
	valueJson?: string;
	enabled?: boolean;
	sortOrder?: number;
}) {
	if (input.dictType === ACCOUNT_SETTINGS_DICT_TYPE) {
		if (!isAdminRequest(c)) {
			throw new AppError("平台账户配置仅管理员可操作", { status: 403, code: "platform_account_admin_required" });
		}
		const platformOwnerId = resolveConfiguredPlatformOwnerId(c);
		if (ownerId !== platformOwnerId) {
			throw new AppError("平台账户配置归属不正确", { status: 403, code: "platform_account_owner_invalid" });
		}
	}
	const nowIso = new Date().toISOString();
	await upsertDictionaryRow(c.env.DB, {
		id: input.id || crypto.randomUUID(),
		ownerId,
		dictType: input.dictType,
		code: input.code,
		name: input.name,
		valueJson: input.valueJson?.trim() || null,
		enabled: input.enabled !== false,
		sortOrder: Number(input.sortOrder ?? 0) || 0,
		nowIso,
	});
	const rows = await listDictionaryRows(c.env.DB, ownerId, input.dictType);
	const target = rows.find((row) => row.code === input.code);
	if (!target) throw new AppError("Dictionary upsert failed", { status: 500, code: "dictionary_upsert_failed" });
	return mapDictionaryRowToDto(target);
}

export async function deleteCommerceDictionaryItem(
	c: AppContext,
	actorUserId: string,
	id: string,
): Promise<void> {
	const admin = isAdminRequest(c);
	const row = admin
		? await getDictionaryByIdAnyOwner(c.env.DB, id)
		: await getDictionaryById(c.env.DB, actorUserId, id);
	if (!row) throw new AppError("Dictionary item not found", { status: 404, code: "dictionary_not_found" });
	if (row.dict_type === ACCOUNT_SETTINGS_DICT_TYPE) {
		if (!admin) {
			throw new AppError("平台账户配置仅管理员可操作", { status: 403, code: "platform_account_admin_required" });
		}
		const platformOwnerId = resolveConfiguredPlatformOwnerId(c);
		if (row.owner_id !== platformOwnerId) {
			throw new AppError("Dictionary item not found", { status: 404, code: "dictionary_not_found" });
		}
	}
	await deleteDictionaryRow(c.env.DB, row.owner_id, row.id);
}

export async function upsertProductEntitlementForCatalog(c: AppContext, productId: string, input: {
	entitlementType: CommerceEntitlementType;
	config: Record<string, unknown>;
}) {
	const product = await getProductById(c.env.DB, { id: productId });
	if (!product) throw new AppError("Product not found", { status: 404, code: "product_not_found" });
	const config = input.entitlementType === "membership"
		? MembershipConfigSchema.safeParse(input.config)
		: null;
	if (config && !config.success) {
		throw new AppError("月度会员权益配置不正确", {
			status: 400,
			code: "membership_config_invalid",
			details: config.error.issues,
		});
	}
	const nowIso = new Date().toISOString();
	await upsertProductEntitlement(c.env.DB, {
		id: crypto.randomUUID(),
		ownerId: product.owner_id,
		productId,
		entitlementType: input.entitlementType,
		configJson: JSON.stringify(config?.success ? config.data : input.config),
		nowIso,
	});
	const row = await getProductEntitlementByProductId(c.env.DB, productId);
	if (!row) throw new AppError("Entitlement upsert failed", { status: 500, code: "entitlement_upsert_failed" });
	return mapProductEntitlementRowToDto(row);
}

export async function listActiveSubscriptionsForOwner(c: AppContext, ownerId: string) {
	const nowIso = new Date().toISOString();
	const rows = await listActiveSubscriptions(c.env.DB, ownerId, nowIso);
	return rows.map(mapSubscriptionRowToDto);
}

export async function listSubscriptionDailyQuotasForOwner(c: AppContext, ownerId: string, subscriptionId: string) {
	const sub = await getSubscriptionById(c.env.DB, ownerId, subscriptionId);
	if (!sub) throw new AppError("Subscription not found", { status: 404, code: "subscription_not_found" });
	const rows = await listDailyQuotas(c.env.DB, ownerId, subscriptionId);
	return rows.map(mapDailyQuotaRowToDto);
}

export async function consumeSubscriptionQuotaForOwner(c: AppContext, ownerId: string, input: {
	subscriptionId: string;
	amount: number;
	idempotencyKey: string;
	reason?: string;
}) {
	const sub = await getSubscriptionById(c.env.DB, ownerId, input.subscriptionId);
	if (!sub) throw new AppError("Subscription not found", { status: 404, code: "subscription_not_found" });
	if (sub.status !== "active") throw new AppError("Subscription is not active", { status: 400, code: "subscription_inactive" });
	const now = new Date();
	const nowIso = now.toISOString();
	if (nowIso < sub.start_at || nowIso > sub.end_at) throw new AppError("Subscription expired", { status: 400, code: "subscription_expired" });
	const duplicated = await getQuotaEventByIdempotencyKey(c.env.DB, ownerId, input.subscriptionId, input.idempotencyKey);
	const quotaDate = toIsoDate(now);
	if (!duplicated) {
		try {
			await consumeDailyQuota(c.env.DB, {
				ownerId,
				subscriptionId: input.subscriptionId,
				quotaDate,
				amount: input.amount,
				idempotencyKey: input.idempotencyKey,
				reason: input.reason?.trim() || null,
				nowIso,
			});
		} catch (error) {
			if (error instanceof Error && error.message === "quota_exceeded") {
				throw new AppError("Daily quota exceeded", { status: 400, code: "quota_exceeded" });
			}
			if (error instanceof Error && error.message === "quota_not_found") {
				throw new AppError("Daily quota not found", { status: 400, code: "quota_not_found" });
			}
			throw error;
		}
	}
	const quota = await getDailyQuotaByDate(c.env.DB, ownerId, input.subscriptionId, quotaDate);
	if (!quota) throw new AppError("Daily quota not found", { status: 400, code: "quota_not_found" });
	return mapDailyQuotaRowToDto(quota);
}
