import { z } from "zod";
import type { AppContext } from "../../types";
import { queryAll, queryOne, execute, type SqlClient } from "../../db/db";
import { getMyTeam } from "../team/team.service";
import { normalizeBillingModelKey } from "../billing/billing.models";
import { fetchMusePoolModels } from "../muse-pool/muse-pool.service";
import { audit, canonical, confirm, fail, fingerprint, once, type Confirmation, type Tx } from "./security";
import { effective, paymentStatus } from "./settings.service";

const memberBenefits = z.object({ billingCycle: z.enum(["monthly", "quarterly", "annual"]), durationDays: z.number().int().min(1).max(400), monthlyCredits: z.number().int().min(1).max(1_000_000_000), dailyGiftCredits: z.number().int().min(0).max(1_000_000_000), concurrencyLimit: z.number().int().min(1).max(1000), timezone: z.string().max(64).default("Asia/Shanghai"), capacityLabel: z.string().max(40).default("") }).strict();
export const productInput = z.object({ sku: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), name: z.string().min(1).max(100).refine(v => !/[&=\x00-\x1f\x7f]/.test(v) && !["支付", "充值"].includes(v)), kind: z.enum(["PACK", "MEMBER"]).default("PACK"), priceFen: z.number().int().min(1).max(2_147_483_647), baseCredits: z.number().int().min(0).max(1_000_000_000).default(0), bonusCredits: z.number().int().min(0).max(1_000_000_000).default(0), validDays: z.number().int().min(1).max(3650).optional(), terms: z.string().min(1).max(2000), sort: z.number().int().default(0), benefits: memberBenefits.partial().optional() }).strict();
export type Product = { id: string; sku: string; version: number; name: string; kind: "PACK" | "MEMBER"; price_fen: number; base_credits: number; bonus_credits: number; benefits: Record<string, unknown>; terms: string; state: string };
export function productDto(p: Product) { return { id: p.id, sku: p.sku, version: p.version, name: p.name, kind: p.kind, priceFen: p.price_fen, baseCredits: p.base_credits, bonusCredits: p.bonus_credits, validDays: p.benefits.validDays, benefits: p.benefits, terms: p.terms, state: p.state }; }
export async function personalWallet(c: AppContext, buyerId: string): Promise<string> {
	const auth = c.get("auth") as { guest?: boolean } | undefined;
	if (!c.get("authSessionId") || auth?.guest) fail("BUYER_SESSION_REQUIRED", "请登录个人账户", 403);
	const team = await getMyTeam(c, buyerId, "personal");
	if (!team) fail("WALLET_UNAVAILABLE", "个人钱包不可用", 409);
	await c.env.DB.$transaction(async tx => {
		await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, `wallet:${team.team.id}`);
		const claimed = await queryOne<{ buyer_id: string }>(tx, `SELECT buyer_id FROM billing_wallets WHERE team_id=?`, [team.team.id]);
		if (claimed && claimed.buyer_id !== buyerId) fail("WALLET_COLLISION", "个人钱包归属冲突，请联系管理员", 409);
		await execute(tx, `INSERT INTO billing_wallets(buyer_id,team_id) VALUES(?,?) ON CONFLICT(buyer_id) DO NOTHING`, [buyerId, team.team.id]);
		const binding = await queryOne<{ team_id: string }>(tx, `SELECT team_id FROM billing_wallets WHERE buyer_id=?`, [buyerId]);
		if (binding?.team_id !== team.team.id) fail("WALLET_COLLISION", "个人钱包绑定发生变化", 409);
	});
	return team.team.id;
}
export async function createProduct(tx: Tx, c: AppContext, raw: unknown) {
	const input = productInput.parse(raw);
	if (input.kind === "PACK") {
		if (input.baseCredits < 1) fail("PRODUCT_CREDITS_REQUIRED", "积分包必须设置正整数基础积分");
	} else {
		const benefits = memberBenefits.safeParse(input.benefits);
		if (!benefits.success) fail("MEMBER_BENEFITS_REQUIRED", "周期会员须填写完整的周期、期限与发分配置");
		try { new Intl.DateTimeFormat("en-US", { timeZone: benefits.data.timezone }).format(); } catch { fail("TIMEZONE_INVALID", "时区无效"); }
		input.benefits = benefits.data;
		input.validDays = benefits.data.durationDays;
		input.baseCredits = 0;
		input.bonusCredits = 0;
	}
	return once(tx, c, "product.create", input, async () => {
		await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, `sku:${input.sku}`);
		const v = (await queryOne<{ n: number }>(tx, `SELECT COALESCE(MAX(version),0)+1 n FROM billing_products WHERE sku=?`, [input.sku]))!.n;
		const id = crypto.randomUUID();
		const benefits = input.kind === "MEMBER" ? input.benefits : { validDays: input.validDays };
		await execute(tx, `INSERT INTO billing_products(id,sku,version,kind,name,price_fen,base_credits,bonus_credits,benefits,terms,sort_weight,state) VALUES(?,?,?,?,?,?,?,?,?::jsonb,?,?,'DRAFT')`, [id, input.sku, v, input.kind, input.name, input.priceFen, input.baseCredits, input.bonusCredits, canonical(benefits), input.terms, input.sort]);
		return { id, version: v, state: "DRAFT", kind: input.kind };
	});
}
export async function publishProduct(tx: Tx, c: AppContext, id: string, input: Confirmation, offline = false) {
	return once(tx, c, offline ? "product.offline" : "product.publish", { id, ...input }, async () => {
		const p = await queryOne<Product>(tx, `SELECT * FROM billing_products WHERE id=? FOR UPDATE`, [id]);
		if (!p) fail("PRODUCT_NOT_FOUND", "商品不存在", 404);
		confirm(c, offline ? "product.offline" : "product.publish", id, p.version, { id }, input);
		if (!offline) {
			const cfg = await effective(tx, "payment-zpay");
			if (p.price_fen < Number(cfg.values.minAmountFen) || p.price_fen > Number(cfg.values.maxAmountFen)) fail("PRODUCT_LIMIT", "商品金额超出渠道限额");
			await execute(tx, `UPDATE billing_products SET state='ARCHIVED' WHERE sku=? AND state='LIVE'`, [p.sku]);
		}
		await execute(tx, `UPDATE billing_products SET state=? WHERE id=?`, [offline ? "OFFLINE" : "LIVE", id]);
		await audit(tx, c, offline ? "product.offline" : "product.publish", id, input.reason, { state: p.state }, { state: offline ? "OFFLINE" : "LIVE", version: p.version });
		return { id, state: offline ? "OFFLINE" : "LIVE", version: p.version };
	});
}
export type QuoteInput = { capability: string; modelKey: string; specKey?: string; units: number; inputClass?: string };
export async function createQuote(c: AppContext, buyer: string, input: QuoteInput, wallet: string, logicalTaskId?: string, db: SqlClient = c.env.DB) {
	if (!Number.isSafeInteger(input.units) || input.units < 1 || input.units > 1000 || !input.modelKey) fail("QUOTE_INPUT_INVALID", "报价输入无效");
	if (logicalTaskId?.startsWith("refund:")) fail("RESERVED_TASK_ID", "任务标识使用了保留前缀");
	const modelKey = normalizeBillingModelKey(input.modelKey);
	const models = await fetchMusePoolModels(c.env);
	if (!models.some(m => normalizeBillingModelKey(m.id) === modelKey)) fail("MODEL_UNAVAILABLE", "模型当前不可用", 503);
	const base = await queryOne<{ enabled: number }>(c.env.DB, `SELECT enabled FROM model_credit_costs WHERE model_key=?`, [modelKey]);
	if (base?.enabled === 0) fail("MODEL_DISABLED", "模型已停用", 503);
	const price = await queryOne<{ id: string; credits: number; enabled: boolean; spec_key: string }>(db, `SELECT * FROM pricing_versions WHERE model_key=? AND spec_key IN (?, '') AND state='LIVE' ORDER BY (spec_key<>'') DESC LIMIT 1`, [modelKey, input.specKey || ""]);
	if (!price?.enabled || price.credits <= 0) fail("PRICE_UNAVAILABLE", "模型没有有效价格", 503);
	const maxCredits = price.credits * input.units;
	if (!Number.isSafeInteger(maxCredits) || maxCredits > 2_147_483_647) fail("QUOTE_OVERFLOW", "报价超出积分上限");
	const id = crypto.randomUUID(); const cfg = await effective(c.env.DB, "billing");
	const expiresAt = new Date(Date.now() + Number(cfg.values.quoteTtlSeconds) * 1000).toISOString();
	const snapshot = { ...input, modelKey, unitCredits: price.credits, priceVersion: price.id, maxCredits, walletId: wallet };
	await execute(db, `INSERT INTO task_quotes(id,team_id,buyer_id,price_id,inputs_digest,snapshot,max_credits,expires_at,logical_task_id,state) VALUES(?,?,?,?,?,?::jsonb,?,?,?,'LOCKED')`, [id, wallet, buyer, price.id, fingerprint(c, input), canonical(snapshot), maxCredits, expiresAt, logicalTaskId || null]);
	return { quoteId: id, priceVersion: price.id, maxCredits, expiresAt, walletId: wallet };
}

export type SitePlanExample = { key: "chat" | "image" | "video_15s"; label: string; credits: number };

function classifyCreditModel(modelKey: string): "text" | "image" | "video" {
	const key = normalizeBillingModelKey(modelKey).toLowerCase();
	if (/image|img|draw|paint/i.test(key)) return "image";
	if (/video|vid|motion/i.test(key)) return "video";
	return "text";
}

function positiveCredits(value: unknown): number | null {
	const numeric = Number(value);
	return Number.isFinite(numeric) && numeric > 0 ? Math.ceil(numeric) : null;
}

/** 从正向启用的模型积分价派生公开消耗示例，不暴露模型键与内部成本。 */
export async function buildCreditExamples(db: SqlClient): Promise<SitePlanExample[]> {
	const [baseRows, specRows] = await Promise.all([
		queryAll<{ model_key: string; cost: number; enabled: number }>(db, `SELECT model_key,cost,enabled FROM model_credit_costs WHERE enabled=1 AND cost>0`),
		queryAll<{ model_key: string; spec_key: string; cost: number; enabled: number }>(db, `SELECT model_key,spec_key,cost,enabled FROM model_credit_cost_specs WHERE enabled=1 AND cost>0`),
	]);
	const best: Record<"text" | "image" | "video", number | null> = { text: null, image: null, video: null };
	const videoModels = new Set<string>();
	for (const row of baseRows) {
		const credits = positiveCredits(row.cost);
		if (credits === null) continue;
		const kind = classifyCreditModel(row.model_key);
		if (best[kind] === null || credits < best[kind]!) best[kind] = credits;
		if (kind === "video") videoModels.add(normalizeBillingModelKey(row.model_key));
	}
	let specVideo15s: number | null = null;
	for (const row of specRows) {
		if (!videoModels.has(normalizeBillingModelKey(row.model_key))) continue;
		if (!/^video:[^:]+:15s$/i.test(row.spec_key.trim())) continue;
		const credits = positiveCredits(row.cost);
		if (credits === null) continue;
		if (specVideo15s === null || credits < specVideo15s) specVideo15s = credits;
	}
	const video15s = specVideo15s ?? best.video;
	const examples: SitePlanExample[] = [];
	if (best.text !== null) examples.push({ key: "chat", label: "1 次文本对话", credits: best.text });
	if (best.image !== null) examples.push({ key: "image", label: "1 张图", credits: best.image });
	if (video15s !== null) examples.push({ key: "video_15s", label: "15s 视频", credits: video15s });
	return examples;
}

export async function getSitePlans(c: AppContext) {
	const [status, products, examples] = await Promise.all([
		paymentStatus(c.env.DB, c.env),
		queryAll<Product>(c.env.DB, `SELECT * FROM billing_products WHERE state='LIVE' ORDER BY sort_weight,sku`),
		buildCreditExamples(c.env.DB),
	]);
	const channels = { alipay: Boolean(status.cfg.values.alipayEnabled), wxpay: Boolean(status.cfg.values.wxpayEnabled) };
	const methods: string[] = [channels.alipay ? "alipay" : "", channels.wxpay ? "wxpay" : ""].filter(Boolean);
	return {
		products: products.map(productDto),
		methods,
		channels,
		enabled: status.effectiveEnabled,
		disabledReason: status.blockingReasons[0] || null,
		examples,
	};
}
