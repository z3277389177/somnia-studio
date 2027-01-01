import type { AppContext, WorkerEnv } from "../../types";
import { queryAll } from "../../db/db";
import { sendAuthEmail } from "../auth/email-channel";
import { schemas } from "./settings-schema";
import { effective } from "./settings.service";
import { runPoolProbe } from "./pool-health.service";

/** Cookie 剩余有效期低于此值即视为临期，需要人工续期。 */
export const COOKIE_EXPIRY_ALERT_THRESHOLD_MS = 12 * 60 * 60 * 1000;
export const POOL_MONITOR_INITIAL_DELAY_MS = 90_000;

export type PoolMonitorAlert = {
	kind: "incident" | "cookie_expiry" | "pool_unreachable";
	fingerprint: string;
	subject: string;
	message: string;
};

export type CookieExpiringAccount = {
	id: string;
	label: string;
	expiresAtMs: number;
	remainingHours: number;
	estimated: boolean;
};

function readNumber(value: unknown): number | null {
	const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
	return Number.isFinite(n) && n > 0 ? n : null;
}

/** 从 muse2api `/admin/accounts` 的账号列表挑出 Cookie 剩余有效期低于阈值的账号（纯函数）。 */
export function findCookieExpiringAccounts(
	accounts: ReadonlyArray<Record<string, unknown>>,
	nowMs: number,
	thresholdMs: number = COOKIE_EXPIRY_ALERT_THRESHOLD_MS,
): CookieExpiringAccount[] {
	const out: CookieExpiringAccount[] = [];
	for (const account of accounts) {
		if (account.enabled === false) continue;
		const rawExpiry = readNumber(account.expires_at) ?? readNumber(account.vml_expires_at);
		if (rawExpiry === null) continue;
		const expiresAtMs = rawExpiry < 1e12 ? rawExpiry * 1000 : rawExpiry;
		const remaining = expiresAtMs - nowMs;
		if (remaining >= thresholdMs) continue;
		const id = String(account.id || account.account_id || "");
		if (!id) continue;
		out.push({
			id,
			label: String(account.label || account.email || id),
			expiresAtMs,
			remainingHours: Math.round((remaining / 3_600_000) * 10) / 10,
			estimated: account.expires_estimated === true,
		});
	}
	return out.sort((a, b) => a.remainingHours - b.remainingHours);
}

/** 防抖：同一指纹在冷却窗口内只推一次（纯函数，调用方持久化 lastSentAt）。 */
export function filterAlertsByCooldown(
	alerts: readonly PoolMonitorAlert[],
	lastSentAt: ReadonlyMap<string, number>,
	nowMs: number,
	cooldownMs: number,
): PoolMonitorAlert[] {
	return alerts.filter((alert) => {
		const last = lastSentAt.get(alert.fingerprint);
		return last === undefined || nowMs - last >= cooldownMs;
	});
}

export function parseAlertChannels(raw: string): { log: boolean; email: boolean } {
	const channels = new Set(
		String(raw || "")
			.split(/[,\s]+/)
			.map((item) => item.trim().toLowerCase())
			.filter(Boolean),
	);
	return { log: channels.size === 0 || channels.has("log") || channels.has("email"), email: channels.has("email") };
}

export function resolvePoolAlertRecipients(env: WorkerEnv): string[] {
	const raw = String((env as Record<string, unknown>).ADMIN_ALERT_EMAIL ?? process.env.ADMIN_ALERT_EMAIL ?? "");
	return [...new Set(raw.split(/[,\s]+/).map((item) => item.trim()).filter((item) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item)))];
}

/** 后台巡检没有 Hono 请求上下文，这里造一个最小可用的内部上下文（trace id 由 pool-health 自行生成）。 */
export function createPoolMonitorContext(env: WorkerEnv, requestId: string): AppContext {
	const values = new Map<string, unknown>([["requestId", requestId]]);
	return {
		env,
		req: { url: "https://pool-monitor.internal/tick", header: () => undefined },
		get: (key: string) => values.get(key),
		set: (key: string, value: unknown) => { values.set(key, value); },
	} as unknown as AppContext;
}

export type PoolMonitorTickResult = {
	probeStatus: string;
	alerts: PoolMonitorAlert[];
	sentEmails: number;
};

/**
 * 一次号池巡检：连接探活 → 汇总 OPEN/ISOLATED 事件与 Cookie 临期账号 → 按冷却窗口去重 →
 * 结构化告警日志 + （alertChannels 含 email 且配置了管理员邮箱时）邮件推送。
 */
export async function runPoolMonitorTick(input: {
	c: AppContext;
	nowMs?: number;
	lastSentAt?: Map<string, number>;
}): Promise<PoolMonitorTickResult> {
	const nowMs = input.nowMs ?? Date.now();
	const c = input.c;
	const lastSentAt = input.lastSentAt ?? new Map<string, number>();
	const settings = schemas.muse.parse((await effective(c.env.DB, "muse")).values);
	let probeStatus = "SKIPPED";
	try {
		const probe = await runPoolProbe(c, { kind: "CONNECTION" });
		probeStatus = String(probe.status);
	} catch (error) {
		probeStatus = "PROBE_FAILED";
		console.error("[pool-monitor] connection probe failed", error instanceof Error ? error.message : error);
	}

	const alerts: PoolMonitorAlert[] = [];
	const incidents = await queryAll<{ id: string; fingerprint: string; state: string; muted_until: string | null; last_seen_at: string }>(
		c.env.DB,
		`SELECT id,fingerprint,state,muted_until,last_seen_at FROM pool_incidents WHERE state IN ('OPEN','ISOLATED') ORDER BY last_seen_at DESC LIMIT 50`,
	);
	for (const incident of incidents) {
		if (incident.muted_until && Date.parse(incident.muted_until) > nowMs) continue;
		const [, capability = "output", modelKey = "any", errorCode = "UNKNOWN"] = incident.fingerprint.split(":");
		alerts.push({
			kind: "incident",
			fingerprint: `incident:${incident.id}:${incident.state}`,
			subject: `[Somnia] 号池告警 ${incident.state}：${capability}/${modelKey} ${errorCode}`,
			message: [
				`号池事件 ${incident.state}`,
				`能力：${capability}　模型：${modelKey}　错误：${errorCode}`,
				`最近发生：${incident.last_seen_at}`,
				`事件 ID：${incident.id}`,
				"请到 管理端 → 号池健康 查看并处置（隔离 / 复测 / 静默）。",
			].join("\n"),
		});
	}
	if (probeStatus === "NOT_CONFIGURED" || probeStatus === "UNREACHABLE" || probeStatus === "AUTH_REJECTED" || probeStatus === "PROBE_FAILED") {
		alerts.push({
			kind: "pool_unreachable",
			fingerprint: `pool_unreachable:${probeStatus}`,
			subject: `[Somnia] 号池不可用：${probeStatus}`,
			message: `连接探活结果 ${probeStatus}，生成链路可能已中断，请立即检查 muse2api 节点与凭证。`,
		});
	}

	try {
		const { getMusePoolNode, requestMusePool } = await import("../muse-pool/muse-pool.service");
		const payload = await requestMusePool(getMusePoolNode(c.env), { method: "GET", path: "/accounts", timeoutMs: 15_000 }) as Record<string, unknown>;
		const rows = Array.isArray(payload.accounts) ? payload.accounts as Array<Record<string, unknown>> : [];
		const expiring = findCookieExpiringAccounts(rows, nowMs);
		for (const account of expiring) {
			alerts.push({
				kind: "cookie_expiry",
				fingerprint: `cookie_expiry:${account.id}`,
				subject: `[Somnia] 号池账号 Cookie 临期：剩余 ${account.remainingHours}h`,
				message: [
					`账号「${account.label}」（${account.id}）Cookie 剩余有效期约 ${account.remainingHours} 小时${account.estimated ? "（按导入时间估算）" : ""}。`,
					`到期时间：${new Date(account.expiresAtMs).toISOString()}`,
					"请尽快续期或补充新账号，避免号池无健康账号可用。",
				].join("\n"),
			});
		}
	} catch (error) {
		console.warn("[pool-monitor] account expiry scan failed", error instanceof Error ? error.message : error);
	}

	const pending = filterAlertsByCooldown(alerts, lastSentAt, nowMs, settings.quietWindowSeconds * 1000);
	const channels = parseAlertChannels(settings.alertChannels);
	const recipients = resolvePoolAlertRecipients(c.env);
	let sentEmails = 0;
	for (const alert of pending) {
		if (channels.log) {
			console.error(JSON.stringify({
				type: "pool_alert",
				kind: alert.kind,
				fingerprint: alert.fingerprint,
				probeStatus,
				subject: alert.subject,
				message: alert.message,
				at: new Date(nowMs).toISOString(),
			}));
		}
		lastSentAt.set(alert.fingerprint, nowMs);
		if (channels.email && recipients.length > 0) {
			try {
				for (const to of recipients) {
					await sendAuthEmail(c, { to, subject: alert.subject, text: alert.message });
				}
				sentEmails += 1;
			} catch (error) {
				console.error("[pool-monitor] alert email failed", {
					fingerprint: alert.fingerprint,
					error: error instanceof Error ? error.message : error,
				});
			}
		}
	}
	return { probeStatus, alerts: pending, sentEmails };
}

let activeTick: Promise<unknown> | null = null;

/** 读取 muse.probeIntervalSeconds 决定下一次巡检间隔；号池未配置时不启动探活。 */
export function startPoolMonitorScheduler(env: WorkerEnv): () => void {
	if (process.env.NODE_ENV === "test") return () => undefined;
	let stopped = false;
	let timer: NodeJS.Timeout | null = null;
	const lastSentAt = new Map<string, number>();
	const schedule = (delayMs: number): void => {
		if (stopped) return;
		timer = setTimeout(() => void tick(), delayMs);
		timer.unref?.();
	};
	const tick = async (): Promise<void> => {
		if (activeTick) return;
		const run = (async () => {
			let intervalSeconds = 60;
			try {
				intervalSeconds = schemas.muse.parse((await effective(env.DB, "muse")).values).probeIntervalSeconds;
				if (String(env.MUSE2API_BASE_URL || "").trim()) {
					const result = await runPoolMonitorTick({
						c: createPoolMonitorContext(env, `pool-monitor:${new Date().toISOString()}`),
						lastSentAt,
					});
					if (result.alerts.length > 0) {
						console.warn("[pool-monitor] alerts pushed", {
							probeStatus: result.probeStatus,
							count: result.alerts.length,
							sentEmails: result.sentEmails,
						});
					}
				}
			} catch (error) {
				console.error("[pool-monitor] tick failed", error instanceof Error ? error.message : error);
			} finally {
				activeTick = null;
				schedule(Math.max(10, intervalSeconds) * 1000);
			}
		})();
		activeTick = run;
		await run;
	};
	schedule(POOL_MONITOR_INITIAL_DELAY_MS);
	return () => {
		stopped = true;
		if (timer) clearTimeout(timer);
	};
}
