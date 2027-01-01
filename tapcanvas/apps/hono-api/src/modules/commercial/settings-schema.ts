import { z } from "zod";
import { fail } from "./security";

const integer = z.number().int().min(0).max(2_147_483_647);
const text = z.string().max(500).refine(v => !/[\x00-\x1f\x7f]/.test(v), "不允许控制字符");
const longText = z.string().max(4000).refine(v => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v), "不允许控制字符");
const httpLink = text.refine(v => !v || v.startsWith("/") || /^https:\/\//.test(v), "链接须为站内路径或 HTTPS 地址");
const storageUrl = text.refine(v => {
	if (!v) return true;
	try {
		const url = new URL(v);
		return url.protocol === "http:" || url.protocol === "https:";
	} catch {
		return false;
	}
}, "地址须为 http(s) URL");
const mailbox = text.refine(v => !v || /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(v), "发件地址无效");
const timezone = text.refine(v => {
	try { new Intl.DateTimeFormat("en-US", { timeZone: v }).format(); return true; } catch { return false; }
}, "无效的 IANA 时区");

const mailChannel = z.object({
	enabled: z.boolean().default(false), from: mailbox.default(""), host: text.default(""), port: z.number().int().min(1).max(65535).default(465),
	secure: z.boolean().default(true), user: text.default(""), alias: text.default("Somnia Studio"),
	region: z.enum(["cn-hangzhou", "ap-southeast-1"]).default("cn-hangzhou"),
	purposes: z.array(z.enum(["verify", "transactional", "alert", "marketing"])).default(["verify", "transactional"]),
	timeoutSeconds: z.number().int().min(1).max(120).default(20), perMinuteLimit: integer.min(1).default(60),
	dailyLimit: integer.min(1).default(2000), failureThreshold: integer.min(1).default(5), cooldownSeconds: integer.default(300),
}).strict();

const storageProvider = (defaultForcePathStyle: boolean) => z.object({
	endpoint: storageUrl.default(""), region: text.default(""), bucket: text.default(""), publicBaseUrl: storageUrl.default(""),
	forcePathStyle: z.boolean().default(defaultForcePathStyle),
}).strict();

const LEGACY_STORAGE_KEYS = ["oss", "directUploadEnabled", "imageMaxMb", "audioMaxMb", "videoMaxMb", "bookChunkMb", "allowedMime", "tempRetentionHours"] as const;
const LEGACY_STORAGE_PROVIDER_KEYS = ["cdnUrl", "prefix", "signedUrlTtlSeconds"] as const;

/** 旧草稿（含已被移除的死字段或 oss 半成品枚举）在读回时平滑归一到 local / tos / r2 / s3 契约。 */
function normalizeStorageInput(raw: unknown): unknown {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
	const next: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
	const oss = next.oss;
	if (oss && typeof oss === "object" && !Array.isArray(oss)) {
		if (next.provider === "oss") next.provider = "s3";
		if (!next.s3 || typeof next.s3 !== "object" || Array.isArray(next.s3)) next.s3 = oss;
	}
	for (const key of LEGACY_STORAGE_KEYS) delete next[key];
	for (const key of ["tos", "r2", "s3"] as const) {
		const section = next[key];
		if (!section || typeof section !== "object" || Array.isArray(section)) continue;
		const copy = { ...(section as Record<string, unknown>) };
		for (const legacy of LEGACY_STORAGE_PROVIDER_KEYS) delete copy[legacy];
		next[key] = copy;
	}
	return next;
}

const channelOffline = z.object({ enabled: z.boolean().default(false), from: mailbox.default(""), alias: text.default("Somnia Studio"), region: z.enum(["cn-hangzhou", "ap-southeast-1"]).default("cn-hangzhou") }).strict();

export const schemas = {
	site: z.object({
		name: text.default("Somnia Studio"), shortName: text.default("Somnia"), loginTitle: text.default("织梦工坊"), homeHeadline: text.default("把想法画成世界"),
		browserTitle: text.default("Somnia Studio · 织梦工坊"), logoLightUrl: httpLink.default(""), logoDarkUrl: httpLink.default(""), faviconUrl: httpLink.default(""),
		shareImageUrl: httpLink.default(""), icpNumber: text.default(""), icpLink: httpLink.default(""), otherFiling: text.default(""),
		supportEmail: text.refine(v => !v || /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(v), "客服邮箱无效").default(""),
		supportUrl: httpLink.default(""), supportQrUrl: httpLink.default(""), serviceHours: text.default(""),
		termsUrl: httpLink.default(""), privacyUrl: httpLink.default(""),
		maintenance: z.boolean().default(false), maintenanceMessage: text.default("维护中，请稍后重试"),
		maintenanceHint: text.default("已有画布草稿会保留"), maintenanceEta: text.default(""),
		maintenanceSupportUrl: httpLink.default(""), maintenanceAnnouncementId: text.default(""),
	}).strict(),
	auth: z.object({
		registrationEnabled: z.boolean().default(false), passwordRegistrationEnabled: z.boolean().default(false),
		passwordLoginEnabled: z.boolean().default(true), emailLoginEnabled: z.boolean().default(false),
		passwordResetEnabled: z.boolean().default(false), welcomeCredits: integer.default(50),
		sessionTtlDays: z.number().int().min(1).max(90).default(7), maxActiveSessions: z.number().int().min(1).max(50).default(10),
		emailCodeTtlSeconds: z.number().int().min(60).max(1800).default(600),
		emailCodeCooldownSeconds: z.number().int().min(1).max(1799).default(60),
		emailCodeMaxAttempts: z.number().int().min(1).max(10).default(5),
		emailCodeHourlyLimit: z.number().int().min(1).max(100).default(10),
		emailCodeDailyLimit: z.number().int().min(1).max(500).default(30),
		githubLoginEnabled: z.boolean().default(false), githubClientId: text.default(""),
		wechatLoginEnabled: z.boolean().default(false), wechatAppId: text.default(""), wechatQrExpireSeconds: z.number().int().min(60).max(1800).default(600),
	}).strict().refine(v => v.emailCodeCooldownSeconds < v.emailCodeTtlSeconds, "发码冷却须小于有效期"),
	mail: z.object({
		priority: z.array(z.enum(["aliyun", "smtp", "resend"])).length(3).refine(v => new Set(v).size === 3).default(["aliyun", "smtp", "resend"]),
		aliyun: mailChannel.default({}), smtp: mailChannel.default({}), resend: mailChannel.default({}),
	}).strict(),
	rewards: z.object({
		checkInEnabled: z.boolean().default(false), checkInCredits: integer.min(1).max(1_000_000).default(20), checkInTimezone: timezone.default("Asia/Shanghai"),
		membershipEnabled: z.boolean().default(true), membershipShowPlans: z.boolean().default(true), membershipRenewalReminderDays: integer.max(30).default(3),
		referralEnabled: z.boolean().default(false), referralStartAt: text.default(""), referralEndAt: text.default(""),
		referralTitle: text.default("邀请好友，注册赠送"), referralBody: longText.default("好友完成注册后获得欢迎额度"),
		referralCtaText: text.default("复制我的邀请链接"), referralPosterUrl: httpLink.default(""),
		referralAntiSelfCheck: z.boolean().default(true), referralAntiSelfWindowDays: z.number().int().min(1).max(365).default(30),
		inviteeExtraCredits: integer.default(0), referrerRewardCredits: integer.default(0),
		referralValidEvent: z.enum(["register", "first_login"]).default("register"),
		referralDailyLimitPerUser: z.number().int().min(1).max(1000).default(5),
		referralTotalLimitPerUser: z.number().int().min(1).max(100000).default(20),
		referralBudgetCredits: integer.default(0), referralAnomalyFreeze: z.boolean().default(true),
	}).strict(),
	billing: z.object({
		creditsPerCny: integer.min(1).default(100), chatReservationCredits: integer.min(1).default(500),
		quoteTtlSeconds: z.number().int().min(30).max(600).default(120), autoCompensate: z.boolean().default(true),
		chatEnabled: z.boolean().default(true), imageEnabled: z.boolean().default(true), videoEnabled: z.boolean().default(true),
		visionEnabled: z.boolean().default(true), workflowEnabled: z.boolean().default(true),
		chatBilling: z.boolean().default(true), imageBilling: z.boolean().default(true), videoBilling: z.boolean().default(true),
		visionBilling: z.boolean().default(true), workflowBilling: z.boolean().default(true),
		freeBudgetCredits: integer.default(0),
		userPerMinute: z.number().int().min(1).max(10000).default(120), modelPerMinute: z.number().int().min(1).max(10000).default(240),
		dailyTaskLimit: z.number().int().min(1).max(100000).default(200), maxConcurrentTasks: z.number().int().min(1).max(1000).default(5),
		queueLimit: z.number().int().min(1).max(1000).default(20), maxWaitSeconds: z.number().int().min(1).max(86400).default(600),
		queueTimeoutSeconds: z.number().int().min(1).max(3600).default(60), executeTimeoutSeconds: z.number().int().min(1).max(36000).default(900),
		verifyTimeoutSeconds: z.number().int().min(1).max(3600).default(300), maxRetries: z.number().int().min(0).max(10).default(2),
		autoCompensationDailyCapCredits: integer.default(10000),
	}).strict(),
	storage: z.preprocess(normalizeStorageInput, z.object({
		provider: z.enum(["local", "tos", "r2", "s3"]).default("local"),
		localPublicBaseUrl: storageUrl.default(""),
		tos: storageProvider(false).default({}), r2: storageProvider(false).default({}), s3: storageProvider(true).default({}),
	}).strict()),
	muse: z.object({
		baseUrl: text.default(""), requestTimeoutSeconds: z.number().int().min(1).max(1800).default(30),
		browserTimeoutSeconds: z.number().int().min(1).max(3600).default(180), batchTimeoutSeconds: z.number().int().min(1).max(7200).default(900),
		modelCacheSeconds: z.number().int().min(0).max(3600).default(300), queueSeconds: z.number().int().min(0).max(86400).default(3600),
		probeIntervalSeconds: z.number().int().min(10).max(3600).default(60), failureThreshold: z.number().int().min(1).max(20).default(3),
		recoveryThreshold: z.number().int().min(1).max(20).default(2), minAvailableAccounts: z.number().int().min(0).max(1000).default(1),
		failureRateWindowSeconds: z.number().int().min(60).max(3600).default(600), minSamples: z.number().int().min(1).max(1000).default(20),
		failureRateThresholdPercent: z.number().int().min(1).max(100).default(20), p95ThresholdMs: z.number().int().min(100).max(600000).default(60000),
		alertChannels: text.default("log"), quietWindowSeconds: z.number().int().min(0).max(86400).default(900),
		dailyProbeBudget: z.number().int().min(0).max(10000).default(10),
	}).strict(),
	"payment-zpay": z.object({
		enabled: z.boolean().default(false), gatewayBaseUrl: text.default("https://zpayz.cn"),
		pid: text.refine(v => /^[A-Za-z0-9]*$/.test(v)).default(""), payMode: z.enum(["mapi", "submit"]).default("mapi"),
		alipayEnabled: z.boolean().default(false), alipayCid: text.default(""), wxpayEnabled: z.boolean().default(false), wxpayCid: text.default(""),
		notifyUrl: text.default(""), returnUrl: text.default(""), minAmountFen: integer.min(1).default(1), maxAmountFen: integer.min(1).default(10000),
		dailyLimitFen: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).default(15000), orderTimeoutMinutes: z.number().int().min(1).max(120).default(15),
	}).strict(),
	content: z.object({
		interactionWeight: integer.max(1000).default(70), freshnessWeight: integer.max(1000).default(30), halfLifeDays: z.number().int().min(1).max(3650).default(30),
		skillPurchaseWeight: integer.max(1000).default(70), skillFreshnessWeight: integer.max(1000).default(30), skillHalfLifeDays: z.number().int().min(1).max(3650).default(90),
		commentsEnabled: z.boolean().default(true), publishDailyLimit: z.number().int().min(1).max(1000).default(10),
		reportThreshold: z.number().int().min(1).max(1000).default(5), workPublicPolicy: z.enum(["review", "open"]).default("review"),
		templateRecommendRule: text.default("published_only"), skillSaleEnabled: z.boolean().default(false),
		homeChatDirectEnabled: z.boolean().default(true), imageUnderstandingModelKey: text.default("muse-spark"), builtinCapabilitiesEnabled: z.boolean().default(true),
	}).strict().refine(v => v.interactionWeight + v.freshnessWeight > 0 && v.skillPurchaseWeight + v.skillFreshnessWeight > 0, "排序权重之和不能为零"),
	runtime: z.object({
		promptEvolutionCron: text.default("0 0 * * *"), promptEvolutionTimezone: timezone.default("America/Los_Angeles"),
		promptEvolutionSinceHours: z.number().int().min(1).max(720).default(24), promptEvolutionMinSamples: z.number().int().min(1).max(10000).default(30),
		promptEvolutionDryRun: z.boolean().default(true), promptEvolutionConcurrency: z.number().int().min(1).max(32).default(1),
		workflowNodeConcurrency: z.number().int().min(1).max(32).default(8), workflowItemConcurrencyLimit: z.number().int().min(1).max(1000).default(4),
		asyncAgentContinuationConcurrency: z.number().int().min(1).max(32).default(2),
		agentsBridgeTimeoutMs: z.number().int().min(1000).max(600000).default(60000), agentsRemoteToolTimeoutMs: z.number().int().min(1000).max(600000).default(60000),
		videoSyncWaitTimeoutMs: z.number().int().min(1000).max(3600000).default(600000), videoSyncPollIntervalMs: z.number().int().min(500).max(600000).default(5000),
		videoRunRecovery: z.boolean().default(true), videoRunRecoveryStaleMs: z.number().int().min(5000).max(86400000).default(600000),
		videoAuthoringDriveStaleMs: z.number().int().min(5000).max(86400000).default(600000), inprocessMediaRecoveryEveryMs: z.number().int().min(5000).max(3600000).default(60000),
		taskCreditFinalizerLimit: z.number().int().min(1).max(1000).default(100), taskCreditFinalizerOrphanReleaseMs: z.number().int().min(5000).max(86400000).default(300000),
		mediaProbeTimeoutMs: z.number().int().min(1000).max(3600000).default(30000), ffmpegSubprocessTimeoutMs: z.number().int().min(1000).max(3600000).default(300000),
		hyperframesRenderTimeoutMs: z.number().int().min(1000).max(7200000).default(600000), videoReferenceMaxBytes: integer.default(104857600),
	}).strict().refine(v => /^\S+( \S+){4,5}$/.test(v.promptEvolutionCron), "定时表达式无效"),
};
export type Scope = keyof typeof schemas;
export type ZpayValues = z.infer<typeof schemas["payment-zpay"]>;
export const scopes = Object.keys(schemas) as Scope[];
export const secretFields: Record<Scope, string[]> = {
	site: [], auth: ["github.secret", "wechat.secret", "wechat.token"],
	mail: ["resend.apiKey", "smtp.password", "aliyun.accessKeyId", "aliyun.accessKeySecret"],
	rewards: [], billing: [],
	storage: ["tos.accessKeyId", "tos.secretAccessKey", "tos.sessionToken", "r2.accessKeyId", "r2.secretAccessKey", "r2.sessionToken", "s3.accessKeyId", "s3.secretAccessKey", "s3.sessionToken"],
	muse: ["apiKey", "adminKey"],
	"payment-zpay": ["key"], content: [], runtime: [],
};
export function scopeOf(scope: string): Scope { if (!(scope in schemas)) fail("SETTING_SCOPE_UNKNOWN", "设置组不存在", 404); return scope as Scope; }
export function defaults(scope: Scope): Record<string, unknown> { return schemas[scope].parse({}); }
export function fixedCallback(raw: string, approved: string): string {
	if (!raw || /[?#%\\\x00-\x20\x7f]/.test(raw)) fail("CALLBACK_INVALID", "回调地址禁止查询参数、片段或编码绕行");
	let url: URL;
	try { url = new URL(raw); } catch { fail("CALLBACK_INVALID", "回调地址无效"); }
	if (url.protocol !== "https:" || url.username || url.password || raw !== url.href || !approved || raw !== approved) fail("CALLBACK_NOT_APPROVED", "回调地址必须与部署登记值完全一致");
	return raw;
}
export function cidList(raw: string): string {
	if (!raw) return "";
	const parts = raw.split(",").map(v => v.trim());
	if (parts.some(v => !/^[A-Za-z0-9]+$/.test(v))) fail("CID_INVALID", "渠道 ID 列表无效");
	return [...new Set(parts)].join(",");
}
export function validateValues(scope: Scope, value: unknown, env: Record<string, unknown>): Record<string, unknown> {
	const result = schemas[scope].safeParse(value);
	if (!result.success) fail("SETTING_INVALID", "字段不符合配置契约");
	if (scope === "payment-zpay") {
		const v = result.data as ZpayValues;
		if (v.gatewayBaseUrl !== "https://zpayz.cn") fail("GATEWAY_NOT_APPROVED", "仅允许部署批准的 ZPAY 网关");
		if (v.notifyUrl) fixedCallback(v.notifyUrl, String(env.PAYMENT_NOTIFY_URL || ""));
		if (v.returnUrl) fixedCallback(v.returnUrl, String(env.PAYMENT_RETURN_URL || ""));
		v.alipayCid = cidList(v.alipayCid); v.wxpayCid = cidList(v.wxpayCid);
		if (v.minAmountFen > v.maxAmountFen || v.dailyLimitFen < v.maxAmountFen) fail("LIMIT_INVALID", "金额限额关系无效");
		if (v.enabled && (!v.pid || !v.notifyUrl || !v.returnUrl || !(v.alipayEnabled || v.wxpayEnabled))) fail("CHANNEL_INCOMPLETE", "启用支付前请完成商户、回调与方式配置");
	}
	if (scope === "muse") {
		const base = String((result.data as Record<string, unknown>).baseUrl);
		const allowed = String(env.MUSE_APPROVED_ORIGINS || env.MUSE2API_BASE_URL || "").split(",");
		if (base && !allowed.includes(base)) fail("MUSE_ORIGIN_NOT_APPROVED", "号池地址未在部署侧登记");
	}
	if (scope === "mail") {
		const v = result.data as z.infer<typeof schemas.mail>;
		for (const id of v.priority) {
			const ch = v[id];
			if (ch.enabled && (!ch.from || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(ch.from))) fail("MAILBOX_INVALID", "发件地址无效");
			if (id === "smtp" && ch.enabled && !String(env.SMTP_APPROVED_HOSTS || "").split(",").includes(ch.host)) fail("SMTP_HOST_NOT_APPROVED", "SMTP 服务器未在部署侧登记");
		}
	}
	if (scope === "rewards") {
		const v = result.data as z.infer<typeof schemas.rewards>;
		if (v.referralEnabled) {
			if (!v.referralPosterUrl || !v.referralStartAt || !v.referralEndAt) fail("REFERRAL_INCOMPLETE", "启用邀请前须配置海报与有效期");
			if (!Number.isFinite(Date.parse(v.referralStartAt)) || !Number.isFinite(Date.parse(v.referralEndAt)) || Date.parse(v.referralStartAt) >= Date.parse(v.referralEndAt)) fail("REFERRAL_WINDOW_INVALID", "邀请有效期无效");
			if (v.referralBudgetCredits <= 0) fail("REFERRAL_BUDGET_REQUIRED", "启用邀请前须设置活动预算");
		}
	}
	if (scope === "storage") {
		const v = result.data as z.infer<typeof schemas.storage>;
		if (v.provider !== "local") {
			const p = v[v.provider];
			const complete = v.provider === "s3"
				? Boolean(p.endpoint && p.bucket)
				: Boolean(p.endpoint && p.region && p.bucket && p.publicBaseUrl);
			if (!complete) fail("STORAGE_INCOMPLETE", v.provider === "s3" ? "通用 S3 需填写端点与存储桶" : "对象存储需填写端点、区域、存储桶和公开访问前缀");
			if (v.provider === "r2" && p.region !== "auto") fail("STORAGE_INCOMPLETE", "Cloudflare R2 区域须为 auto");
		}
	}
	return result.data;
}
