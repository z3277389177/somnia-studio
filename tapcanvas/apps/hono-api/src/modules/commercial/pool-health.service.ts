import type { AppContext } from "../../types";
import { execute, queryAll, queryOne } from "../../db/db";
import { tracedFetch } from "../../outbound-trace";
import { audit, confirm, fail, once, type Confirmation } from "./security";
import { effective } from "./settings.service";
import { schemas } from "./settings-schema";
import { environment } from "./secrets";

export type ProbeLayer = "connection" | "account" | "output";
export type OutputObservation = {
	httpStatus?: number;
	assignedWorkspace?: boolean;
	streamText?: string;
	errorCode?: string;
	timedOut?: boolean;
	artifactReadable?: boolean;
	decodeOk?: boolean;
	quotaExhausted?: boolean;
};

export type ProbeClassification = { layer: ProbeLayer; status: string; healthy: boolean; isolatable: boolean; errorCode: string | null };

/** 会话返回 200 但未分配工作区或空流都不能算健康。 */
export function classifyObservation(obs: OutputObservation): ProbeClassification {
	if (obs.timedOut) return { layer: "output", status: "TIMEOUT", healthy: false, isolatable: false, errorCode: "TIMEOUT" };
	if (obs.httpStatus === 401 || obs.httpStatus === 403) return { layer: "connection", status: "AUTH_REJECTED", healthy: false, isolatable: false, errorCode: "AUTH_REJECTED" };
	if (obs.httpStatus === 200 && obs.assignedWorkspace === false) return { layer: "account", status: "WORKSPACE_UNASSIGNED", healthy: false, isolatable: true, errorCode: "WORKSPACE_UNASSIGNED" };
	if (obs.quotaExhausted) return { layer: "account", status: "QUOTA_EXHAUSTED", healthy: false, isolatable: true, errorCode: "QUOTA_EXHAUSTED" };
	if (obs.errorCode) return { layer: "output", status: "ERROR", healthy: false, isolatable: false, errorCode: obs.errorCode };
	if (obs.httpStatus !== undefined && (obs.httpStatus < 200 || obs.httpStatus >= 300)) return { layer: "connection", status: "UNREACHABLE", healthy: false, isolatable: false, errorCode: `HTTP_${obs.httpStatus}` };
	if (obs.decodeOk === false || obs.artifactReadable === false) return { layer: "output", status: "BAD_MEDIA", healthy: false, isolatable: false, errorCode: "BAD_MEDIA" };
	if (!obs.streamText || !obs.streamText.trim()) return { layer: "output", status: "EMPTY_OUTPUT", healthy: false, isolatable: false, errorCode: "EMPTY_OUTPUT" };
	return { layer: "output", status: "SUCCESS", healthy: true, isolatable: false, errorCode: null };
}

export type ProbeSample = { status: string; checked_at: string };

export function evaluateProbeWindow(samples: ProbeSample[], thresholds: { failureThreshold: number; minSamples: number; failureRateWindowSeconds: number; failureRateThresholdPercent: number }, nowMs: number): { alert: boolean; reasons: string[]; consecutiveFailures: number; failureRate: number; windowSampleCount: number } {
	const ordered = [...samples].sort((a, b) => Date.parse(a.checked_at) - Date.parse(b.checked_at));
	let consecutiveFailures = 0;
	for (let i = ordered.length - 1; i >= 0; i -= 1) {
		if (ordered[i].status === "SUCCESS") break;
		consecutiveFailures += 1;
	}
	const windowStart = nowMs - thresholds.failureRateWindowSeconds * 1000;
	const windowSamples = ordered.filter(s => Date.parse(s.checked_at) >= windowStart);
	const failures = windowSamples.filter(s => s.status !== "SUCCESS").length;
	const failureRate = windowSamples.length ? failures / windowSamples.length : 0;
	const reasons: string[] = [];
	if (consecutiveFailures >= thresholds.failureThreshold) reasons.push("CONSECUTIVE_FAILURES");
	if (windowSamples.length >= thresholds.minSamples && failureRate >= thresholds.failureRateThresholdPercent / 100) reasons.push("FAILURE_RATE_EXCEEDED");
	return { alert: reasons.length > 0, reasons, consecutiveFailures, failureRate: Math.round(failureRate * 10000) / 10000, windowSampleCount: windowSamples.length };
}

export function incidentFingerprint(input: { node: string; capability: string; modelKey: string; errorCode: string | null }): string {
	return [input.node || "default", input.capability || "output", input.modelKey || "any", input.errorCode || "UNKNOWN"].join(":").toLowerCase();
}

export function recoveryAfterSuccesses(consecutiveSuccesses: number, recoveryThreshold: number): boolean {
	return consecutiveSuccesses >= Math.max(1, recoveryThreshold);
}

export function shouldIsolate(classification: ProbeClassification): boolean {
	return classification.isolatable;
}

async function poolSettings(c: AppContext) {
	const s = await effective(c.env.DB, "muse");
	return schemas.muse.parse(s.values);
}

async function recordProbe(c: AppContext, input: { kind: string; status: string; nodeRef: string; accountRef: string | null; modelKey: string; errorCode: string | null; durationMs: number }) {
	const id = crypto.randomUUID();
	const traceId = c.req.header("X-Trace-ID") || crypto.randomUUID();
	const now = new Date().toISOString();
	await execute(c.env.DB, `INSERT INTO pool_probes(id,node_ref,account_ref,model_key,kind,status,duration_ms,trace_id,error_code,checked_at) VALUES(?,?,?,?,?,?,?,?,?,?::timestamptz)`, [id, input.nodeRef, input.accountRef, input.modelKey || "any", input.kind, input.status, input.durationMs, traceId, input.errorCode, now]);
	return { id, traceId, checkedAt: now };
}

async function upsertIncident(c: AppContext, fingerprint: string, errorCode: string | null, isolate: boolean) {
	const nowIso = new Date().toISOString();
	const existing = await queryOne<{ id: string; state: string; muted_until: string | null }>(c.env.DB, `SELECT id,state,muted_until FROM pool_incidents WHERE fingerprint=? AND state<>'RESOLVED'`, [fingerprint]);
	if (existing) {
		if (existing.muted_until && Date.parse(existing.muted_until) > Date.now()) return { id: existing.id, muted: true };
		await execute(c.env.DB, `UPDATE pool_incidents SET last_seen_at=?::timestamptz,state=CASE WHEN state='RESOLVED' THEN 'OPEN' ELSE state END WHERE id=?`, [nowIso, existing.id]);
		if (isolate && existing.state === "OPEN") await execute(c.env.DB, `UPDATE pool_incidents SET state='ISOLATED',revision=revision+1 WHERE id=?`, [existing.id]);
		return { id: existing.id, muted: false };
	}
	const id = crypto.randomUUID();
	await execute(c.env.DB, `INSERT INTO pool_incidents(id,fingerprint,state,first_seen_at,last_seen_at,revision) VALUES(?,?,?,?::timestamptz,?::timestamptz,1)`, [id, fingerprint, isolate ? "ISOLATED" : "OPEN", nowIso, nowIso]);
	return { id, muted: false };
}

function resolvePoolNode(c: AppContext) {
	const baseUrl = String(c.env.MUSE2API_BASE_URL || "").trim();
	const apiKey = String(c.env.MUSE2API_API_KEY || "").trim();
	if (!baseUrl || !apiKey) return null;
	return { baseUrl: new URL(baseUrl), apiKey, nodeRef: baseUrl };
}

async function museAdmin(c: AppContext, path: string, timeoutMs = 15_000) {
	const node = resolvePoolNode(c);
	if (!node) fail("MUSE_POOL_NOT_CONFIGURED", "号池未配置", 503);
	const { requestMusePool } = await import("../muse-pool/muse-pool.service");
	return await requestMusePool(node as never, { method: "GET", path, timeoutMs });
}

export async function runPoolProbe(c: AppContext, raw: Record<string, unknown>) {
	const kind = String(raw.kind || "CONNECTION").toUpperCase();
	if (!["CONNECTION", "CATALOG", "ACCOUNT", "OUTPUT"].includes(kind)) fail("PROBE_KIND_INVALID", "探测类型无效");
	const modelKey = String(raw.modelKey || "muse-spark");
	const capability = String(raw.capability || (modelKey.includes("video") ? "video" : modelKey.includes("image") ? "image" : "chat"));
	const settings = await poolSettings(c);
	const node = resolvePoolNode(c);
	const nodeRef = String(raw.nodeRef || node?.nodeRef || "unconfigured");
	const accountRef = raw.accountRef ? String(raw.accountRef).slice(0, 120) : null;
	const started = Date.now();
	let status = "UNREACHABLE"; let errorCode: string | null = null; let classification: ProbeClassification = { layer: "connection", status: "UNREACHABLE", healthy: false, isolatable: false, errorCode: "UNREACHABLE" };
	if (!node) {
		status = "NOT_CONFIGURED"; errorCode = "NOT_CONFIGURED";
	} else if (kind === "CONNECTION") {
		try {
			const payload = await museAdmin(c, "/status") as Record<string, unknown>;
			status = "CONNECTED"; errorCode = null;
			classification = { layer: "connection", status, healthy: true, isolatable: false, errorCode: null };
			void payload;
		} catch (err) {
			const code = err instanceof Error && "code" in err ? String((err as { code?: unknown }).code) : "NETWORK";
			status = code.includes("auth") ? "AUTH_REJECTED" : "UNREACHABLE"; errorCode = status;
			classification = { layer: "connection", status, healthy: false, isolatable: false, errorCode: status };
		}
	} else if (kind === "CATALOG") {
		try {
			const { fetchMusePoolModels } = await import("../muse-pool/muse-pool.service");
			const models = await fetchMusePoolModels(c.env);
			status = models.length > 0 ? "CATALOG_OK" : "CATALOG_EMPTY"; errorCode = status === "CATALOG_EMPTY" ? "CATALOG_EMPTY" : null;
			classification = { layer: "connection", status, healthy: models.length > 0, isolatable: false, errorCode };
		} catch {
			status = "UNREACHABLE"; errorCode = "CATALOG_FAILED";
			classification = { layer: "connection", status, healthy: false, isolatable: false, errorCode };
		}
	} else if (kind === "ACCOUNT") {
		try {
			const payload = await museAdmin(c, "/accounts") as Record<string, unknown>;
			const rows = Array.isArray(payload.accounts) ? payload.accounts as Array<Record<string, unknown>> : Array.isArray(payload) ? payload as Array<Record<string, unknown>> : [];
			const target = accountRef ? rows.find(a => String(a.id || a.account_id || "") === accountRef) : rows[0];
			const assigned = target ? target.workspace_assigned !== false && String(target.workspace_status || target.workspace || "").toLowerCase() !== "unassigned" && !/未分配/.test(String(target.workspace_status || "")) : false;
			const sessionOk = target ? target.session_ok !== false && target.enabled !== false && target.status !== "disabled" : false;
			if (!target) { status = "ACCOUNT_NOT_FOUND"; errorCode = status; }
			else if (!sessionOk) { status = "ACCOUNT_UNREACHABLE"; errorCode = status; }
			else if (!assigned) { status = "WORKSPACE_UNASSIGNED"; errorCode = status; }
			else { status = "ACCOUNT_HEALTHY"; errorCode = null; }
			classification = { layer: "account", status, healthy: status === "ACCOUNT_HEALTHY", isolatable: ["WORKSPACE_UNASSIGNED", "ACCOUNT_UNREACHABLE"].includes(status), errorCode };
		} catch {
			status = "ACCOUNT_UNREACHABLE"; errorCode = status;
			classification = { layer: "account", status, healthy: false, isolatable: false, errorCode };
		}
	} else {
		const used = await queryOne<{ n: number }>(c.env.DB, `SELECT count(*)::int AS n FROM pool_probes WHERE kind='OUTPUT' AND checked_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'`);
		if ((used?.n || 0) >= settings.dailyProbeBudget) fail("PROBE_BUDGET_EXHAUSTED", "今日探测预算已用完", 429);
		try {
			const relayBase = node.baseUrl.toString().replace(/\/+$/, "");
			const response = await tracedFetch("muse2api", `${relayBase}/v1/chat/completions`, {
				method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${node.apiKey}` },
				body: JSON.stringify({ model: modelKey, stream: true, messages: [{ role: "user", content: "仅回复 OK，用于服务探活。" }] }),
				signal: AbortSignal.timeout(Math.min(settings.browserTimeoutSeconds, 60) * 1000),
			});
			const text = await response.text();
			const streamText = text.split("\n").filter(line => line.startsWith("data:")).map(line => { try { const parsed = JSON.parse(line.slice(5).trim()) as { choices?: Array<{ delta?: { content?: string } }> }; return parsed.choices?.[0]?.delta?.content || ""; } catch { return ""; } }).join("").trim();
			const workspaceUnassigned = /workspace|工作区|unassigned|not assigned/i.test(text) && !streamText;
			classification = classifyObservation({ httpStatus: response.status, assignedWorkspace: workspaceUnassigned ? false : undefined, streamText, errorCode: response.ok ? undefined : `HTTP_${response.status}` });
			status = classification.status; errorCode = classification.errorCode;
		} catch (err) {
			const aborted = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
			classification = classifyObservation({ timedOut: aborted, errorCode: aborted ? undefined : "NETWORK" });
			status = classification.status; errorCode = classification.errorCode;
		}
	}
	const durationMs = Date.now() - started;
	const record = await recordProbe(c, { kind, status, nodeRef, accountRef, modelKey, errorCode, durationMs });
	const recent = await queryAll<ProbeSample>(c.env.DB, `SELECT status,checked_at FROM pool_probes WHERE node_ref=? AND model_key=? AND kind=? ORDER BY checked_at DESC LIMIT 200`, [nodeRef, modelKey, kind]);
	const evaluation = evaluateProbeWindow(recent, { failureThreshold: settings.failureThreshold, minSamples: settings.minSamples, failureRateWindowSeconds: settings.failureRateWindowSeconds, failureRateThresholdPercent: settings.failureRateThresholdPercent }, Date.now());
	let incident: { id: string; muted: boolean } | null = null;
	if (evaluation.alert || !classification.healthy) {
		const fp = incidentFingerprint({ node: nodeRef, capability, modelKey, errorCode: errorCode || status });
		incident = await upsertIncident(c, fp, errorCode, shouldIsolate(classification));
	}
	return { probeId: record.id, traceId: record.traceId, status, layer: classification.layer, healthy: classification.healthy, errorCode, durationMs, evaluation, incident };
}

export async function poolHealth(c: AppContext) {
	const settings = await poolSettings(c);
	const node = resolvePoolNode(c);
	const nodeRef = node?.nodeRef || "unconfigured";
	const latest = await queryAll<{ id: string; kind: string; status: string; model_key: string; account_ref: string | null; error_code: string | null; duration_ms: number | null; checked_at: string }>(c.env.DB, `SELECT DISTINCT ON (kind,model_key) id,kind,status,model_key,account_ref,error_code,duration_ms,checked_at FROM pool_probes WHERE node_ref=? ORDER BY kind,model_key,checked_at DESC`, [nodeRef]);
	const incidents = await queryAll<{ id: string; fingerprint: string; state: string; first_seen_at: string; last_seen_at: string; muted_until: string | null; revision: number }>(c.env.DB, `SELECT * FROM pool_incidents WHERE state<>'RESOLVED' ORDER BY last_seen_at DESC LIMIT 100`);
	const isolatedAccounts = new Set(incidents.filter(i => i.state === "ISOLATED" && i.fingerprint.includes("workspace_unassigned")).map(i => i.fingerprint));
	let accounts: Array<Record<string, unknown>> = [];
	let accountsError: string | null = null;
	try {
		const payload = await museAdmin(c, "/accounts") as Record<string, unknown>;
		const rows = Array.isArray(payload.accounts) ? payload.accounts as Array<Record<string, unknown>> : Array.isArray(payload) ? payload as Array<Record<string, unknown>> : [];
		accounts = rows.map(a => ({
			id: String(a.id || a.account_id || ""), enabled: a.enabled !== false, sessionOk: a.session_ok !== false,
			workspaceAssigned: a.workspace_assigned !== false && String(a.workspace_status || "").toLowerCase() !== "unassigned",
			isolated: isolatedAccounts.has(String(a.id || a.account_id || "")),
		}));
	} catch { accountsError = "POOL_UNAVAILABLE"; }
	const availableAccounts = accounts.filter(a => a.enabled && a.sessionOk && a.workspaceAssigned && !a.isolated).length;
	const connection = latest.find(p => p.kind === "CONNECTION") || null;
	const catalog = latest.find(p => p.kind === "CATALOG") || null;
	const outputs = latest.filter(p => p.kind === "OUTPUT");
	return {
		nodeRef, configured: Boolean(node), thresholds: settings, connection, catalog, accounts, availableAccounts, accountsError,
		outputs, outputLayer: { lastSuccessAt: latest.filter(p => p.status === "SUCCESS").map(p => p.checked_at).sort().at(-1) || null, probes: outputs },
		incidents: incidents.map(i => ({ id: i.id, fingerprint: i.fingerprint, state: i.state, firstSeenAt: i.first_seen_at, lastSeenAt: i.last_seen_at, mutedUntil: i.muted_until, revision: i.revision, muted: Boolean(i.muted_until && Date.parse(i.muted_until) > Date.now()) })),
	};
}

export async function listIncidents(c: AppContext, state?: string) {
	const rows = await queryAll<{ id: string; fingerprint: string; state: string; first_seen_at: string; last_seen_at: string; muted_until: string | null; revision: number }>(c.env.DB, `SELECT * FROM pool_incidents ${state ? "WHERE state=?" : ""} ORDER BY last_seen_at DESC LIMIT 100`, state ? [state] : []);
	return rows.map(i => ({ id: i.id, fingerprint: i.fingerprint, state: i.state, firstSeenAt: i.first_seen_at, lastSeenAt: i.last_seen_at, mutedUntil: i.muted_until, revision: i.revision, muted: Boolean(i.muted_until && Date.parse(i.muted_until) > Date.now()) }));
}

export async function incidentAction(c: AppContext, id: string, raw: Record<string, unknown>, confirmation: Confirmation) {
	return c.env.DB.$transaction(async tx => once(tx, c, `incident.action:${id}`, raw, async () => {
		const row = await queryOne<{ id: string; fingerprint: string; state: string; revision: number; muted_until: string | null }>(tx, `SELECT * FROM pool_incidents WHERE id=? FOR UPDATE`, [id]);
		if (!row) fail("INCIDENT_NOT_FOUND", "告警不存在", 404);
		const action = String(raw.action || "");
		if (!["ISOLATE", "RETEST", "MUTE", "RESTORE"].includes(action)) fail("INCIDENT_ACTION_INVALID", "告警动作无效");
		if (Number(raw.expectedRevision ?? row.revision) !== Number(row.revision)) fail("INCIDENT_VERSION_CONFLICT", "告警版本已变化", 409);
		if (action === "RETEST") {
			confirm(c, "incident.action", id, Number(row.revision), { action, until: raw.until || null }, confirmation);
			const modelPart = row.fingerprint.split(":")[2] || "muse-spark";
			await audit(tx, c, "incident.retest", id, confirmation.reason, { state: row.state }, { retestRequested: true });
			return { id, state: row.state, retestRequested: true, modelKey: modelPart };
		}
		confirm(c, "incident.action", id, Number(row.revision), { action, until: raw.until || null }, confirmation);
		if (action === "ISOLATE") {
			await execute(tx, `UPDATE pool_incidents SET state='ISOLATED',revision=revision+1 WHERE id=?`, [id]);
			await audit(tx, c, "incident.isolate", id, confirmation.reason, { state: row.state }, { state: "ISOLATED" });
			return { id, state: "ISOLATED", revision: Number(row.revision) + 1 };
		}
		if (action === "MUTE") {
			const until = raw.until ? new Date(String(raw.until)) : new Date(Date.now() + 900_000);
			if (!Number.isFinite(until.getTime())) fail("UNTIL_INVALID", "静默截止时间无效");
			await execute(tx, `UPDATE pool_incidents SET muted_until=?::timestamptz,revision=revision+1 WHERE id=?`, [until.toISOString(), id]);
			await audit(tx, c, "incident.mute", id, confirmation.reason, { mutedUntil: row.muted_until }, { mutedUntil: until.toISOString() });
			return { id, state: row.state, mutedUntil: until.toISOString(), revision: Number(row.revision) + 1 };
		}
		await execute(tx, `UPDATE pool_incidents SET state='RESOLVED',muted_until=NULL,revision=revision+1 WHERE id=?`, [id]);
		await audit(tx, c, "incident.restore", id, confirmation.reason, { state: row.state }, { state: "RESOLVED" });
		return { id, state: "RESOLVED", revision: Number(row.revision) + 1 };
	}));
}

export async function taskCosts(c: AppContext, query: { from?: string; to?: string; modelKey?: string; taskKind?: string }) {
	const from = query.from || new Date(Date.now() - 7 * 86400_000).toISOString();
	const to = query.to || new Date().toISOString();
	if (!Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || Date.parse(from) >= Date.parse(to)) fail("TIME_RANGE_INVALID", "时间范围无效");
	const attempts = await queryAll<{ logical_task_id: string; model_key: string; capability: string; trace_id: string; status: string; cost_micros: number | null; error_code: string | null; created_at: string; duration_ms: number | null }>(c.env.DB, `
		SELECT a.logical_task_id, q.snapshot->>'modelKey' AS model_key, q.snapshot->>'capability' AS capability, a.trace_id,
			a.status, a.cost_micros, a.error_code, a.created_at,
			CASE WHEN ts.completed_at IS NOT NULL AND ts.created_at IS NOT NULL
				THEN GREATEST(0, EXTRACT(EPOCH FROM (ts.completed_at::timestamptz - ts.created_at::timestamptz)) * 1000)::int END AS duration_ms
		FROM task_attempts a JOIN task_quotes q ON q.logical_task_id=a.logical_task_id
		LEFT JOIN task_statuses ts ON ts.task_id = a.pool_task_id
		WHERE a.created_at >= ?::timestamptz AND a.created_at < ?::timestamptz ${query.modelKey ? "AND q.snapshot->>'modelKey'=?" : ""}
		ORDER BY a.created_at ASC`, query.modelKey ? [from, to, query.modelKey] : [from, to]);
	const groups = new Map<string, { modelKey: string; capability: string; tasks: Set<string>; attempts: number; success: number; durations: number[]; costMicros: number; unattributedCostMicros: number }>();
	for (const row of attempts) {
		const key = `${row.model_key || "unknown"}:${row.capability || "unknown"}`;
		const g = groups.get(key) || { modelKey: row.model_key || "unknown", capability: row.capability || "unknown", tasks: new Set<string>(), attempts: 0, success: 0, durations: [] as number[], costMicros: 0, unattributedCostMicros: 0 };
		g.attempts += 1;
		g.tasks.add(row.logical_task_id);
		if (["success", "SUCCESS", "succeeded", "completed"].includes(row.status)) g.success += 1;
		const cost = Number(row.cost_micros || 0);
		g.costMicros += cost;
		if (!row.trace_id || ["failed", "FAILED", "error", "ERROR"].includes(row.status)) g.unattributedCostMicros += cost;
		if (row.duration_ms !== null && Number.isFinite(row.duration_ms)) g.durations.push(Number(row.duration_ms));
		groups.set(key, g);
	}
	const items = [...groups.values()].map(g => {
		const sorted = g.durations.slice().sort((a, b) => a - b);
		const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null;
		return {
			modelKey: g.modelKey, capability: g.capability, taskCount: g.tasks.size,
			attemptCount: g.attempts, successCount: g.success, successRate: g.attempts ? Math.round((g.success / g.attempts) * 10000) / 10000 : null,
			retryAttempts: g.attempts - g.tasks.size, retryCostMicros: g.attempts > g.tasks.size ? Math.round(g.costMicros * ((g.attempts - g.tasks.size) / g.attempts)) : 0,
			costMicros: g.costMicros, unattributedCostMicros: g.unattributedCostMicros,
			p95Ms: p95, durationCoverage: g.attempts ? Math.round((g.durations.length / g.attempts) * 10000) / 10000 : 0,
			costCoverage: g.attempts ? Math.round(((g.attempts - (g.unattributedCostMicros > 0 ? 1 : 0)) / g.attempts) * 10000) / 10000 : 0,
		};
	});
	const totalDurationCovered = items.reduce((sum, i) => sum + (i.p95Ms !== null ? 1 : 0), 0);
	return {
		from, to, environment: environment(c.env),
		coverage: { cost: attempts.length ? Math.round(((attempts.length - items.reduce((sum, i) => sum + (i.unattributedCostMicros > 0 ? 1 : 0), 0)) / attempts.length) * 10000) / 10000 : 1, duration: items.length ? totalDurationCovered / items.length : 0 },
		items,
	};
}
