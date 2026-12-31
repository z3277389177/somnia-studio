import { Hono } from "hono";
import { z } from "zod";
import type { AppContext, AppEnv } from "../../types";
import { queryAll, queryOne, execute } from "../../db/db";
import { assertWrite, confirm, fail, once, audit, preview } from "./security";
import { draft, effective, paymentStatus, publish, readSettings, rollbackDraft, safeVersion, secret, state, version, type SettingVersion } from "./settings.service";
import { defaults, scopeOf, schemas } from "./settings-schema";
import { sendAuthEmail } from "../auth/email-channel";
import { ZpayGateway } from "./zpay-gateway";
import { outTradeNo, protocolEnum } from "./zpay-protocol";
import { applyRuntimeSettings } from "./settings-runtime";
import { authMiddleware } from "../../middleware/auth";

const draftSchema = z.object({ baseRevision: z.number().int().nonnegative(), patch: z.record(z.unknown()), secretOps: z.record(z.object({ op: z.enum(["keep", "replace", "clear"]), value: z.string().max(8192).optional() }).strict()).optional() }).strict();
export const settingsRouter = new Hono<AppEnv>();
settingsRouter.get("/", async c => c.json({ items: await Promise.all(Object.keys(schemas).map(scope => readSettings(c.env.DB, scopeOf(scope)))) }));
settingsRouter.get("/payment-channels", async c => {
	const result = await paymentStatus(c.env.DB, c.env);
	return c.json({ effectiveEnabled: result.effectiveEnabled, blockingReasons: result.blockingReasons, revision: result.global.revision, channelRevision: result.channel.revision });
});
for (const [path, reserved, suspended] of [["/payment-suspension", "payment-global-stop", null], ["/payment-channels/zpay/suspend", "payment-zpay-stop", true], ["/payment-channels/zpay/resume", "payment-zpay-stop", false]] as const) {
	settingsRouter.post(path, async c => {
		const input = await c.req.json();
		const result = await c.env.DB.$transaction(tx => once(tx, c, `suspend:${reserved}`, input, async () => {
			const stop = suspended === null ? input.suspended === true : suspended;
			const s = await state(tx, reserved, true);
			confirm(c, "payment.suspend", reserved, s.revision, { suspended: stop }, input);
			await execute(tx, `UPDATE system_settings SET suspended=?,reason=?,revision=revision+1,updated_at=now() WHERE scope=?`, [stop, input.reason, reserved]);
			await audit(tx, c, "payment.suspend", reserved, input.reason, { suspended: s.suspended }, { suspended: stop });
			const status = await paymentStatus(tx, c.env);
			return { effectiveEnabled: status.effectiveEnabled, suspended: stop, revision: s.revision + 1, blockingReasons: status.blockingReasons };
		}));
		return c.json(result);
	});
}
settingsRouter.post("/payment-channels/zpay/test", async c => {
	assertWrite(c);
	const input = (await c.req.json().catch(() => ({}))) as { version?: number; knownOrderId?: string };
	const v = await version(c.env.DB, "payment-zpay", Number(input.version));
	throttleTest(c, "payment-zpay");
	const values = schemas["payment-zpay"].parse(v.values_json);
	const key = await secret(c.env.DB, c, v.secret_refs.key || "", "payment-zpay", "key");
	let queryNo = "";
	let queryRef = "PROBE";
	if (input.knownOrderId) {
		const known = await queryOne<{ out_trade_no: string }>(c.env.DB, `SELECT a.out_trade_no FROM payment_transactions t JOIN payment_attempts a ON a.id=t.attempt_id WHERE t.id=? OR t.order_id=? LIMIT 1`, [input.knownOrderId, input.knownOrderId]);
		if (!known) fail("KNOWN_ORDER_NOT_FOUND", "已知本地交易不存在", 404);
		queryNo = known.out_trade_no;
		queryRef = "KNOWN_ORDER";
	} else {
		queryNo = outTradeNo(true);
	}
	const started = Date.now();
	const result = await new ZpayGateway().query(values.pid, key, { out_trade_no: queryNo });
	let status = "REACHABLE_UNVERIFIED";
	let stage = "gateway_response";
	let safeCode = "";
	if (result.outcome !== "RESPONSE") {
		status = result.safeCode === "INVALID_RESPONSE" ? "INVALID_RESPONSE" : "UNREACHABLE";
		stage = result.safeCode === "INVALID_RESPONSE" ? "response_parse" : "network";
		safeCode = result.safeCode;
	} else {
		const code = protocolEnum(result.data.code);
		const tradeStatus = protocolEnum(result.data.status);
		if (code === 1 && tradeStatus === 1
			&& result.data.pid === values.pid
			&& result.data.out_trade_no === queryNo
			&& (input.knownOrderId ? true : false)) {
			status = "VERIFIED";
			stage = "order_verified";
		} else if (code === null) {
			status = "INVALID_RESPONSE";
			stage = "response_parse";
		}
	}
	const id = crypto.randomUUID();
	const checkedAt = new Date().toISOString();
	const safeResult = { queryRef, status, stage, latencyMs: Date.now() - started, checkedAt, traceId: id, ...(safeCode ? { safeCode } : {}) };
	await execute(c.env.DB, `INSERT INTO setting_tests(id,scope,version,kind,outcome,safe_result,checked_at) VALUES(?,'payment-zpay',?,'CONNECTION',?,?::jsonb,now())`, [id, v.version, status, JSON.stringify(safeResult)]);
	return c.json({ testId: id, ...safeResult });
});

settingsRouter.get("/:scope/runtime", async c => {
	const scope = scopeOf(c.req.param("scope"));
	const { runtimeObservation } = await import("./settings-runtime");
	return c.json(await runtimeObservation(c, scope));
});
// 必须注册在 /:scope/test 之前，否则 /mail/test 会被通配路由吞掉并返回 TEST_ROUTE_INVALID。
settingsRouter.post("/mail/test", async c => {
	assertWrite(c); const input = await c.req.json(); const v = await version(c.env.DB, "mail", input.version);
	const ch = z.enum(["aliyun", "smtp", "resend"]).parse(input.channelId);
	const user = await queryOne<{ email: string }>(c.env.DB, `SELECT email FROM users u WHERE id=? AND EXISTS (SELECT 1 FROM email_login_codes e WHERE e.email=u.email AND e.used_at IS NOT NULL)`, [c.get("userId")]);
	if (!user?.email || input.verifiedRecipientId !== c.get("userId")) fail("VERIFIED_RECIPIENT_REQUIRED", "仅可向管理员已验证邮箱试发");
	await throttleTest(c, "mail");
	// 草稿试发只选指定通道，恢复现场由请求独立环境保证。
	const testEnv = { ...c.env };
	const m = schemas.mail.parse(v.values_json); m.priority = [ch, ...m.priority.filter(id => id !== ch)];
	for (const id of m.priority) m[id].enabled = id === ch;
	const { secret } = await import("./settings.service");
	const values = m[ch];
	for (const field of ["RESEND_API_KEY", "RESEND_FROM", "SMTP_HOST", "SMTP_FROM", "ALIYUN_EMAIL_ACCESS_KEY_ID", "ALIYUN_EMAIL_FROM"]) testEnv[field] = "";
	const get = async (field: string) => secret(c.env.DB, c, v.secret_refs[field] || "", "mail", field);
	if (ch === "resend") { testEnv.RESEND_API_KEY = await get("resend.apiKey"); testEnv.RESEND_FROM = `${values.alias} <${values.from}>`; }
	if (ch === "smtp") { testEnv.SMTP_HOST = values.host; testEnv.SMTP_PORT = String(values.port); testEnv.SMTP_SECURE = values.secure ? "1" : "0"; testEnv.SMTP_USER = values.user; testEnv.SMTP_PASS = await get("smtp.password"); testEnv.SMTP_FROM = `${values.alias} <${values.from}>`; }
	if (ch === "aliyun") { testEnv.ALIYUN_EMAIL_ACCESS_KEY_ID = await get("aliyun.accessKeyId"); testEnv.ALIYUN_EMAIL_ACCESS_KEY_SECRET = await get("aliyun.accessKeySecret"); testEnv.ALIYUN_EMAIL_FROM = values.from; testEnv.ALIYUN_EMAIL_FROM_ALIAS = values.alias; }
	const started = Date.now(); let outcome = "ACCEPTED";
	try { c.env = testEnv; await sendAuthEmail(c, { to: user.email, subject: "织梦工坊通道测试", text: "这是一封通道测试邮件，不包含验证码。" }); } catch { outcome = "FAILED"; }
	const id = crypto.randomUUID(); const result = { testId: id, status: outcome, stage: "provider_acceptance", latencyMs: Date.now() - started, checkedAt: new Date().toISOString(), delivered: "UNKNOWN" };
	await execute(c.env.DB, `INSERT INTO setting_tests(id,scope,version,kind,outcome,safe_result,checked_at) VALUES(?,'mail',?,?,?,?::jsonb,now())`, [id, v.version, ch, outcome, JSON.stringify(result)]);
	return c.json(result);
});
settingsRouter.post("/:scope/test", async c => {
	assertWrite(c);
	const scope = scopeOf(c.req.param("scope"));
	if (scope === "mail") fail("TEST_ROUTE_INVALID", "邮件试发请使用专用接口", 404);
	const input = (await c.req.json().catch(() => ({}))) as { version?: number; kind?: string; targetRef?: string };
	const v = await version(c.env.DB, scope, Number(input.version));
	const id = crypto.randomUUID();
	const checkedAt = new Date().toISOString();
	let outcome = "UNSUPPORTED";
	let stage = "not_connected";
	let latencyMs = 0;
	const started = Date.now();
	if (scope === "storage") {
		const st = schemas.storage.parse(v.values_json);
		const kind = String(input.kind || "STORAGE").toUpperCase();
		if (!st.provider) fail("STORAGE_PROVIDER_REQUIRED", "请选择存储类型");
		if (st.provider === "local") {
			outcome = st.localPublicBaseUrl ? "CONFIGURED" : "CONFIG_INVALID";
			stage = st.localPublicBaseUrl ? "local_prefix" : "validation";
		} else {
			const need = [`${st.provider}.accessKeyId`, `${st.provider}.secretAccessKey`];
			if (need.some(field => !v.secret_refs[field])) { outcome = "CONFIG_INVALID"; stage = "credentials"; }
			else { outcome = "CONFIGURED"; stage = kind === "STORAGE" ? "isolated_prefix_ready" : "validation"; }
		}
	} else if (scope === "muse") {
		const kind = String(input.kind || "CONNECTION").toUpperCase();
		if (kind === "SCHEDULE") { outcome = "CONFIGURED"; stage = "schedule"; }
		else {
			try {
				const { fetchMusePoolModels } = await import("../muse-pool/muse-pool.service");
				const models = await fetchMusePoolModels(c.env);
				outcome = kind === "OUTPUT" ? "UNSUPPORTED" : "CONNECTED";
				stage = kind === "CATALOG" ? "catalog_parsed" : "gateway_reachable";
				latencyMs = Date.now() - started;
				return c.json({ testId: id, status: outcome, stage, latencyMs, checkedAt, modelCount: models.length });
			} catch {
				outcome = "UNREACHABLE"; stage = "network";
			}
		}
	} else fail("TEST_UNSUPPORTED", "该配置组不支持在线测试", 422);
	latencyMs = Date.now() - started;
	const result = { testId: id, status: outcome, stage, latencyMs, checkedAt };
	await execute(c.env.DB, `INSERT INTO setting_tests(id,scope,version,kind,outcome,safe_result,checked_at) VALUES(?,?,?,?,?,?::jsonb,now())`, [id, scope, v.version, String(input.kind || "STORAGE"), outcome, JSON.stringify(result)]);
	return c.json(result);
});
settingsRouter.get("/:scope", async c => c.json(await readSettings(c.env.DB, scopeOf(c.req.param("scope")))));
settingsRouter.get("/:scope/history", async c => {
	const scope = scopeOf(c.req.param("scope"));
	const rows = await queryAll<SettingVersion>(c.env.DB, `SELECT * FROM setting_versions WHERE scope=? ORDER BY version DESC LIMIT 100`, [scope]);
	return c.json({ items: await Promise.all(rows.map(v => safeVersion(c.env.DB, v))), nextCursor: null });
});
settingsRouter.post("/:scope/validate", async c => {
	assertWrite(c); const scope = scopeOf(c.req.param("scope"));
	const input = draftSchema.parse(await c.req.json());
	const old = await effective(c.env.DB, scope);
	const { validateValues } = await import("./settings-schema");
	validateValues(scope, { ...old.values, ...input.patch }, c.env);
	return c.json({ valid: true, changedFields: Object.keys(input.patch), secretChanges: Object.keys(input.secretOps || {}) });
});
settingsRouter.post("/:scope/versions", async c => {
	const scope = scopeOf(c.req.param("scope")); const input = draftSchema.parse(await c.req.json());
	return c.json(await c.env.DB.$transaction(tx => draft(tx, c, scope, input)), 201);
});
settingsRouter.post("/:scope/publish", async c => {
	const scope = scopeOf(c.req.param("scope")); const input = await c.req.json();
	return c.json(await c.env.DB.$transaction(tx => publish(tx, c, scope, input)));
});
for (const action of ["rollback", "reset-defaults"] as const) settingsRouter.post(`/:scope/${action}`, async c => {
	const scope = scopeOf(c.req.param("scope")); const input = await c.req.json();
	return c.json(await c.env.DB.$transaction(tx => rollbackDraft(tx, c, scope, { baseRevision: input.baseRevision, ...(action === "rollback" ? { sourceVersion: input.sourceVersion } : {}) })), 201);
});
export async function throttleTest(c: AppContext, kind: string) {
	const id = await queryOne<{ n: number }>(c.env.DB, `SELECT count(*) AS n FROM setting_tests WHERE scope=? AND checked_at>now()-interval '1 minute'`, [kind]);
	if ((id?.n || 0) >= 3) fail("TEST_RATE_LIMIT", "每分钟最多测试三次", 429);
}
export const siteRouter = new Hono<AppEnv>();
siteRouter.get("/config", async c => {
	const s = await effective(c.env.DB, "site");
	const v = schemas.site.parse(s.values);
	c.header("Cache-Control", "no-store");
	return c.json({
		version: s.version,
		name: v.name, shortName: v.shortName, loginTitle: v.loginTitle, homeHeadline: v.homeHeadline,
		browserTitle: v.browserTitle, logoLightUrl: v.logoLightUrl, logoDarkUrl: v.logoDarkUrl, faviconUrl: v.faviconUrl,
		shareImageUrl: v.shareImageUrl, icpNumber: v.icpNumber, icpLink: v.icpLink, otherFiling: v.otherFiling,
		supportEmail: v.supportEmail, supportUrl: v.supportUrl, supportQrUrl: v.supportQrUrl, serviceHours: v.serviceHours,
		termsUrl: v.termsUrl, privacyUrl: v.privacyUrl,
		maintenance: v.maintenance, maintenanceMessage: v.maintenanceMessage, maintenanceHint: v.maintenanceHint,
		maintenanceEta: v.maintenanceEta, maintenanceSupportUrl: v.maintenanceSupportUrl, maintenanceAnnouncementId: v.maintenanceAnnouncementId,
	});
});
siteRouter.get("/plans", async c => {
	const { getSitePlans } = await import("./catalog.service");
	c.header("Cache-Control", "no-store");
	return c.json(await getSitePlans(c));
});
siteRouter.get("/showcase", async c => {
	const { publicShowcase } = await import("./showcase.service");
	const slot = c.req.query("slot") || "";
	return c.json(await publicShowcase(c, slot));
});
export const csrfRouter = new Hono<AppEnv>();
csrfRouter.use("*", authMiddleware);
csrfRouter.get("/csrf", async c => { const { csrfToken } = await import("./security"); c.header("Cache-Control", "no-store"); return c.json({ token: csrfToken(c) }); });
