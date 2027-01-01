import { readFile, rm, writeFile } from "node:fs/promises";
import { HeadBucketCommand } from "@aws-sdk/client-s3";

import type { AppContext, WorkerEnv } from "../../types";
import {
	createObjectStorageClientFromConfig,
	extractObjectStorageErrorDetails,
	resolveObjectStorageConfig,
} from "../asset/rustfs.client";
import {
	ensureLocalAssetRoot,
	resolveLocalAssetFilePath,
	resolveLocalAssetStorageConfig,
} from "../asset/local-asset-storage";
import { effectiveMany, secret } from "./settings.service";
import { schemas } from "./settings-schema";
import { queryAll } from "../../db/db";

const RUNTIME_SCOPES = ["auth", "billing", "muse", "mail", "rewards", "site", "storage", "content", "runtime"] as const;
const MAIL_ENV_KEYS = ["RESEND_API_KEY", "RESEND_FROM", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "ALIYUN_EMAIL_ACCESS_KEY_ID", "ALIYUN_EMAIL_ACCESS_KEY_SECRET", "ALIYUN_EMAIL_FROM"];
const OBJECT_STORAGE_ENV_KEYS = [
	"TOS_ACCESS_KEY_ID", "TOS_SECRET_ACCESS_KEY", "TOS_SESSION_TOKEN", "TOS_ENDPOINT_URL", "TOS_REGION", "TOS_BUCKET", "TOS_PUBLIC_BASE_URL",
	"R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_SESSION_TOKEN", "R2_ENDPOINT_URL", "R2_REGION", "R2_BUCKET", "R2_PUBLIC_BASE_URL",
	"S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_SESSION_TOKEN", "S3_ENDPOINT_URL", "S3_REGION", "S3_BUCKET", "S3_PUBLIC_BASE_URL",
	"OBJECT_STORAGE_FORCE_PATH_STYLE",
] as const;

type StorageSettingValues = ReturnType<typeof schemas.storage.parse>;
type StorageSecretReader = (field: string, ref: string) => Promise<string>;

/**
 * 把管理端发布的 G06 存储配置翻译成运行时环境变量补丁。
 * 非当前 provider 的 TOS_/R2_/S3_ 变量显式置空，避免部署侧 `.env` 残留串味。
 */
export async function resolveStorageRuntimeEnvPatch(
	values: StorageSettingValues,
	refs: Record<string, string>,
	readSecret: StorageSecretReader,
): Promise<Record<string, string>> {
	const patch: Record<string, string> = {};
	for (const key of OBJECT_STORAGE_ENV_KEYS) patch[key] = "";
	if (values.provider === "local") {
		patch.OBJECT_STORAGE_PROVIDER = "local";
		patch.LOCAL_ASSET_PUBLIC_BASE_URL = values.localPublicBaseUrl;
		return patch;
	}
	const provider = values.provider;
	const prefix = provider.toUpperCase();
	const section = values[provider];
	const read = async (field: "accessKeyId" | "secretAccessKey" | "sessionToken") => {
		const ref = refs[`${provider}.${field}`];
		return ref ? readSecret(`${provider}.${field}`, ref) : "";
	};
	patch.OBJECT_STORAGE_PROVIDER = provider;
	patch[`${prefix}_ACCESS_KEY_ID`] = await read("accessKeyId");
	patch[`${prefix}_SECRET_ACCESS_KEY`] = await read("secretAccessKey");
	patch[`${prefix}_SESSION_TOKEN`] = await read("sessionToken");
	patch[`${prefix}_ENDPOINT_URL`] = section.endpoint;
	patch[`${prefix}_REGION`] = section.region;
	patch[`${prefix}_BUCKET`] = section.bucket;
	patch[`${prefix}_PUBLIC_BASE_URL`] = section.publicBaseUrl;
	patch.OBJECT_STORAGE_FORCE_PATH_STYLE = section.forcePathStyle ? "true" : "false";
	// 发布为云存储后，本地公开前缀不再参与解析；同步清空以免切回 local 时沿用旧 `.env`。
	patch.LOCAL_ASSET_PUBLIC_BASE_URL = "";
	return patch;
}

export type StorageProbeResult = {
	outcome: "CONNECTED" | "UNREACHABLE" | "CONFIG_INVALID";
	stage: string;
	latencyMs: number;
	httpStatus?: number;
	errorCode?: string;
};

const STORAGE_PROBE_TIMEOUT_MS = 8_000;

/** 真实探测存储通道：本地模式读写探测文件；TOS/R2/S3 发真实 HeadBucket。 */
export async function probeStorageChannel(input: {
	env: WorkerEnv;
	values: StorageSettingValues;
	refs: Record<string, string>;
	readSecret: StorageSecretReader;
	localRootDirectory?: string;
}): Promise<StorageProbeResult> {
	const started = Date.now();
	const latency = () => Date.now() - started;

	if (input.values.provider === "local") {
		return probeLocalStorageDirectory(input.localRootDirectory, started);
	}

	const provider = input.values.provider;
	const section = input.values[provider];
	const complete = provider === "s3"
		? Boolean(section.endpoint && section.bucket)
		: Boolean(section.endpoint && section.region && section.bucket && section.publicBaseUrl);
	if (!complete) {
		return { outcome: "CONFIG_INVALID", stage: "validation", latencyMs: latency() };
	}
	if (!input.refs[`${provider}.accessKeyId`] || !input.refs[`${provider}.secretAccessKey`]) {
		return { outcome: "CONFIG_INVALID", stage: "credentials", latencyMs: latency() };
	}

	let config: ReturnType<typeof resolveObjectStorageConfig>;
	try {
		const patch = await resolveStorageRuntimeEnvPatch(input.values, input.refs, input.readSecret);
		config = resolveObjectStorageConfig({ ...input.env, ...patch } as WorkerEnv);
	} catch (error) {
		const details = extractObjectStorageErrorDetails(error);
		return { outcome: "CONFIG_INVALID", stage: "validation", latencyMs: latency(), ...(details.code ? { errorCode: details.code } : {}) };
	}
	if (!config) {
		return { outcome: "CONFIG_INVALID", stage: "validation", latencyMs: latency() };
	}

	const client = createObjectStorageClientFromConfig(config, { maxAttempts: 1 });
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), STORAGE_PROBE_TIMEOUT_MS);
	try {
		await client.send(new HeadBucketCommand({ Bucket: config.bucket }), { abortSignal: controller.signal });
		return { outcome: "CONNECTED", stage: "head_bucket", latencyMs: latency() };
	} catch (error) {
		const details = extractObjectStorageErrorDetails(error);
		const httpStatus = details.httpStatus;
		let stage = "network";
		if (controller.signal.aborted) stage = "timeout";
		else if (httpStatus === 404) stage = "bucket_not_found";
		else if (httpStatus === 401 || httpStatus === 403) stage = "access_denied";
		else if (httpStatus) stage = "head_bucket";
		return {
			outcome: "UNREACHABLE",
			stage,
			latencyMs: latency(),
			...(httpStatus ? { httpStatus } : {}),
			...(details.code ? { errorCode: details.code } : {}),
		};
	} finally {
		clearTimeout(timer);
		client.destroy();
	}
}

async function probeLocalStorageDirectory(
	rootDirectory: string | undefined,
	started: number,
): Promise<StorageProbeResult> {
	const config = rootDirectory
		? { kind: "local" as const, rootDirectory }
		: resolveLocalAssetStorageConfig();
	if (!config) {
		return { outcome: "UNREACHABLE", stage: "local_runtime_unavailable", latencyMs: Date.now() - started };
	}
	const probeKey = `storage-probe-${crypto.randomUUID()}.tmp`;
	let probePath = "";
	try {
		await ensureLocalAssetRoot(config);
		probePath = resolveLocalAssetFilePath(config, probeKey);
		const payload = `somnia-storage-probe:${Date.now()}`;
		await writeFile(probePath, payload, { flag: "wx" });
		const readBack = await readFile(probePath, "utf8");
		if (readBack !== payload) {
			return { outcome: "UNREACHABLE", stage: "local_readback", latencyMs: Date.now() - started };
		}
		return { outcome: "CONNECTED", stage: "local_directory", latencyMs: Date.now() - started };
	} catch {
		return { outcome: "UNREACHABLE", stage: "local_directory", latencyMs: Date.now() - started };
	} finally {
		if (probePath) await rm(probePath, { force: true }).catch(() => undefined);
	}
}

/**
 * 把数据库里已发布的设置快照合并进一份独立环境副本；请求与后台 worker 都走这里。
 * 未发布的组保留部署 `.env`，管理端发布后优先覆盖 `.env`。
 */
export async function resolveRuntimeSettingsEnv(input: WorkerEnv): Promise<WorkerEnv> {
	const env: WorkerEnv = { ...input };
	const settings = await effectiveMany(env.DB, RUNTIME_SCOPES);
	const ctx = { env } as AppContext;

	const auth = settings.auth;
	if (auth.version) {
		const a = schemas.auth.parse(auth.values);
		env.AUTH_PASSWORD_REGISTRATION_ENABLED = a.registrationEnabled && a.passwordRegistrationEnabled ? "1" : "0";
		env.AUTH_PASSWORD_LOGIN_ENABLED = a.passwordLoginEnabled ? "1" : "0";
		env.AUTH_EMAIL_LOGIN_ENABLED = a.emailLoginEnabled ? "1" : "0";
		env.AUTH_PASSWORD_RESET_ENABLED = a.passwordResetEnabled ? "1" : "0";
		env.AUTH_REGISTER_WELCOME_CREDITS = String(a.welcomeCredits);
		env.AUTH_SESSION_TTL_DAYS = String(a.sessionTtlDays);
		env.AUTH_MAX_ACTIVE_SESSIONS = String(a.maxActiveSessions);
		env.AUTH_EMAIL_CODE_TTL_SECONDS = String(a.emailCodeTtlSeconds);
		env.AUTH_EMAIL_CODE_COOLDOWN_SECONDS = String(a.emailCodeCooldownSeconds);
		env.AUTH_EMAIL_CODE_MAX_ATTEMPTS = String(a.emailCodeMaxAttempts);
		env.AUTH_EMAIL_CODE_HOURLY_LIMIT = String(a.emailCodeHourlyLimit);
		env.AUTH_EMAIL_CODE_DAILY_LIMIT = String(a.emailCodeDailyLimit);
		env.AUTH_EMAIL_DEV_ECHO = "0";
	}

	const billing = settings.billing;
	if (billing.version) {
		const b = schemas.billing.parse(billing.values);
		env.TAP_CREDITS_PER_CNY = String(b.creditsPerCny);
		env.TAP_CHAT_RESERVATION_CREDITS = String(b.chatReservationCredits);
		env.TAP_CHAT_ENABLED = b.chatEnabled ? "1" : "0";
		env.TAP_IMAGE_ENABLED = b.imageEnabled ? "1" : "0";
		env.TAP_VIDEO_ENABLED = b.videoEnabled ? "1" : "0";
		env.TAP_VISION_ENABLED = b.visionEnabled ? "1" : "0";
		env.TAP_WORKFLOW_ENABLED = b.workflowEnabled ? "1" : "0";
		env.TAP_CHAT_BILLING_ENABLED = b.chatBilling ? "true" : "false";
		env.TAP_IMAGE_BILLING_ENABLED = b.imageBilling ? "true" : "false";
		env.TAP_VIDEO_BILLING_ENABLED = b.videoBilling ? "true" : "false";
		env.TAP_VISION_BILLING_ENABLED = b.visionBilling ? "true" : "false";
		env.TAP_WORKFLOW_BILLING_ENABLED = b.workflowBilling ? "true" : "false";
	}

	const content = settings.content;
	if (content.version) {
		const ct = schemas.content.parse(content.values);
		env.TAP_HOME_CHAT_DIRECT = ct.homeChatDirectEnabled ? "1" : "0";
	}

	const storage = settings.storage;
	if (storage.version) {
		const st = schemas.storage.parse(storage.values);
		const patch = await resolveStorageRuntimeEnvPatch(st, storage.refs, (field, ref) => secret(env.DB, ctx, ref, "storage", field));
		Object.assign(env, patch);
	}

	const muse = settings.muse;
	if (muse.version) {
		env.MUSE2API_BASE_URL = String(muse.values.baseUrl);
		env.MUSE2API_API_KEY = muse.refs.apiKey ? await secret(env.DB, ctx, muse.refs.apiKey, "muse", "apiKey") : "";
	}

	const rewards = settings.rewards;
	if (rewards.version) {
		const r = schemas.rewards.parse(rewards.values);
		env.CHECKIN_CREDITS = String(r.checkInCredits);
		env.REFERRAL_ENABLED = r.referralEnabled ? "1" : "0";
	}

	const runtime = settings.runtime;
	if (runtime.version) {
		const rt = schemas.runtime.parse(runtime.values);
		env.PROMPT_EVOLUTION_CRON = rt.promptEvolutionCron;
		env.PROMPT_EVOLUTION_TZ = rt.promptEvolutionTimezone;
		env.WORKFLOW_NODE_WORKER_CONCURRENCY = String(rt.workflowNodeConcurrency);
		env.WORKFLOW_ITEM_CONCURRENCY_LIMIT = String(rt.workflowItemConcurrencyLimit);
		env.ASYNC_AGENT_CONTINUATION_CONCURRENCY = String(rt.asyncAgentContinuationConcurrency);
		env.AGENTS_BRIDGE_TIMEOUT_MS = String(rt.agentsBridgeTimeoutMs);
		env.AGENTS_REMOTE_TOOL_TIMEOUT_MS = String(rt.agentsRemoteToolTimeoutMs);
		env.VIDEO_SYNC_WAIT_TIMEOUT_MS = String(rt.videoSyncWaitTimeoutMs);
		env.VIDEO_SYNC_POLL_INTERVAL_MS = String(rt.videoSyncPollIntervalMs);
		env.INPROCESS_MEDIA_RECOVERY_EVERY_MS = String(rt.inprocessMediaRecoveryEveryMs);
	}

	const site = settings.site;
	if (site.version) {
		const s = schemas.site.parse(site.values);
		env.SITE_NAME = s.name;
	}

	const mail = settings.mail;
	if (mail.version) {
		for (const key of MAIL_ENV_KEYS) env[key] = "";
		const m = schemas.mail.parse(mail.values);
		const first = m.priority.find(id => m[id].enabled);
		if (first) {
			const ch = m[first];
			const key = async (field: string) => mail.refs[field] ? secret(env.DB, ctx, mail.refs[field], "mail", field) : "";
			if (first === "resend") { env.RESEND_FROM = `${ch.alias} <${ch.from}>`; env.RESEND_API_KEY = await key("resend.apiKey"); }
			if (first === "smtp") { env.SMTP_HOST = ch.host; env.SMTP_PORT = String(ch.port); env.SMTP_SECURE = ch.secure ? "1" : "0"; env.SMTP_USER = ch.user; env.SMTP_PASS = await key("smtp.password"); env.SMTP_FROM = `${ch.alias} <${ch.from}>`; }
			if (first === "aliyun") { env.ALIYUN_EMAIL_ACCESS_KEY_ID = await key("aliyun.accessKeyId"); env.ALIYUN_EMAIL_ACCESS_KEY_SECRET = await key("aliyun.accessKeySecret"); env.ALIYUN_EMAIL_FROM = ch.from; env.ALIYUN_EMAIL_FROM_ALIAS = ch.alias; }
		}
	}
	return env;
}

/** 请求持有独立快照，不改进程环境；worker 每次执行同样重新读取数据库。 */
export async function applyRuntimeSettings(c: AppContext): Promise<void> {
	c.env = await resolveRuntimeSettingsEnv(c.env);
}

/**
 * 独立 worker 的轻量设置快照：TTL 内复用上次结果，不每次轮询都查库；
 * 过期后重新读取并原地更新 env，已启动的闭包可直接读到新配置。
 */
export function createWorkerSettingsRefresher(env: WorkerEnv, options?: { ttlMs?: number }): () => Promise<WorkerEnv> {
	const base: WorkerEnv = { ...env };
	const ttlMs = options?.ttlMs ?? 15_000;
	let expiresAt = 0;
	let inflight: Promise<WorkerEnv> | null = null;
	return async () => {
		if (Date.now() < expiresAt) return env;
		if (!inflight) {
			inflight = resolveRuntimeSettingsEnv(base)
				.then(next => {
					Object.assign(env, next);
					expiresAt = Date.now() + ttlMs;
					return env;
				})
				.finally(() => { inflight = null; });
		}
		return inflight;
	};
}

export async function runtimeObservation(c: AppContext, scope: string) {
	const active = await effectiveMany(c.env.DB, [scope as never]).then(map => map[scope]);
	const tests = await queryAll<{ id: string; version: number; kind: string; outcome: string; checked_at: string; safe_result: unknown }>(c.env.DB, `SELECT id,version,kind,outcome,checked_at,safe_result FROM setting_tests WHERE scope=? ORDER BY checked_at DESC LIMIT 5`, [scope]);
	return { scope, desiredVersion: active?.version ?? 0, appliedVersion: active?.version ?? 0, syncState: "DATABASE_LIVE", instances: [{ id: "database", version: active?.version ?? 0, lagSeconds: 0 }], lastTests: tests, failedStage: null };
}
