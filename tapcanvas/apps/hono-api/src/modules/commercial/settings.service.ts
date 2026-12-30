import type { AppContext } from "../../types";
import { execute, queryAll, queryOne, type SqlClient } from "../../db/db";
import { audit, canonical, confirm, fail, once, type Confirmation, type Tx } from "./security";
import { defaults, schemas, secretFields, validateValues, type Scope } from "./settings-schema";
import { environment, mask, seal, unseal, type Sealed } from "./secrets";

export type SettingVersion = { scope: Scope; version: number; base_revision: number; values_json: Record<string, unknown>; secret_refs: Record<string, string>; status: string };
export type SettingState = { scope: Scope; revision: number; active_version: number | null; suspended: boolean; reason: string | null };
type SecretRow = { id: string; scope: string; field: string; secret_version: number; key_id: string; nonce: Buffer; ciphertext: Buffer; tag: Buffer; mask: string; retired_at: Date | null };
export type SecretOp = { op: "keep" | "replace" | "clear"; value?: string };

export async function state(db: SqlClient, scope: Scope | "payment-global-stop" | "payment-zpay-stop", lock = false): Promise<SettingState> {
	if (lock) await execute(db, `INSERT INTO system_settings(scope) VALUES(?) ON CONFLICT DO NOTHING`, [scope]);
	return await queryOne<SettingState>(db, `SELECT * FROM system_settings WHERE scope=?${lock ? " FOR UPDATE" : ""}`, [scope]) || { scope: scope as Scope, revision: 0, active_version: null, suspended: false, reason: null };
}
export async function version(db: SqlClient, scope: Scope, number: number): Promise<SettingVersion> {
	const v = await queryOne<SettingVersion>(db, `SELECT * FROM setting_versions WHERE scope=? AND version=?`, [scope, number]);
	if (!v) fail("VERSION_NOT_FOUND", "配置版本不存在", 404);
	return v;
}
export async function effective(db: SqlClient, scope: Scope) {
	const s = await state(db, scope);
	const v = s.active_version === null ? null : await version(db, scope, s.active_version);
	return { ...s, version: v?.version || 0, values: v?.values_json || defaults(scope), refs: v?.secret_refs || {}, source: v ? "DATABASE" : "DEFAULT" };
}
export type EffectiveSetting = Awaited<ReturnType<typeof effective>>;

/** 一次请求/worker 快照读取多组生效配置：两条查询取全部状态与当前版本，避免逐组往返。 */
export async function effectiveMany(db: SqlClient, scopes: readonly Scope[]): Promise<Record<string, EffectiveSetting>> {
	if (!scopes.length) return {};
	const scopePlaceholders = scopes.map(() => "?").join(",");
	const states = await queryAll<SettingState>(db, `SELECT * FROM system_settings WHERE scope IN (${scopePlaceholders})`, [...scopes]);
	const stateByScope = new Map(states.map(row => [row.scope, row]));
	const activeScopes = states.filter(row => row.active_version !== null).map(row => row.scope);
	const versions = activeScopes.length
		? await queryAll<SettingVersion>(db, `SELECT v.* FROM setting_versions v JOIN system_settings s ON s.scope=v.scope AND s.active_version=v.version WHERE v.scope IN (${activeScopes.map(() => "?").join(",")})`, activeScopes)
		: [];
	const versionByScope = new Map(versions.map(row => [row.scope, row]));
	return Object.fromEntries(scopes.map(scope => {
		const s = stateByScope.get(scope) || { scope, revision: 0, active_version: null, suspended: false, reason: null };
		const v = versionByScope.get(scope) || null;
		return [scope, { ...s, version: v?.version || 0, values: v?.values_json || defaults(scope), refs: v?.secret_refs || {}, source: v ? "DATABASE" : "DEFAULT" }];
	}));
}
export async function secret(db: SqlClient, c: Pick<AppContext, "env">, id: string, scope: Scope, field: string): Promise<string> {
	const rows = await db.$queryRawUnsafe<SecretRow[]>(`SELECT * FROM setting_secrets WHERE id=$1 AND scope=$2 AND field=$3 AND retired_at IS NULL`, id, scope, field);
	const row = rows[0];
	if (!row) fail("SECRET_RETIRED", "凭据未配置或已吊销", 503);
	const b64 = (value: Buffer | Uint8Array) => Buffer.from(value).toString("base64");
	return unseal(c.env, { keyId: row.key_id, nonce: b64(row.nonce), ciphertext: b64(row.ciphertext), tag: b64(row.tag) }, `${scope}:${field}:${id}:${row.secret_version}`);
}
export async function safeVersion(db: SqlClient, v: SettingVersion) {
	const secrets: Record<string, { configured: boolean; mask?: string; updatedAt?: unknown }> = {};
	for (const field of secretFields[v.scope]) {
		const row = v.secret_refs[field] ? await queryOne<{ mask: string; created_at: unknown; retired_at: unknown }>(db, `SELECT mask,created_at,retired_at FROM setting_secrets WHERE id=?`, [v.secret_refs[field]]) : null;
		secrets[field] = row && !row.retired_at ? { configured: true, mask: row.mask, updatedAt: row.created_at } : { configured: false };
	}
	const values = { ...v.values_json };
	if (v.scope === "payment-zpay" && values.pid) values.pid = mask(String(values.pid));
	return { scope: v.scope, version: v.version, status: v.status, values, secrets };
}
export async function readSettings(db: SqlClient, scope: Scope) {
	const s = await state(db, scope);
	return { revision: s.revision, ...(s.active_version === null ? { scope, version: 0, values: defaults(scope), secrets: {}, source: "DEFAULT" } : { ...await safeVersion(db, await version(db, scope, s.active_version)), source: "DATABASE" }), observedVersions: { database: s.active_version } };
}
export type DraftInput = { baseRevision: number; patch: Record<string, unknown>; secretOps?: Record<string, SecretOp> };
export async function draft(tx: Tx, c: AppContext, scope: Scope, input: DraftInput) {
	return once(tx, c, `settings:${scope}:draft`, input, async () => {
		const current = await state(tx, scope, true);
		if (current.revision !== input.baseRevision) fail("REVISION_CONFLICT", "配置已更新，请刷新", 409);
		const old = await effective(tx, scope);
		const values = validateValues(scope, { ...old.values, ...input.patch }, c.env);
		const refs = { ...old.refs };
		if (scope === "payment-zpay" && old.values.pid && values.pid !== old.values.pid && input.secretOps?.key?.op !== "replace") fail("MERCHANT_KEY_REBIND", "更换商户必须同时配置对应密钥");
		const next = (await queryOne<{ n: number }>(tx, `SELECT COALESCE(MAX(version),0)+1 AS n FROM setting_versions WHERE scope=?`, [scope]))!.n;
		for (const [field, op] of Object.entries(input.secretOps || {})) {
			if (!secretFields[scope].includes(field) || !["keep", "replace", "clear"].includes(op.op)) fail("SECRET_FIELD_INVALID", "敏感字段操作无效");
			// 已发布版本仍可引用的凭据不可在线清除；吊销由部署流程负责。
			if (op.op === "clear") fail("SECRET_CLEAR_REFERENCED", "请先停用依赖并通过部署恢复流程清除引用", 409);
			if (op.op === "keep" || !op.value?.trim()) continue;
			if (op.value.includes("****") || op.value === "已配置") fail("SECRET_MASK_REJECTED", "不能把掩码作为密钥保存");
			const id = crypto.randomUUID();
			const sealed = seal(c.env, op.value, `${scope}:${field}:${id}:${next}`);
			await tx.$executeRawUnsafe(`INSERT INTO setting_secrets(id,scope,field,secret_version,key_id,algorithm,nonce,ciphertext,tag,mask) VALUES($1,$2,$3,$4,$5,'AES-256-GCM',$6,$7,$8,$9)`, id, scope, field, next, sealed.keyId, Buffer.from(sealed.nonce, "base64"), Buffer.from(sealed.ciphertext, "base64"), Buffer.from(sealed.tag, "base64"), mask(op.value));
			refs[field] = id;
		}
		await execute(tx, `INSERT INTO setting_versions(scope,version,base_revision,schema_version,values_json,secret_refs,status,reason) VALUES(?,?,?,1,?::jsonb,?::jsonb,'DRAFT','管理员草稿')`, [scope, next, current.revision, canonical(values), canonical(refs)]);
		return { version: next, revision: current.revision, validation: "VALID" };
	});
}
export async function publish(tx: Tx, c: AppContext, scope: Scope, input: Confirmation & { version: number; testId?: string }) {
	return once(tx, c, `settings:${scope}:publish`, input, async () => {
		const s = await state(tx, scope, true); const v = await version(tx, scope, input.version);
		confirm(c, "settings.publish", scope, s.revision, { version: input.version }, input);
		if (v.base_revision !== s.revision || v.status !== "DRAFT") fail("VERSION_STALE", "草稿已过期", 409);
		validateValues(scope, v.values_json, c.env);
		for (const [field, id] of Object.entries(v.secret_refs)) await secret(tx, c, id, scope, field);
		if (scope === "payment-zpay" && v.values_json.enabled) {
			if (!v.secret_refs.key) fail("KEY_REQUIRED", "支付密钥未配置");
			const test = await queryOne(tx, `SELECT id FROM setting_tests WHERE id=? AND scope=? AND version=? AND outcome='VERIFIED' AND checked_at>now()-interval '30 minutes'`, [input.testId || "", scope, v.version]);
			if (!test) fail("PAYMENT_NOT_VERIFIED", "商户凭据尚未验证", 409);
		}
		if (scope === "mail" || scope === "auth") {
			const auth = scope === "auth" ? v.values_json : (await effective(tx, "auth")).values;
			const mail = scope === "mail" ? v : await effective(tx, "mail").then(e => ({ values_json: e.values, secret_refs: e.refs }));
			const m = schemas.mail.parse(mail.values_json);
			const available = m.priority.some(ch => m[ch].enabled && (ch === "smtp" ? !!mail.secret_refs["smtp.password"] : ch === "resend" ? !!mail.secret_refs["resend.apiKey"] : !!mail.secret_refs["aliyun.accessKeyId"] && !!mail.secret_refs["aliyun.accessKeySecret"]));
			const a = schemas.auth.parse(auth);
			if ((a.registrationEnabled || a.emailLoginEnabled || a.passwordResetEnabled) && !available) fail("MAIL_DEPENDENCY", "认证能力需要已启用的验证邮件通道", 409);
			if (scope === "mail" && m.priority.some(ch => m[ch].enabled)) {
				for (const ch of m.priority.filter(ch => m[ch].enabled)) {
					const test = await queryOne(tx, `SELECT id FROM setting_tests WHERE scope='mail' AND version=? AND kind=? AND outcome='ACCEPTED' AND checked_at>now()-interval '30 minutes'`, [v.version, ch]);
					if (!test) fail("MAIL_TEST_REQUIRED", "每个启用邮件通道须先独立试发", 409);
				}
			}
		}
		if (scope === "storage") {
			const st = schemas.storage.parse(v.values_json);
			if (st.provider !== "local") {
				const need = [`${st.provider}.accessKeyId`, `${st.provider}.secretAccessKey`];
				if (need.some(field => !v.secret_refs[field])) fail("STORAGE_SECRET_REQUIRED", "对象存储凭据未配置", 409);
				for (const field of need) await secret(tx, c, v.secret_refs[field], scope, field);
			}
		}
		await execute(tx, `UPDATE setting_versions SET status='PUBLISHED',published_at=now(),reason=? WHERE scope=? AND version=?`, [input.reason, scope, v.version]);
		await execute(tx, `UPDATE system_settings SET active_version=?,revision=revision+1,updated_at=now() WHERE scope=?`, [v.version, scope]);
		await audit(tx, c, "settings.publish", scope, input.reason, { version: s.active_version }, { version: v.version, secrets: Object.keys(v.secret_refs).map(field => ({ field, state: "已配置" })) });
		return { activeVersion: v.version, revision: s.revision + 1, syncState: "DATABASE_LIVE", appliedAt: new Date().toISOString() };
	});
}
export async function rollbackDraft(tx: Tx, c: AppContext, scope: Scope, input: { baseRevision: number; sourceVersion?: number }) {
	const source = input.sourceVersion ? await version(tx, scope, input.sourceVersion) : null;
	if (source) for (const [field, id] of Object.entries(source.secret_refs)) await secret(tx, c, id, scope, field);
	const result = await draft(tx, c, scope, { baseRevision: input.baseRevision, patch: source?.values_json || defaults(scope) });
	// 回滚使用历史引用而非重新复制密钥；停收 scope 永不进入此流程。
	if (source) await execute(tx, `UPDATE setting_versions SET secret_refs=?::jsonb WHERE scope=? AND version=? AND status='DRAFT'`, [canonical(source.secret_refs), scope, result.version]);
	return result;
}
export function merchantRef(pid: string): string { return `zpay:${pid}`; }
export async function paymentStatus(db: SqlClient, env: Record<string, unknown>, lock = false) {
	// 所有建单与签出以相同顺序锁定，停收不依赖实例缓存。
	const global = await state(db, "payment-global-stop", lock); const channel = await state(db, "payment-zpay-stop", lock);
	if (lock) await state(db, "payment-zpay", true);
	const cfg = await effective(db, "payment-zpay"); const site = await effective(db, "site");
	const admins = await queryOne<{ n: number }>(db, `SELECT count(*) n FROM users WHERE role='admin' AND disabled=0 AND guest=0 AND deleted_at IS NULL`);
	const reasons = [admins?.n !== 1 && "ADMIN_IDENTITY_UNVERIFIED", !cfg.values.enabled && "CHANNEL_DISABLED", (!cfg.values.pid || !cfg.refs.key) && "CHANNEL_CREDENTIALS_MISSING", global.suspended && "GLOBAL_SUSPENDED", channel.suspended && "CHANNEL_SUSPENDED", site.values.maintenance && "MAINTENANCE"].filter(Boolean) as string[];
	return { effectiveEnabled: reasons.length === 0, blockingReasons: reasons, global, channel, cfg, environment: environment(env) };
}
