import type { AppContext } from "../../types";
import { execute, queryAll, queryOne, type SqlClient } from "../../db/db";
import { canonical, fail, once, type Tx } from "./security";
import { personalWallet, productDto, type Product } from "./catalog.service";
import { merchantRef, paymentStatus, secret, version } from "./settings.service";
import { schemas, fixedCallback } from "./settings-schema";
import { environment, seal, unseal, type Sealed } from "./secrets";
import { fenToYuan, outTradeNo, protocolEnum, providerId, safePaymentUrl, signature, type Fields } from "./zpay-protocol";
import { ZpayGateway, type PaymentGateway } from "./zpay-gateway";

export type Order = { id: string; order_no: string; buyer_id: string; wallet_team_id: string; product_id: string; snapshot: ReturnType<typeof productDto>; amount_fen: number; environment: string; merchant_ref: string; config_version: number; pay_type: "alipay" | "wxpay"; pay_state: string; fulfillment_state: string; refund_state: string; limit_day: string; limit_state: string; late_paid: boolean; revision: number; created_at: string; expires_at: string; paid_at: string | null; credited_at: string | null };
export type Attempt = { id: string; order_id: string; out_trade_no: string; mode: "mapi" | "submit"; cid: string | null; state: string; expected_trade_no: string | null; provider_o_id: string | null; checkout_sealed: Buffer | null; checkout_expires_at: string | null; created_at: string; sent_at: string | null; next_run_at: string | null; lease_until: string | null; claim_version: number; last_code: string | null };
export function businessDay(time = new Date()): string { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(time); }
function assertPaymentOpen(s: Awaited<ReturnType<typeof paymentStatus>>) {
	if (!s.cfg.values.pid || !s.cfg.refs.key) fail("PAYMENT_CHANNEL_UNCONFIGURED", "在线支付渠道尚未配置商户号或密钥", 503);
	if (!s.effectiveEnabled) fail("PAYMENT_STOPPED", "暂未开放收款", 503);
}
export async function order(db: SqlClient, id: string, buyer?: string, lock = false): Promise<Order> {
	const row = await queryOne<Order>(db, `SELECT * FROM billing_orders WHERE id=?${buyer ? " AND buyer_id=?" : ""}${lock ? " FOR UPDATE" : ""}`, buyer ? [id, buyer] : [id]);
	if (!row) fail("ORDER_NOT_FOUND", "订单不存在", 404);
	return row;
}
export function orderDto(o: Order) {
	return { id: o.id, orderNo: o.order_no, productId: o.product_id, version: o.snapshot.version, name: o.snapshot.name, amountFen: o.amount_fen, currency: "CNY", baseCredits: o.snapshot.baseCredits, bonusCredits: o.snapshot.bonusCredits, type: o.pay_type, payState: o.pay_state, fulfillmentState: o.fulfillment_state, refundState: o.refund_state, latePaid: o.late_paid, revision: o.revision, serverTime: new Date().toISOString(), expiresAt: o.expires_at, paidAt: o.paid_at, creditedAt: o.credited_at, actions: o.pay_state === "PAID" ? [] : new Date(o.expires_at).getTime() <= Date.now() ? ["VERIFY"] : ["RESUME", "VERIFY"] };
}
export async function createOrder(c: AppContext, input: { productId: string; version: number; type: "alipay" | "wxpay" }) {
	const buyer = c.get("userId")!; const wallet = await personalWallet(c, buyer);
	const id = await c.env.DB.$transaction(tx => once(tx, c, "order.create", input, async () => {
		const s = await paymentStatus(tx, c.env, true);
		assertPaymentOpen(s);
		const cfg = schemas["payment-zpay"].parse(s.cfg.values);
		if (!(input.type === "alipay" ? cfg.alipayEnabled : cfg.wxpayEnabled)) fail("METHOD_DISABLED", "支付方式未启用", 503);
		const p = await queryOne<Product>(tx, `SELECT * FROM billing_products WHERE id=? FOR UPDATE`, [input.productId]);
		if (!p || p.state !== "LIVE" || p.version !== input.version) fail("PRODUCT_CHANGED", "商品已变更，请重新选购", 409);
		if (p.price_fen < cfg.minAmountFen || p.price_fen > cfg.maxAmountFen) fail("AMOUNT_LIMIT", "商品超出单笔限额", 429);
		const day = businessDay(); const merchant = merchantRef(cfg.pid); const env = environment(c.env);
		await execute(tx, `INSERT INTO payment_daily_limits(environment,merchant_ref,business_day) VALUES(?,?,?::date) ON CONFLICT DO NOTHING`, [env, merchant, day]);
		const quota = await queryOne<{ reserved_fen: number; received_fen: number }>(tx, `SELECT * FROM payment_daily_limits WHERE environment=? AND merchant_ref=? AND business_day=?::date FOR UPDATE`, [env, merchant, day]);
		if (BigInt(quota!.reserved_fen) + BigInt(quota!.received_fen) + BigInt(p.price_fen) > BigInt(cfg.dailyLimitFen)) fail("LIMIT_REACHED", "商户当日额度不足", 429);
		await execute(tx, `UPDATE payment_daily_limits SET reserved_fen=reserved_fen+? WHERE environment=? AND merchant_ref=? AND business_day=?::date`, [p.price_fen, env, merchant, day]);
		const id = crypto.randomUUID(); const expires = new Date(Date.now() + cfg.orderTimeoutMinutes * 60000).toISOString();
		await execute(tx, `INSERT INTO billing_orders(id,order_no,buyer_id,wallet_team_id,product_id,snapshot,amount_fen,environment,merchant_ref,config_scope,config_version,pay_type,pay_state,limit_day,limit_state,request_key,request_digest,expires_at) VALUES(?,?,?,?,?,?::jsonb,?,?,?,'payment-zpay',?,?,'PENDING',?::date,'RESERVED',?,?,?::timestamptz)`, [id, `S${id.replace(/-/g, "")}`, buyer, wallet, p.id, canonical(productDto(p)), p.price_fen, env, merchant, s.cfg.version, input.type, day, c.req.header("Idempotency-Key"), "ORDER_SNAPSHOT", expires]);
		return { id };
	}));
	return orderDto(await order(c.env.DB, id.id, buyer));
}
export async function originalConfig(c: Pick<AppContext, "env">, o: Order) {
	if (o.environment !== environment(c.env)) fail("ENVIRONMENT_MISMATCH", "订单环境不一致", 409);
	const v = await version(c.env.DB, "payment-zpay", o.config_version); const values = schemas["payment-zpay"].parse(v.values_json);
	if (merchantRef(values.pid) !== o.merchant_ref) fail("MERCHANT_MISMATCH", "订单商户不一致", 409);
	return { values, key: await secret(c.env.DB, c, v.secret_refs.key || "", "payment-zpay", "key") };
}
export function signedFields(c: Pick<AppContext, "env">, o: Order, a: Attempt, cfg: Awaited<ReturnType<typeof originalConfig>>, clientIp?: string): Fields {
	const v = cfg.values;
	fixedCallback(v.notifyUrl, String(c.env.PAYMENT_NOTIFY_URL || ""));
	fixedCallback(v.returnUrl, String(c.env.PAYMENT_RETURN_URL || ""));
	const fields: Fields = { pid: v.pid, type: o.pay_type, out_trade_no: a.out_trade_no, notify_url: v.notifyUrl, name: o.snapshot.name, money: fenToYuan(o.amount_fen) };
	if (a.cid) fields.cid = a.cid;
	if (a.mode === "submit") fields.return_url = v.returnUrl;
	else { if (!clientIp) fail("TRUSTED_CLIENT_IP_REQUIRED", "缺少可信 IP，请选择表单收银台"); fields.clientip = clientIp; fields.device = "pc"; }
	fields.sign = signature(fields, cfg.key); fields.sign_type = "MD5";
	return fields;
}
export async function checkout(c: AppContext, id: string, buyer?: string) {
	const o = await order(c.env.DB, id, buyer); const s = await paymentStatus(c.env.DB, c.env);
	const a = await queryOne<Attempt>(c.env.DB, `SELECT * FROM payment_attempts WHERE order_id=? ORDER BY created_at DESC LIMIT 1`, [id]);
	if (!a || !s.effectiveEnabled || o.pay_state === "PAID" || Date.parse(o.expires_at) <= Date.now() || a.state !== "PRESENTED" || a.mode === "submit" || !a.checkout_sealed || !a.checkout_expires_at || Date.parse(a.checkout_expires_at) <= Date.now()) return { state: a?.state || "NONE", mode: a?.mode || null, available: false };
	const data = JSON.parse(unseal(c.env, JSON.parse(a.checkout_sealed.toString("utf8")) as Sealed, a.id, "checkout")) as Record<string, string>;
	return { mode: a.mode, attemptId: a.id, state: a.state, expiresAt: a.checkout_expires_at, ...data, available: true };
}
export async function createAttempt(c: AppContext, id: string, input: { mode?: "mapi" | "submit" }, gateway: PaymentGateway = new ZpayGateway()) {
	const buyer = c.get("userId")!;
	const created = await c.env.DB.$transaction(tx => once(tx, c, `order:${id}:attempt`, input, async () => {
		const status = await paymentStatus(tx, c.env, true); assertPaymentOpen(status);
		const o = await order(tx, id, buyer, true);
		if (o.pay_state === "PAID" || Date.parse(o.expires_at) <= Date.now()) fail("ORDER_NOT_PAYABLE", "订单当前不可支付", 409);
		const existing = await queryOne<Attempt>(tx, `SELECT * FROM payment_attempts WHERE order_id=? ORDER BY created_at DESC LIMIT 1`, [id]);
		if (existing) return { id: existing.id };
		const cfg = await originalConfig(c, o); const mode = input.mode || cfg.values.payMode;
		const attemptId = crypto.randomUUID();
		const cid = o.pay_type === "alipay" ? cfg.values.alipayCid : cfg.values.wxpayCid;
		await execute(tx, `INSERT INTO payment_attempts(id,order_id,out_trade_no,mode,cid,state) VALUES(?,?,?,?,?,'CREATED')`, [attemptId, id, outTradeNo(), mode, cid || null]);
		return { id: attemptId };
	}));
	const dispatch = await c.env.DB.$transaction(async tx => {
		const status = await paymentStatus(tx, c.env, true); assertPaymentOpen(status);
		const o = await order(tx, id, buyer, true); if (o.pay_state === "PAID" || Date.parse(o.expires_at) <= Date.now()) return null;
		const a = await queryOne<Attempt>(tx, `SELECT * FROM payment_attempts WHERE id=? FOR UPDATE`, [created.id]);
		if (!a || a.state !== "CREATED") return null;
		const cfg = await originalConfig(c, o);
		// socket 对端由适配器覆盖，不能接受浏览器伪造的转发头。
		const ip = c.req.header("x-somnia-socket-peer") || "";
		const fields = signedFields(c, o, a, cfg, ip);
		if (a.mode === "mapi") fields.device = /Mobile|Android|iPhone/i.test(c.req.header("user-agent") || "") ? "mobile" : "pc";
		if (a.mode === "mapi") fields.sign = signature(fields, cfg.key);
		await execute(tx, `UPDATE payment_attempts SET state='DISPATCHING',sent_at=now(),lease_until=now()+interval '60 seconds',next_run_at=now()+interval '30 seconds' WHERE id=?`, [a.id]);
		await execute(tx, `UPDATE billing_orders SET pay_state='PAYING',revision=revision+1 WHERE id=?`, [id]);
		return { o, a, fields };
	});
	if (!dispatch) return checkout(c, id, buyer);
	if (dispatch.a.mode === "submit") {
		await execute(c.env.DB, `UPDATE payment_attempts SET state='PRESENTED',lease_until=NULL WHERE id=? AND state='DISPATCHING'`, [dispatch.a.id]);
		return { mode: "submit", attemptId: dispatch.a.id, state: "PRESENTED", action: "https://zpayz.cn/submit.php", method: "POST", fields: dispatch.fields, expiresAt: dispatch.o.expires_at };
	}
	const result = await gateway.mapi(dispatch.fields);
	await c.env.DB.$transaction(async tx => {
		await order(tx, id, buyer, true);
		const a = (await queryOne<Attempt>(tx, `SELECT * FROM payment_attempts WHERE id=? FOR UPDATE`, [dispatch.a.id]))!;
		let trade: string | null = null; let oid: string | null = null; const payload: Record<string, string> = {};
		if (result.outcome === "RESPONSE" && protocolEnum(result.data.code) === 1) {
			try { trade = providerId(result.data.trade_no); if (result.data.O_id) oid = providerId(result.data.O_id); } catch { /* 留作未知，不复发请求。 */ }
			const origins = String(c.env.ZPAY_PAYMENT_ORIGINS || "https://zpayz.cn").split(",");
			for (const field of ["qrcode", "img", "payurl"]) { const value = safePaymentUrl(result.data[field], origins); if (value) payload[field] = value; }
		}
		if (a.expected_trade_no && trade && a.expected_trade_no !== trade) { await execute(tx, `UPDATE payment_attempts SET last_code='TRADE_CONFLICT' WHERE id=?`, [a.id]); return; }
		const presented = trade && Object.keys(payload).length > 0;
		const sealed = presented ? Buffer.from(JSON.stringify(seal(c.env, JSON.stringify(payload), a.id, "checkout"))) : null;
		await execute(tx, `UPDATE payment_attempts SET state=CASE WHEN state='PAID' THEN state ELSE ? END,expected_trade_no=COALESCE(expected_trade_no,?),provider_o_id=COALESCE(provider_o_id,?),checkout_sealed=?,checkout_expires_at=?::timestamptz,lease_until=NULL WHERE id=?`, [presented ? "PRESENTED" : "UNKNOWN", trade, oid, sealed, presented ? dispatch.o.expires_at : null, a.id]);
	});
	return checkout(c, id, buyer);
}
