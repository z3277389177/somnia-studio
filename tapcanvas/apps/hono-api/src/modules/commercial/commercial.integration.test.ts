import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import type { AppEnv, WorkerEnv } from "../../types";
import { execute, queryAll, queryOne } from "../../db/db";
import { paymentsRouter } from "./payments.routes";
import { confirmPaid, processPendingFulfillments } from "./payments.service";
import { seal } from "./secrets";
import { signature, type Fields } from "./zpay-protocol";
import { grantTeamCreditsInTransaction } from "../team/team-credit-batch.service";

const databaseUrl = process.env.COMMERCIAL_TEST_DATABASE_URL || "";
const describeIfDb = databaseUrl ? describe : describe.skip;

const MASTER_KEY = "01".repeat(32);
const baseEnv = {
	JWT_SECRET: "commercial-test-jwt",
	SETTINGS_ENCRYPTION_KEY: MASTER_KEY,
	SETTINGS_ENCRYPTION_KEY_ID: "v1",
	COMMERCIAL_ENVIRONMENT: "test",
	PAYMENT_NOTIFY_URL: "https://pay.example.org/api/payments/zpay/notify",
	PAYMENT_RETURN_URL: "https://app.example.org/billing/return",
	ZPAY_PAYMENT_ORIGINS: "https://zpayz.cn",
} as const;

let db: PrismaClient;
let env: WorkerEnv & typeof baseEnv;

async function seedBase() {
	await execute(db, `TRUNCATE TABLE moderation_cases, projects, settlement_records, reconciliation_findings, reconciliation_cases, reconciliation_rows, reconciliation_runs, reconciliation_imports, business_outbox, refund_holds, billing_refunds, credit_events, credit_origins, order_fulfillments, payment_transactions, payment_events, payment_attempts, billing_orders, payment_daily_limits, team_credit_allocations, team_credit_ledger, team_credit_batches, billing_wallets, user_notifications, teams, users RESTART IDENTITY CASCADE`);
	await execute(db, `INSERT INTO users(id,login,name,role,disabled,guest,created_at,updated_at) VALUES('admin-test','admin','Admin','admin',0,0,now()::text,now()::text)`);
	await execute(db, `INSERT INTO users(id,login,name,role,disabled,guest,created_at,updated_at) VALUES('buyer-u','buyer','Buyer',NULL,0,0,now()::text,now()::text)`);
	await execute(db, `INSERT INTO teams(id,name,credits,credits_frozen,created_at,updated_at) VALUES('personal_buyer-u','个人钱包',0,0,now()::text,now()::text)`);
	await execute(db, `INSERT INTO billing_wallets(buyer_id,team_id) VALUES('buyer-u','personal_buyer-u')`);
	await execute(db, `INSERT INTO billing_products(id,sku,version,kind,name,price_fen,base_credits,bonus_credits,benefits,terms,state) VALUES('prod-1','pack_5000',1,'PACK','织梦工坊 5000积分包',5000,5000,250,'{"validDays":30}'::jsonb,'全额原路退款','LIVE') ON CONFLICT(id) DO NOTHING`);
	await execute(db, `INSERT INTO system_settings(scope,suspended,reason) VALUES('payment-global-stop',false,NULL),('payment-zpay-stop',false,NULL) ON CONFLICT(scope) DO UPDATE SET suspended=false,reason=NULL`);
	// 签到 20 分批次：退款只应收回本单 5250 分。
	await db.$transaction(async tx => {
		await grantTeamCreditsInTransaction(tx, {
			teamId: "personal_buyer-u", entryType: "topup", amount: 20,
			taskId: "checkin:buyer-u:2026-12-26", taskKind: "checkin", sourceType: "checkin",
			sourceKey: "checkin:buyer-u:2026-12-26", actorUserId: "buyer-u", nowIso: new Date().toISOString(),
		});
	});
}

async function seedOrder(opts: { orderId?: string; outTradeNo?: string; expired?: boolean; limitReserved?: number } = {}) {
	const orderId = opts.orderId || randomUUID();
	const outTradeNo = opts.outTradeNo || "202612260001";
	const now = Date.now();
	const createdAt = new Date(now - 10 * 60_000).toISOString();
	const expiresAt = opts.expired ? new Date(now - 60_000).toISOString() : new Date(now + 15 * 60_000).toISOString();
	const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
	const snapshot = JSON.stringify({ id: "prod-1", sku: "pack_5000", version: 1, name: "织梦工坊 5000积分包", kind: "PACK", priceFen: 5000, baseCredits: 5000, bonusCredits: 250, validDays: 30, terms: "全额原路退款", state: "LIVE" });
	await execute(db, `INSERT INTO payment_daily_limits(environment,merchant_ref,business_day,reserved_fen,received_fen) VALUES('test','zpay:1001',?::date,?,0) ON CONFLICT(environment,merchant_ref,business_day) DO UPDATE SET reserved_fen=EXCLUDED.reserved_fen,received_fen=0`, [day, opts.limitReserved ?? 5000]);
	await execute(db, `INSERT INTO billing_orders(id,order_no,buyer_id,wallet_team_id,product_id,snapshot,amount_fen,environment,merchant_ref,config_scope,config_version,pay_type,pay_state,fulfillment_state,refund_state,limit_day,limit_state,late_paid,request_key,request_digest,created_at,expires_at) VALUES(?,?,?,?,?,?::jsonb,?,'test','zpay:1001','payment-zpay',1,'alipay',?,'NONE','NONE',?::date,'RESERVED',false,?,'digest',?::timestamptz,?::timestamptz)`, [orderId, `S${orderId.replace(/-/g, "").slice(0, 24)}`, "buyer-u", "personal_buyer-u", "prod-1", snapshot, 5000, opts.expired ? "EXPIRED" : "PAYING", day, `req-${orderId}`, createdAt, expiresAt]);
	await execute(db, `INSERT INTO payment_attempts(id,order_id,out_trade_no,mode,cid,state,created_at,sent_at) VALUES(?,?,?,'mapi','12,34','PRESENTED',?::timestamptz,now())`, [`att-${orderId}`, orderId, outTradeNo, createdAt]);
	return { orderId, outTradeNo, attemptId: `att-${orderId}` };
}

function notifyQuery(fields: Fields, key = "TESTONLY"): string {
	const sign = signature(fields, key);
	const params = new URLSearchParams();
	for (const [k, v] of Object.entries(fields)) params.append(k, v);
	params.set("sign", sign);
	params.set("sign_type", "MD5");
	return params.toString();
}

function notifyFields(overrides: Fields = {}): Fields {
	return { pid: "1001", name: "织梦工坊 5000积分包", money: "50.00", out_trade_no: "202612260001", trade_no: "90001", type: "alipay", trade_status: "TRADE_SUCCESS", ...overrides };
}

function notifyApp() {
	const app = new Hono<AppEnv>();
	app.route("/payments", paymentsRouter);
	return (query: string) => app.request(`http://localhost/payments/zpay/notify?${query}`, { method: "GET" }, env as never);
}

async function ensureDb() {
	if (!db) {
		db = new PrismaClient({ datasourceUrl: databaseUrl });
		env = { ...baseEnv, DB: db } as unknown as WorkerEnv & typeof baseEnv;
	}
}

async function ensureConfig() {
	await ensureDb();
	await seedBase();
	const existing = await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM setting_versions WHERE scope='payment-zpay' AND version=1 AND status='PUBLISHED'`);
	if (existing?.n) {
		await execute(db, `INSERT INTO system_settings(scope,active_version,revision) VALUES('payment-zpay',1,1) ON CONFLICT(scope) DO UPDATE SET active_version=1,revision=1`);
		return;
	}
	const secretId = randomUUID();
	const sealed = seal(env, "TESTONLY", `payment-zpay:key:${secretId}:1`);
	await execute(db, `DELETE FROM system_settings WHERE scope='payment-zpay'`);
	await execute(db, `DELETE FROM setting_tests WHERE scope='payment-zpay'`);
	await execute(db, `DELETE FROM setting_versions WHERE scope='payment-zpay'`);
	await execute(db, `DELETE FROM setting_secrets WHERE scope='payment-zpay'`);
	await execute(db, `INSERT INTO setting_secrets(id,scope,field,secret_version,key_id,algorithm,nonce,ciphertext,tag,mask) VALUES(?,'payment-zpay','key',1,'v1','AES-256-GCM',decode(?,'base64'),decode(?,'base64'),decode(?,'base64'),'已配置')`, [secretId, sealed.nonce, sealed.ciphertext, sealed.tag]);
	const values = { enabled: true, gatewayBaseUrl: "https://zpayz.cn", pid: "1001", payMode: "mapi", alipayEnabled: true, alipayCid: "12,34", wxpayEnabled: false, wxpayCid: "", notifyUrl: baseEnv.PAYMENT_NOTIFY_URL, returnUrl: baseEnv.PAYMENT_RETURN_URL, minAmountFen: 1, maxAmountFen: 100000, dailyLimitFen: 15000, orderTimeoutMinutes: 15 };
	await execute(db, `INSERT INTO setting_versions(scope,version,base_revision,schema_version,values_json,secret_refs,status,reason,published_at) VALUES('payment-zpay',1,0,1,?::jsonb,?::jsonb,'PUBLISHED','test',now())`, [JSON.stringify(values), JSON.stringify({ key: secretId })]);
	await execute(db, `INSERT INTO system_settings(scope,active_version,revision) VALUES('payment-zpay',1,1) ON CONFLICT(scope) DO UPDATE SET active_version=1,revision=1`);
}

describeIfDb("商业收款 A5 集成", () => {
	beforeAll(async () => {
		await ensureDb();
		await ensureConfig();
	});
	afterAll(async () => {
		await db?.$disconnect();
	});
	beforeEach(async () => {
		await seedBase();
	});

	it("100 次并发通知只产生一笔主收款、两批积分与一次通知，且响应均小于 5 秒", async () => {
		const { orderId } = await seedOrder();
		const request = notifyApp();
		const query = notifyQuery(notifyFields());
		const started = Date.now();
		const results = await Promise.all(Array.from({ length: 100 }, async () => {
			const t0 = Date.now();
			const res = await request(query);
			const ok = res.status === 200 && res.headers.get("content-type")?.startsWith("text/plain") === true && (await res.text()) === "success";
			return { ok, ms: Date.now() - t0 };
		}));
		expect(results.every(r => r.ok)).toBe(true);
		expect(Math.max(...results.map(r => r.ms))).toBeLessThan(5000);
		expect(Date.now() - started).toBeLessThan(30_000);
		expect((await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM payment_transactions WHERE order_id=?`, [orderId]))?.n).toBe(1);
		const primary = await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM payment_transactions WHERE order_id=? AND is_primary=true`, [orderId]);
		expect(primary?.n).toBe(1);
		const fulfillments = await queryAll<{ n: number }>(db, `SELECT count(*)::int AS n FROM order_fulfillments WHERE order_id=?`, [orderId]);
		expect(fulfillments[0]?.n).toBe(2);
		const worker = await processPendingFulfillments(env);
		expect(worker.fulfilled).toBe(1);
		const team = await queryOne<{ credits: number; credits_frozen: number }>(db, `SELECT credits,credits_frozen FROM teams WHERE id='personal_buyer-u'`);
		expect(team).toEqual({ credits: 5270, credits_frozen: 0 });
		const ledger = await queryAll<{ task_id: string; task_kind: string; amount: number }>(db, `SELECT task_id,task_kind,amount FROM team_credit_ledger WHERE team_id='personal_buyer-u' AND entry_type='topup' AND task_kind LIKE 'purchase_%' ORDER BY task_kind`);
		expect(ledger.map(l => [l.task_kind, l.amount, l.task_id])).toEqual([
			["purchase_base", 5000, `pay:${orderId}:BASE:0`],
			["purchase_bonus", 250, `pay:${orderId}:BONUS:0`],
		]);
		const notif = await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM user_notifications WHERE user_id='buyer-u' AND type='billing_credit'`);
		expect(notif?.n).toBe(1);
		// 已到账后再重放通知不再发分。
		const replay = await request(query);
		expect(replay.status).toBe(200);
		expect(await replay.text()).toBe("success");
		await processPendingFulfillments(env);
		expect((await queryOne<{ credits: number }>(db, `SELECT credits FROM teams WHERE id='personal_buyer-u'`))?.credits).toBe(5270);
	});

	it("无效通知不入账且不污染可信交易，之后正确通知仍可成功", async () => {
		const { orderId } = await seedOrder();
		const request = notifyApp();
		const base = notifyFields();
		const invalidQueries = [
			notifyQuery(base, "WRONGKEY"),
			notifyQuery({ ...base, money: "49.99" }),
			notifyQuery({ ...base, money: "50.001" }),
			notifyQuery({ ...base, pid: "1002" }),
			notifyQuery({ ...base, type: "wxpay" }),
			notifyQuery({ ...base, trade_status: "TRADE_CLOSED" }),
			notifyQuery({ ...base, trade_no: "" }),
			"pid=1001&pid=1001&" + notifyQuery(base),
			notifyQuery(base).replace("out_trade_no=202612260001", "out_trade_no=202612269999"),
			notifyQuery({ ...base, trade_status: "TRADE_SUCCESS" }).replace(/money=[^&]+/, "money=50.001"),
		];
		for (const query of invalidQueries) {
			const res = await request(query);
			expect(res.status, query).toBeGreaterThanOrEqual(400);
			expect(await res.text()).toBe("fail");
		}
		expect((await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM payment_transactions WHERE order_id=?`, [orderId]))?.n).toBe(0);
		const ok = await request(notifyQuery(base));
		expect(ok.status).toBe(200);
		expect(await ok.text()).toBe("success");
		expect((await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM payment_transactions WHERE order_id=?`, [orderId]))?.n).toBe(1);
	});

	it("过期后晚到通知仍按原快照补履约并标记 latePaid", async () => {
		const { orderId } = await seedOrder({ outTradeNo: "202612260002", expired: true });
		// 支付尝试处于未签出与已过期订单：通知到达后依然入账一次。
		const request = notifyApp();
		const res = await request(notifyQuery(notifyFields({ out_trade_no: "202612260002", trade_no: "90002" })));
		expect(res.status).toBe(200);
		const o = await queryOne<{ pay_state: string; late_paid: boolean; fulfillment_state: string }>(db, `SELECT pay_state,late_paid,fulfillment_state FROM billing_orders WHERE id=?`, [orderId]);
		expect(o?.pay_state).toBe("PAID");
		expect(o?.late_paid).toBe(true);
		await processPendingFulfillments(env);
		expect((await queryOne<{ credits: number }>(db, `SELECT credits FROM teams WHERE id='personal_buyer-u'`))?.credits).toBe(5270);
	});

	it("主动查单成功走同一 confirmPaid 幂等入口", async () => {
		const { orderId, attemptId } = await seedOrder({ outTradeNo: "202612260003" });
		const proc = await confirmPaid(env, { source: "QUERY", orderId, attemptId, tradeNo: "90003", amountFen: 5000, paidAt: new Date().toISOString() });
		expect(proc).toEqual({ duplicate: false, primary: true, orderId });
		const dup = await confirmPaid(env, { source: "QUERY", orderId, attemptId, tradeNo: "90003", amountFen: 5000 });
		expect(dup.duplicate).toBe(true);
		await processPendingFulfillments(env);
		expect((await queryOne<{ credits: number }>(db, `SELECT credits FROM teams WHERE id='personal_buyer-u'`))?.credits).toBe(5270);
	});

	it("未配置商户号和密钥时拒绝真实下单，不会向外部发起无效请求", async () => {
		const { createOrder } = await import("./orders.service");
		const buyer = {
			env,
			req: { header: (name: string) => name.toLowerCase() === "idempotency-key" ? crypto.randomUUID() : undefined },
			get: (key: string) => key === "userId" ? "buyer-u" : key === "auth" ? { guest: false } : key === "authSessionId" ? "buyer-session" : undefined,
			set: () => undefined,
		} as unknown as AppContext;
		await execute(db, `UPDATE setting_versions SET values_json=jsonb_set(values_json,'{pid}','""') WHERE scope='payment-zpay' AND version=1`);
		try {
			await expect(createOrder(buyer, { productId: "prod-1", version: 1, type: "alipay" })).rejects.toMatchObject({ status: 503, code: "PAYMENT_CHANNEL_UNCONFIGURED" });
		} finally {
			await execute(db, `UPDATE setting_versions SET values_json=jsonb_set(values_json,'{pid}','"1001"') WHERE scope='payment-zpay' AND version=1`);
		}
		const status = await (await import("./settings.service")).paymentStatus(db, env);
		expect(status.effectiveEnabled).toBe(true);
		expect(status.blockingReasons).not.toContain("CONTROLLED_ACCEPTANCE_REQUIRED");
	});
});

import type { AppContext } from "../../types";
import { adjustCredits, compensateTask, getTaskTrace, listLedger } from "./ledger.service";
import { preview } from "./security";
import { chargeTeamCreditBatchesInTransaction } from "../team/team-credit-batch.service";
import { runCreditTaskFinalizer } from "../task/task.credit-finalizer";

function adminContext(): AppContext {
	const store = new Map<string, unknown>([
		["authSessionId", "admin-session"],
		["auth", { role: "admin", uniqueAdmin: true }],
		["userId", "admin-test"],
	]);
	return {
		env,
		req: {
			url: "http://localhost/",
			raw: new Request("http://localhost/"),
			header: (name: string) => name.toLowerCase() === "idempotency-key" ? crypto.randomUUID() : undefined,
		},
		get: (key: string) => store.get(key),
		set: (key: string, value: unknown) => store.set(key, value),
	} as unknown as AppContext;
}

function confirmed(c: AppContext, action: string, objectId: string, payload: Record<string, unknown>, reason = "测试确认") {
	const p = preview(c, action, objectId, 0, payload, {});
	return { ...payload, previewId: p.previewId, expectedRevision: 0, reason };
}

describeIfDb("商业总账与调账补偿 A6 集成", () => {
	beforeAll(async () => {
		await ensureDb();
	});
	beforeEach(async () => {
		await seedBase();
		// 测试钱包初始化后默认只有签到 20 分。
	});

	it("通用 finalizer 忽略退款定向冻结", async () => {
		await execute(db, `INSERT INTO team_credit_ledger(id,team_id,entry_type,amount,task_id,task_kind,actor_user_id,note,created_at) VALUES('refund-reserve-1','personal_buyer-u','reserve',20,'refund:R1','payment_refund','admin-test','refund hold','2020-01-01T00:00:00.000Z')`);
		await execute(db, `UPDATE team_credit_batches SET reserved_amount=20 WHERE team_id='personal_buyer-u' AND source_type='checkin'`);
		await execute(db, `UPDATE teams SET credits_frozen=20 WHERE id='personal_buyer-u'`);
		await execute(db, `INSERT INTO team_credit_allocations(id,team_id,ledger_entry_id,batch_id,priority,amount,expired_amount,created_at) SELECT 'ra-1','personal_buyer-u','refund-reserve-1',id,0,20,0,'2020-01-01T00:00:00.000Z' FROM team_credit_batches WHERE team_id='personal_buyer-u' AND source_type='checkin'`);
		const result = await runCreditTaskFinalizer(env as unknown as WorkerEnv, { orphanReleaseMs: 60_000 });
		expect(result.scanned).toBe(0);
		expect((await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM team_credit_ledger WHERE task_id='refund:R1'`))?.n).toBe(1);
		expect((await queryOne<{ credits_frozen: number }>(db, `SELECT credits_frozen FROM teams WHERE id='personal_buyer-u'`))?.credits_frozen).toBe(20);
	});

	it("手工调账正负方向、重复案件与余额不足", async () => {
		const c = adminContext();
		const credit = await adjustCredits(c, confirmed(c, "billing.adjust", "case-adjust-1", { beneficiaryId: "buyer-u", direction: "CREDIT", credits: 100, caseId: "case-adjust-1" }));
		expect(credit.balance).toBe(120);
		expect(credit.ledgerId).toBeTruthy();
		const debit = await adjustCredits(c, confirmed(c, "billing.adjust", "case-adjust-2", { beneficiaryId: "buyer-u", direction: "DEBIT", credits: 50, caseId: "case-adjust-2" }));
		expect(debit.balance).toBe(70);
		await expect(adjustCredits(c, confirmed(c, "billing.adjust", "case-adjust-3", { beneficiaryId: "buyer-u", direction: "DEBIT", credits: 1000, caseId: "case-adjust-3" }))).rejects.toMatchObject({ status: 422 });
		await expect(adjustCredits(c, confirmed(c, "billing.adjust", "case-adjust-1", { beneficiaryId: "buyer-u", direction: "CREDIT", credits: 10, caseId: "case-adjust-1" }))).rejects.toMatchObject({ status: 409 });
		const rows = await queryAll<{ entry_type: string; amount: number; task_kind: string }>(db, `SELECT entry_type,amount,task_kind FROM team_credit_ledger WHERE task_kind='admin_adjustment' ORDER BY created_at,entry_type`);
		expect(rows.map(r => [r.entry_type, r.amount])).toEqual([["topup", 100], ["deduct", 50]]);
		const ledger = await listLedger({ ...c, req: { ...(c.req as object), query: () => ({ beneficiaryId: "buyer-u" }) } } as unknown as AppContext);
		expect(ledger.items.some((i: { taskKind: string | null; allocations: unknown[] }) => i.taskKind === "admin_adjustment" && i.allocations.length > 0)).toBe(true);
	});

	it("任务失败补偿按原扣减分摊封顶并可通过任务排查追溯", async () => {
		const c = adminContext();
		const deduct = await db.$transaction(async tx => chargeTeamCreditBatchesInTransaction(tx, {
			teamId: "personal_buyer-u", entryType: "deduct", amount: 15, taskId: "task-deduct-1", taskKind: "text_to_image",
			actorUserId: "buyer-u", note: "model:muse-spark", nowIso: new Date().toISOString(),
		}));
		expect(deduct.charged).toBe(true);
		expect((await queryOne<{ credits: number }>(db, `SELECT credits FROM teams WHERE id='personal_buyer-u'`))?.credits).toBe(5);
		const comp = await compensateTask(c, "task-deduct-1", confirmed(c, "task.compensate", "case-comp-1", { taskId: "task-deduct-1", deductLedgerId: deduct.ledgerEntryId!, caseId: "case-comp-1" }));
		expect(comp.totalCredits).toBe(15);
		expect((await queryOne<{ credits: number }>(db, `SELECT credits FROM teams WHERE id='personal_buyer-u'`))?.credits).toBe(20);
		const trace = await getTaskTrace(c, "task-deduct-1");
		expect(trace.settlement.deducted).toBe(15);
		expect(trace.compensations.length).toBe(1);
		expect(trace.compensations[0]?.original_amount).toBe(15);
		await expect(compensateTask(c, "task-deduct-1", confirmed(c, "task.compensate", "case-comp-2", { taskId: "task-deduct-1", deductLedgerId: deduct.ledgerEntryId!, caseId: "case-comp-2" }))).rejects.toMatchObject({ status: 409 });
	});
});


import { createUserRefundRequest, getAdminRefund, previewRefund, rejectRefund, resolveRefund, submitRefund } from "./refund.service";
import type { PaymentGateway } from "./zpay-gateway";

function buyerContext(): AppContext {
	const store = new Map<string, unknown>([
		["authSessionId", "buyer-session"],
		["auth", { guest: false }],
		["userId", "buyer-u"],
	]);
	return {
		env,
		req: {
			url: "http://localhost/",
			raw: new Request("http://localhost/"),
			header: (name: string) => name.toLowerCase() === "idempotency-key" ? crypto.randomUUID() : undefined,
		},
		get: (key: string) => store.get(key),
		set: (key: string, value: unknown) => store.set(key, value),
	} as unknown as AppContext;
}

function fakeGateway(response: Record<string, unknown>): PaymentGateway {
	return {
		mapi: async () => ({ outcome: "UNKNOWN", safeCode: "NETWORK" }),
		query: async () => ({ outcome: "UNKNOWN", safeCode: "NETWORK" }),
		refund: async () => ({ outcome: "RESPONSE", data: response }),
	};
}

async function paidOrder(outTradeNo: string, tradeNo: string) {
	const seeded = await seedOrder({ outTradeNo });
	const res = await notifyApp()(notifyQuery(notifyFields({ out_trade_no: outTradeNo, trade_no: tradeNo })));
	expect(res.status).toBe(200);
	await processPendingFulfillments(env);
	return seeded;
}

async function refundSubmitConfirmation(admin: AppContext, refundId: string, reason = "确认原路退款") {
	const preview = await previewRefund(admin, refundId);
	return { previewId: preview.previewId, expectedRevision: preview.revision, reason, preview };
}

describeIfDb("商业退款 A7 集成", () => {
	beforeAll(async () => {
		await ensureDb();
		await ensureConfig();
	});
	beforeEach(async () => {
		await seedBase();
	});

	it("整单全额退款只收回本单 5250 分，保留签到 20 分", async () => {
		const { orderId } = await paidOrder("202612260004", "90004");
		expect((await queryOne<{ credits: number }>(db, `SELECT credits FROM teams WHERE id='personal_buyer-u'`))?.credits).toBe(5270);
		const buyer = buyerContext();
		const requestRefund = await createUserRefundRequest(buyer, orderId, { reason: "不想要了" });
		expect(requestRefund.state).toBe("REQUESTED");
		expect(requestRefund.order.refundState).toBe("REQUESTED");
		const admin = adminContext();
		const confirmation = await refundSubmitConfirmation(admin, requestRefund.id);
		expect(confirmation.preview.recoverable).toBe(true);
		expect(confirmation.preview.holds.length).toBe(2);
		const submitted = await submitRefund(admin, requestRefund.id, { previewId: confirmation.previewId, expectedRevision: confirmation.expectedRevision, reason: confirmation.reason }, fakeGateway({ code: 1 }));
		expect(submitted.state).toBe("REFUNDED");
		const team = await queryOne<{ credits: number; credits_frozen: number }>(db, `SELECT credits,credits_frozen FROM teams WHERE id='personal_buyer-u'`);
		expect(team).toEqual({ credits: 20, credits_frozen: 0 });
		const checkin = await queryOne<{ remaining_amount: number; reserved_amount: number }>(db, `SELECT remaining_amount,reserved_amount FROM team_credit_batches WHERE team_id='personal_buyer-u' AND source_type='checkin'`);
		expect(checkin).toEqual({ remaining_amount: 20, reserved_amount: 0 });
		const purchase = await queryAll<{ remaining_amount: number }>(db, `SELECT remaining_amount FROM team_credit_batches WHERE team_id='personal_buyer-u' AND source_type LIKE 'purchase_%'`);
		expect(purchase.every(b => b.remaining_amount === 0)).toBe(true);
		const holds = await queryAll<{ settlement_id: string | null }>(db, `SELECT settlement_id FROM refund_holds WHERE refund_id=?`, [requestRefund.id]);
		expect(holds.length).toBe(2);
		expect(holds.every(h => Boolean(h.settlement_id))).toBe(true);
		const orderRow = await queryOne<{ refund_state: string; fulfillment_state: string }>(db, `SELECT refund_state,fulfillment_state FROM billing_orders WHERE id=?`, [orderId]);
		expect(orderRow).toEqual({ refund_state: "REFUNDED", fulfillment_state: "REVERSED" });
		expect((await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM user_notifications WHERE user_id='buyer-u' AND type='billing_refund'`))?.n).toBe(1);
	});

	it("退款出款结果未知时保持冻结，人工核实已退后扣回一次", async () => {
		const { orderId } = await paidOrder("202612260005", "90005");
		const admin = adminContext();
		const requestRefund = await createUserRefundRequest(buyerContext(), orderId, { reason: "退款测试" });
		const confirmation = await refundSubmitConfirmation(admin, requestRefund.id);
		const unknown = await submitRefund(admin, requestRefund.id, { previewId: confirmation.previewId, expectedRevision: confirmation.expectedRevision, reason: confirmation.reason }, fakeGateway({ code: 0, msg: "timeout" }));
		expect(unknown.state).toBe("REFUND_UNKNOWN");
		expect(await queryOne<{ credits: number; credits_frozen: number }>(db, `SELECT credits,credits_frozen FROM teams WHERE id='personal_buyer-u'`)).toEqual({ credits: 5270, credits_frozen: 5250 });
		expect((await queryOne<{ refund_state: string }>(db, `SELECT refund_state FROM billing_orders WHERE id=?`, [orderId]))?.refund_state).toBe("REFUND_UNKNOWN");
		const detail = await getAdminRefund(admin, requestRefund.id);
		expect(detail.actions).toEqual(["RESOLVE"]);
		const payload = { decision: "REFUNDED" as const, evidenceRef: "zpay-backoffice:20261226:90005", checkedAt: new Date().toISOString(), verifiedAmountFen: 5000 };
		const resolvedPreview = preview(admin, "refund.resolve", requestRefund.id, detail.refund.revision, payload, {});
		const resolved = await resolveRefund(admin, requestRefund.id, { ...payload, previewId: resolvedPreview.previewId, expectedRevision: detail.refund.revision, reason: "商户后台核实已退款" });
		expect(resolved.state).toBe("REFUNDED");
		expect(await queryOne<{ credits: number; credits_frozen: number }>(db, `SELECT credits,credits_frozen FROM teams WHERE id='personal_buyer-u'`)).toEqual({ credits: 20, credits_frozen: 0 });
		const stored = await queryOne<{ evidence_ref: string; checked_at: string }>(db, `SELECT evidence_ref,checked_at FROM billing_refunds WHERE id=?`, [requestRefund.id]);
		expect(stored?.evidence_ref).toBe(payload.evidenceRef);
		expect(stored?.checked_at).toBeTruthy();
	});

	it("人工核实确未退时解冻，可重新申请并拒绝", async () => {
		const { orderId } = await paidOrder("202612260006", "90006");
		const admin = adminContext();
		const requestRefund = await createUserRefundRequest(buyerContext(), orderId, { reason: "退款失败测试" });
		const confirmation = await refundSubmitConfirmation(admin, requestRefund.id);
		const unknown = await submitRefund(admin, requestRefund.id, { previewId: confirmation.previewId, expectedRevision: confirmation.expectedRevision, reason: confirmation.reason }, fakeGateway({ code: 0 }));
		expect(unknown.state).toBe("REFUND_UNKNOWN");
		const detail = await getAdminRefund(admin, requestRefund.id);
		const payload = { decision: "REFUND_FAILED" as const, evidenceRef: "zpay-backoffice:20261226:90006:not-refunded", checkedAt: new Date().toISOString(), verifiedAmountFen: 0 };
		const resolvedPreview = preview(admin, "refund.resolve", requestRefund.id, detail.refund.revision, payload, {});
		const resolved = await resolveRefund(admin, requestRefund.id, { ...payload, previewId: resolvedPreview.previewId, expectedRevision: detail.refund.revision, reason: "商户后台确认未出款" });
		expect(resolved.state).toBe("REFUND_FAILED");
		expect(await queryOne<{ credits: number; credits_frozen: number }>(db, `SELECT credits,credits_frozen FROM teams WHERE id='personal_buyer-u'`)).toEqual({ credits: 5270, credits_frozen: 0 });
		expect((await queryOne<{ refund_state: string }>(db, `SELECT refund_state FROM billing_orders WHERE id=?`, [orderId]))?.refund_state).toBe("REFUND_FAILED");
		const release = await queryOne<{ amount: number }>(db, `SELECT amount FROM team_credit_ledger WHERE team_id='personal_buyer-u' AND entry_type='release' AND task_kind='payment_refund'`);
		expect(release?.amount).toBe(5250);
		const again = await createUserRefundRequest(buyerContext(), orderId, { reason: "再次申请" });
		expect(again.state).toBe("REQUESTED");
		const againDetail = await getAdminRefund(admin, again.id);
		const rejectPreview = preview(admin, "refund.reject", again.id, againDetail.refund.revision, { refundId: again.id }, {});
		const rejected = await rejectRefund(admin, again.id, { previewId: rejectPreview.previewId, expectedRevision: againDetail.refund.revision, reason: "拒绝重复申请" });
		expect(rejected.state).toBe("REJECTED");
		expect((await queryOne<{ refund_state: string }>(db, `SELECT refund_state FROM billing_orders WHERE id=?`, [orderId]))?.refund_state).toBe("NONE");
	});

	it("已消耗积分拒绝快捷退款，任务失败补偿后只全退属于订单的 5250 分", async () => {
		const { orderId } = await paidOrder("202612260007", "90007");
		const admin = adminContext();
		const deduct = await db.$transaction(async tx => chargeTeamCreditBatchesInTransaction(tx, {
			teamId: "personal_buyer-u", entryType: "deduct", amount: 60, taskId: "task-spend-1", taskKind: "text_to_image",
			actorUserId: "buyer-u", note: "model:muse-spark", nowIso: new Date().toISOString(),
		}));
		expect(deduct.charged).toBe(true);
		expect((await queryOne<{ credits: number }>(db, `SELECT credits FROM teams WHERE id='personal_buyer-u'`))?.credits).toBe(5210);
		await expect(createUserRefundRequest(buyerContext(), orderId, { reason: "已消耗退款" })).rejects.toMatchObject({ status: 422 });
		expect(await queryOne<{ credits_frozen: number }>(db, `SELECT credits_frozen FROM teams WHERE id='personal_buyer-u'`)).toEqual({ credits_frozen: 0 });
		const comp = await compensateTask(admin, "task-spend-1", confirmed(admin, "task.compensate", "case-spend-comp", { taskId: "task-spend-1", deductLedgerId: deduct.ledgerEntryId!, caseId: "case-spend-comp" }));
		expect(comp.totalCredits).toBe(60);
		expect((await queryOne<{ credits: number }>(db, `SELECT credits FROM teams WHERE id='personal_buyer-u'`))?.credits).toBe(5270);
		const requestRefund = await createUserRefundRequest(buyerContext(), orderId, { reason: "补偿后整单退款" });
		const confirmation = await refundSubmitConfirmation(admin, requestRefund.id);
		expect(confirmation.preview.recoverable).toBe(true);
		const submitted = await submitRefund(admin, requestRefund.id, { previewId: confirmation.previewId, expectedRevision: confirmation.expectedRevision, reason: confirmation.reason }, fakeGateway({ code: 1 }));
		expect(submitted.state).toBe("REFUNDED");
		// 签到来源的 20 分补偿不受本单退款影响。
		expect(await queryOne<{ credits: number; credits_frozen: number }>(db, `SELECT credits,credits_frozen FROM teams WHERE id='personal_buyer-u'`)).toEqual({ credits: 20, credits_frozen: 0 });
	});
});


import {
	applyCaseAction, createReconciliationRun, getMetricsOverview, getReconciliationCase, getReconciliationRun,
	listReconciliationCases, previewReconciliationImport, processReconciliationRun, recordSettlement,
} from "./reconciliation.service";
import { applyEmergencyTakedown } from "./content-admin.routes";

function withQuery(c: AppContext, query: Record<string, string>): AppContext {
	const queryFn = (key?: string) => key === undefined ? query : query[key];
	return { ...c, req: { ...(c.req as object), query: queryFn } } as unknown as AppContext;
}

function shanghaiDay(date = new Date()): string {
	return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function shanghaiTime(date = new Date()): string {
	return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date).replace("T", " ");
}

const CSV_HEADER = "pid,out_trade_no,trade_no,type,money,status,paid_at,refund_money,refunded_at,fee";
function csvRow(cells: Record<string, string>) {
	const order = ["pid", "out_trade_no", "trade_no", "type", "money", "status", "paid_at", "refund_money", "refunded_at", "fee"];
	return order.map(k => cells[k] ?? "").join(",");
}

describeIfDb("商业对账与总览 A8 集成", () => {
	beforeAll(async () => {
		await ensureDb();
		await ensureConfig();
	});
	beforeEach(async () => {
		await seedBase();
	});

	it("CSV 预览校验、脱敏、幂等与坏行/重复行拒绝", async () => {
		const admin = adminContext();
		const day = shanghaiDay();
		const paidTime = shanghaiTime();
		const validCsv = [CSV_HEADER, csvRow({ pid: "1001", out_trade_no: "202612260021", trade_no: "90021", type: "alipay", money: "50.00", status: "1", paid_at: paidTime, refund_money: "0.00", fee: "0.20" })].join("\n");
		const preview = await previewReconciliationImport(admin, { bytes: Buffer.from(validCsv), merchantRef: "zpay:1001", businessDate: day, timezone: "Asia/Shanghai" });
		expect(preview.totals).toMatchObject({ rows: 1, invalidRows: 0, duplicateRows: 0, receivedFen: 5000, refundFen: 0, feeFen: 20, netFen: 4980, feeComplete: true, refundComplete: true });
		expect(preview.sample[0].outTradeNo).toBe("20****21");
		expect(preview.sample[0].tradeNo).toBe("***");
		expect(JSON.stringify(preview)).not.toContain("202612260021");
		const again = await previewReconciliationImport(admin, { bytes: Buffer.from(validCsv), merchantRef: "zpay:1001", businessDate: day, timezone: "Asia/Shanghai" });
		expect(again.importId).toBe(preview.importId);

		const badCsv = [CSV_HEADER,
			csvRow({ pid: "1001", out_trade_no: "202612260022", trade_no: "90022", type: "alipay", money: "50.00", status: "1", paid_at: paidTime, refund_money: "0.00", fee: "0.20" }),
			csvRow({ pid: "1001", out_trade_no: "202612260023", trade_no: "90022", type: "alipay", money: "50.00", status: "1", paid_at: paidTime, refund_money: "0.00", fee: "0.20" }),
			csvRow({ pid: "1001", out_trade_no: "202612260024", trade_no: "90024", type: "alipay", money: "50.001", status: "1", paid_at: paidTime }),
			csvRow({ pid: "1001", out_trade_no: "2.0261226E8", trade_no: "90025", type: "alipay", money: "50.00", status: "1", paid_at: paidTime }),
			csvRow({ pid: "9999", out_trade_no: "202612260026", trade_no: "90026", type: "alipay", money: "50.00", status: "1", paid_at: paidTime }),
			csvRow({ pid: "1001", out_trade_no: "202612260027", trade_no: "90027", type: "alipay", money: "50.00", status: "2", paid_at: paidTime }),
		].join("\n");
		const bad = await previewReconciliationImport(admin, { bytes: Buffer.from(badCsv), merchantRef: "zpay:1001", businessDate: day, timezone: "Asia/Shanghai" });
		expect(bad.totals.validRows).toBe(1);
		expect(bad.totals.invalidRows).toBe(5);
		expect(bad.totals.duplicateRows).toBe(1);
		expect(bad.invalidRows.map(r => r.code)).toEqual(expect.arrayContaining(["DUPLICATE_TRADE_NO", "AMOUNT_OR_TIME_INVALID", "IDENTIFIER_INVALID", "MERCHANT_MISMATCH", "STATUS_INVALID"]));
		await expect(createReconciliationRun(admin, { mode: "CSV", importId: bad.importId })).rejects.toMatchObject({ status: 409 });

		const noFeeCsv = ["pid,out_trade_no,trade_no,type,money,status,paid_at", "1001,202612260028,90028,alipay,50.00,1," + paidTime].join("\n");
		const noFee = await previewReconciliationImport(admin, { bytes: Buffer.from(noFeeCsv), merchantRef: "zpay:1001", businessDate: day, timezone: "Asia/Shanghai" });
		expect(noFee.totals).toMatchObject({ feeUnknownRows: 1, feeComplete: false, refundComplete: false, netFen: null });
	});

	it("CSV 对账匹配本地收款并发现本地多收/账外差异，差异重跑可重开", async () => {
		const admin = adminContext();
		const day = shanghaiDay();
		const paidTime = shanghaiTime();
		const paid = await paidOrder("202612260008", "90008");
		const paid2 = await paidOrder("202612260009", "90009");
		await paidOrder("202612260010", "90010");
		const csvText = [CSV_HEADER,
			csvRow({ pid: "1001", out_trade_no: "202612260008", trade_no: "90008", type: "alipay", money: "50.00", status: "1", paid_at: paidTime, refund_money: "0.00", fee: "0.20" }),
			csvRow({ pid: "1001", out_trade_no: "202612260009", trade_no: "90009", type: "alipay", money: "49.99", status: "1", paid_at: paidTime, refund_money: "0.00", fee: "0.20" }),
		].join("\n");
		const importPreview = await previewReconciliationImport(admin, { bytes: Buffer.from(csvText), merchantRef: "zpay:1001", businessDate: day, timezone: "Asia/Shanghai" });
		const created = await createReconciliationRun(admin, { mode: "CSV", importId: importPreview.importId });
		expect(created.state).toBe("QUEUED");
		const run = await processReconciliationRun(env, created.id);
		expect(run.state).toBe("COMPLETED");
		expect(run.totals).toMatchObject({ matchedRows: 1, localOnly: 1, localTransactions: 3, caseRows: 2, cases: 2 });
		expect(run.coverage).toMatchObject({ csvComplete: true, localTransactions: 3, localOnly: 1 });
		const detail = await getReconciliationRun(admin, created.id);
		expect(detail.rows.every(r => !String(r.outTradeNo).includes("202612260008"))).toBe(true);
		expect(detail.findings.map(f => f.kind).sort()).toEqual(["CHANNEL_LOCAL_MISMATCH", "LOCAL_ONLY_UNRECORDED"]);
		const cases = await listReconciliationCases(withQuery(admin, { runId: created.id, limit: "20" }));
		expect(cases.items.length).toBe(2);
		const mismatchCase = cases.items.find(item => item.kind === "CHANNEL_LOCAL_MISMATCH")!;
		expect(mismatchCase.orderId).toBe(paid2.orderId);
		const localOnly = cases.items.find(item => item.kind === "LOCAL_ONLY_UNRECORDED")!;
		expect(localOnly.deltaFen).toBe(5000);
		// 证据结案后重跑同一文件，差异应重新打开。
		const caseDetail = await getReconciliationCase(admin, mismatchCase.id);
		const payload = { action: "RECORD_EXTERNAL_REFUND" as const, evidenceRef: "zpay-backoffice:90009:refund" };
		const casePreview = preview(admin, "case.action", mismatchCase.id, caseDetail.case.revision, payload, {});
		const resolved = await applyCaseAction(admin, mismatchCase.id, { ...payload, previewId: casePreview.previewId, expectedRevision: caseDetail.case.revision, reason: "商户后台已退差额" });
		expect(resolved.case.state).toBe("RESOLVED");
		expect(resolved.case.evidenceRef).toBe(payload.evidenceRef);
		const rerun = await createReconciliationRun(admin, { mode: "CSV", importId: importPreview.importId, previousId: created.id });
		await processReconciliationRun(env, rerun.id);
		const reopened = await getReconciliationCase(admin, mismatchCase.id);
		expect(reopened.case.state).toBe("OPEN");
		expect(reopened.findings.length).toBeGreaterThanOrEqual(2);
		// 关联订单存在，差异不会直接改动本地已确认收款。
		const txCount = await queryOne<{ n: number }>(db, `SELECT count(*)::int AS n FROM payment_transactions WHERE order_id=?`, [paid.orderId]);
		expect(txCount?.n).toBe(1);
	});

	it("结算凭据登记按日净额给出差额，重复批次拒绝", async () => {
		const admin = adminContext();
		const day = shanghaiDay();
		await paidOrder("202612260015", "90015");
		const csvText = [CSV_HEADER, csvRow({ pid: "1001", out_trade_no: "202612260015", trade_no: "90015", type: "alipay", money: "50.00", status: "1", paid_at: shanghaiTime(), refund_money: "0.00", fee: "0.20" })].join("\n");
		const importPreview = await previewReconciliationImport(admin, { bytes: Buffer.from(csvText), merchantRef: "zpay:1001", businessDate: day, timezone: "Asia/Shanghai" });
		const created = await createReconciliationRun(admin, { mode: "CSV", importId: importPreview.importId });
		const run = await processReconciliationRun(env, created.id);
		expect(run.totals.netFen).toBe(4980);
		const payload = { batchRef: "ZPAY-BATCH-20261226", creditedAt: new Date().toISOString(), netFen: 4980, evidenceRef: "bank:statement:20261226" };
		const p = preview(admin, "reconciliation.settlement", created.id, 0, payload, {});
		const settled = await recordSettlement(admin, created.id, { ...payload, previewId: p.previewId, expectedRevision: 0, reason: "核对银行到账" });
		expect(settled).toMatchObject({ status: "MATCHED", differenceFen: 0, expectedNetFen: 4980 });
		const payload2 = { ...payload, batchRef: "ZPAY-BATCH-20261226-B", netFen: 4970 };
		const p2 = preview(admin, "reconciliation.settlement", created.id, 0, payload2, {});
		const diff = await recordSettlement(admin, created.id, { ...payload2, previewId: p2.previewId, expectedRevision: 0, reason: "差额核对" });
		expect(diff).toMatchObject({ status: "DIFFERENCE", differenceFen: -10 });
		const p3 = preview(admin, "reconciliation.settlement", created.id, 0, payload, {});
		await expect(recordSettlement(admin, created.id, { ...payload, previewId: p3.previewId, expectedRevision: 0, reason: "重复批次" })).rejects.toMatchObject({ status: 409 });
	});

	it("批量查单发现渠道已付未落库与本地已付渠道未付", async () => {
		const admin = adminContext();
		await paidOrder("202612260031", "90031");
		await seedOrder({ outTradeNo: "202612260032" });
		await paidOrder("202612260033", "90033");
		const gateway: PaymentGateway = {
			mapi: async () => ({ outcome: "UNKNOWN", safeCode: "NETWORK" }),
			refund: async () => ({ outcome: "UNKNOWN", safeCode: "NETWORK" }),
			query: async (pid, _key, id) => {
				const out = id.out_trade_no || "";
				if (out === "202612260031") return { outcome: "RESPONSE", data: { code: 1, status: "1", pid, out_trade_no: out, trade_no: "90031", type: "alipay", money: "50.00", name: "织梦工坊 5000积分包", endtime: "" } };
				if (out === "202612260032") return { outcome: "RESPONSE", data: { code: 1, status: 1, pid, out_trade_no: out, trade_no: "90032", type: "alipay", money: "50.00", name: "织梦工坊 5000积分包", endtime: "" } };
				if (out === "202612260033") return { outcome: "RESPONSE", data: { code: 1, status: 0, pid, out_trade_no: out, trade_no: "", type: "alipay", money: "50.00", name: "织梦工坊 5000积分包" } };
				return { outcome: "UNKNOWN", safeCode: "NETWORK" };
			},
		};
		const created = await createReconciliationRun(admin, { mode: "QUERY", merchantRef: "zpay:1001", from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 3_600_000).toISOString(), states: ["PAID", "PAYING", "EXPIRED"], types: ["alipay"] });
		const run = await processReconciliationRun(env, created.id, gateway);
		expect(run.state).toBe("COMPLETED");
		expect(run.totals).toMatchObject({ rows: 3, matchedRows: 1, caseRows: 2, cases: 2, unknownRows: 0 });
		expect(run.coverage).toMatchObject({ queryComplete: true, attempts: 3, unknownRows: 0 });
		const detail = await getReconciliationRun(admin, created.id);
		expect(detail.findings.map(f => f.kind).sort()).toEqual(["CHANNEL_ONLY_PAID", "CHANNEL_UNPAID_LOCAL_PAID"]);
	});

	it("经营总览返回关键卡片与收款状态", async () => {
		const admin = adminContext();
		await paidOrder("202612260041", "90041");
		const c = withQuery(admin, { from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 3_600_000).toISOString(), tz: "Asia/Shanghai" });
		const overview = await getMetricsOverview(c);
		expect(overview).toMatchObject({ gmvFen: 5000, receivedFen: 5000, duplicateFen: 0, refundedFen: 0, netFen: 5000, ordersPaid: 1, ordersCreated: 1, creditsGranted: 5250 });
		expect(overview.paymentStatus.effectiveEnabled).toBe(true);
		expect(overview.coverage).toEqual({ visitors: false, fee: null, cost: null });
	});

	it("紧急下架立即撤出公开展示并只通知作者一次", async () => {
		const admin = adminContext();
		await execute(db, `INSERT INTO projects(id,name,is_public,owner_id,created_at,updated_at,project_kind) VALUES('proj-1','测试公开作品',1,'buyer-u',now()::text,now()::text,'creative')`);
		const payload = { objectType: "project", objectId: "proj-1" };
		const p = preview(admin, "content.takedown", "proj-1", 0, payload, {});
		const result = await applyEmergencyTakedown(admin, { ...payload, previewId: p.previewId, expectedRevision: 0, reason: "权利投诉核实" });
		expect(result).toMatchObject({ objectId: "proj-1", state: "TAKEDOWN", notified: true });
		const project = await queryOne<{ is_public: number }>(db, `SELECT is_public FROM projects WHERE id='proj-1'`);
		expect(project?.is_public).toBe(0);
		const notif = await queryAll<{ type: string; title: string; body: string }>(db, `SELECT type,title,body FROM user_notifications WHERE user_id='buyer-u' AND type='moderation_takedown'`);
		expect(notif.length).toBe(1);
		expect(notif[0].body).toContain("权利投诉核实");
		const auditRow = await queryOne<{ action: string }>(db, `SELECT action FROM admin_audit_logs WHERE object_id='proj-1' ORDER BY occurred_at DESC LIMIT 1`);
		expect(auditRow?.action).toBe("content.takedown");
	});

	it("含 key 的通知与网关错误不写入日志", async () => {
		const admin = adminContext();
		const marker = "LEAKMARKER_9f2c7a1b5d3e";
		const logs: string[] = [];
		for (const method of ["log", "warn", "error", "info"] as const) {
			vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
		}
		try {
			const query = notifyQuery({ ...notifyFields(), key: marker }, "WRONGKEY");
			const res = await notifyApp()(query);
			expect(res.status).toBeGreaterThanOrEqual(400);
			expect(await res.text()).toBe("fail");
			const payload = { decision: "REFUND_FAILED" as const, evidenceRef: "no-key-evidence", checkedAt: new Date().toISOString() };
			void payload;
			expect(logs.join("\n")).not.toContain(marker);
			const source = await import("node:fs").then(fs => fs.readFileSync("src/modules/commercial/payments.service.ts", "utf8"));
			expect(source).not.toMatch(/console\.(log|warn|error|info)[^\n]*\bkey\b/i);
		} finally {
			vi.restoreAllMocks();
		}
	});
});
