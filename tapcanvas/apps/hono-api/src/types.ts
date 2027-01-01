import type { Context } from "hono";
import type {
	DurableObjectNamespace as CloudflareDurableObjectNamespace,
	Queue,
} from "@cloudflare/workers-types";
import type { PrismaClient as PrismaClientType } from "@prisma/client";
export type { PrismaClient } from "@prisma/client";
export type DurableObjectNamespace = CloudflareDurableObjectNamespace;
export type D1Database = PrismaClientType;

export type WorkerEnv = Record<string, unknown> & {
	DB: PrismaClientType;
	// Workflow engine bindings (Cloudflare)
	EXECUTION_DO?: CloudflareDurableObjectNamespace;
	WORKFLOW_NODE_QUEUE?: Queue;
	JWT_SECRET: string;
	// Internal ops endpoints (self-host helpers)
	INTERNAL_WORKER_TOKEN?: string;
	GITHUB_CLIENT_ID?: string;
	GITHUB_CLIENT_SECRET?: string;
	LOGIN_URL?: string;
	CORS_ALLOWED_ORIGINS?: string;
	MUSE2API_BASE_URL?: string;
	MUSE2API_API_KEY?: string;
	/** 号池管理面 Key（/admin/* 转发）；未配置时回退 MUSE2API_API_KEY。 */
	MUSE2API_ADMIN_KEY?: string;
	RESEND_API_KEY?: string;
	RESEND_FROM?: string;
	AUTH_PASSWORD_REGISTRATION_ENABLED?: string;
	AUTH_PASSWORD_LOGIN_ENABLED?: string;
	AUTH_EMAIL_LOGIN_ENABLED?: string;
	AUTH_PASSWORD_RESET_ENABLED?: string;
	// 新用户注册赠送积分；留空取默认值，设为 0 关闭赠送。
	AUTH_REGISTER_WELCOME_CREDITS?: string;
	// 本地开发回显：未配置邮件通道时把验证码打进日志（非生产环境随响应返回）。
	AUTH_EMAIL_DEV_ECHO?: string;
	// 标准 SMTP 发信通道；SMTP_PORT 留空时按 SMTP_SECURE 取 465 或 587。
	SMTP_HOST?: string;
	SMTP_PORT?: string;
	SMTP_SECURE?: string;
	SMTP_USER?: string;
	SMTP_PASS?: string;
	SMTP_FROM?: string;
	NODE_ENV?: string;
	REDIS_URL?: string;
	ALIYUN_EMAIL_ACCESS_KEY_ID?: string;
	ALIYUN_EMAIL_ACCESS_KEY_SECRET?: string;
	ALIYUN_EMAIL_FROM?: string;
	ALIYUN_EMAIL_FROM_ALIAS?: string;
	SORA_UNWATERMARK_ENDPOINT?: string;
	// Object storage. Provider contracts may coexist; this switch selects one.
	OBJECT_STORAGE_PROVIDER?: "tos" | "r2" | "s3" | "local";
	// S3 兼容路径风格开关；未设置时 s3 默认 true，tos/r2 默认 false。
	OBJECT_STORAGE_FORCE_PATH_STYLE?: string;
	VOLC_ARK_ACCESS_KEY?: string;
	VOLC_ARK_SECRET_KEY?: string;
	VOLC_ARK_REGION?: string;
	VOLC_ARK_API_HOST?: string;
	VOLC_ARK_PROJECT_NAME?: string;
	TOS_ACCESS_KEY_ID?: string;
	TOS_SECRET_ACCESS_KEY?: string;
	TOS_SESSION_TOKEN?: string;
	TOS_ENDPOINT_URL?: string;
	TOS_REGION?: string;
	TOS_BUCKET?: string;
	TOS_PUBLIC_BASE_URL?: string;
	R2_ACCESS_KEY_ID?: string;
	R2_SECRET_ACCESS_KEY?: string;
	R2_SESSION_TOKEN?: string;
	R2_ENDPOINT_URL?: string;
	R2_REGION?: string;
	R2_BUCKET?: string;
	R2_PUBLIC_BASE_URL?: string;
	// 通用 S3 兼容契约（MinIO / RustFS / 阿里云 OSS / 任意 S3）。
	S3_ACCESS_KEY_ID?: string;
	S3_SECRET_ACCESS_KEY?: string;
	S3_SESSION_TOKEN?: string;
	S3_ENDPOINT_URL?: string;
	S3_REGION?: string;
	S3_BUCKET?: string;
	S3_PUBLIC_BASE_URL?: string;
	// Optional public media host when object storage is disabled (mutually exclusive with
	// OBJECT_STORAGE_PROVIDER): TTS/music output and image reference transport.
	// Browser-reachable backend proxy prefix used by background workers when
	// object storage is absent, for example http://localhost:18080/assets/local.
	LOCAL_ASSET_PUBLIC_BASE_URL?: string;
	// Local debug: HTTP request/response logging (stdout; use `pnpm dev:log` to tee into log.txt)
	DEBUG_HTTP_LOG?: string;
	DEBUG_HTTP_LOG_UNSAFE?: string;
	DEBUG_HTTP_LOG_BODY_LIMIT?: string;
	// Optional: Public API vendor routing preference config (JSON string)
	PUBLIC_VENDOR_ROUTING?: string;
	// Optional: Local agents HTTP bridge (dev / sidecar)
	AGENTS_BRIDGE_BASE_URL?: string;
	AGENTS_BRIDGE_TOKEN?: string;
	AGENTS_BRIDGE_TIMEOUT_MS?: string;
	WORKFLOW_LOCAL_JAVASCRIPT_ENABLED?: string;
	TAPCANVAS_WORKFLOW_WEBHOOK_SECRET?: string;
	VIDEO_SYNC_WAIT_TIMEOUT_MS?: string;
	VIDEO_SYNC_POLL_INTERVAL_MS?: string;
	VIDEO_RUN_RECOVERY?: string;
	VIDEO_RUN_RECOVERY_STALE_MS?: string;
	VIDEO_AUTHORING_DRIVE_STALE_MS?: string;
	AGENT_TRACE_CAPTURE_POLICY?: "structural" | "diagnostic" | "full";
	TAP_CREDITS_PER_CNY?: string;
	// 管理端计费组：能力启用与逐能力计费开关。
	TAP_CHAT_ENABLED?: string;
	TAP_IMAGE_ENABLED?: string;
	TAP_VIDEO_ENABLED?: string;
	TAP_VISION_ENABLED?: string;
	TAP_WORKFLOW_ENABLED?: string;
	TAP_CHAT_BILLING_ENABLED?: string;
	TAP_IMAGE_BILLING_ENABLED?: string;
	TAP_VIDEO_BILLING_ENABLED?: string;
	TAP_VISION_BILLING_ENABLED?: string;
	TAP_WORKFLOW_BILLING_ENABLED?: string;
	// Optional: TapCanvas upstream config for agents bridge tools
	TAPCANVAS_API_BASE_URL?: string;
	// 内网回调地址（bridge 容器 → hono），compose 设 http://api:8788。MCP/A2A 出图工具回调优先用它。
	TAPCANVAS_API_INTERNAL_BASE?: string;
	TAPCANVAS_API_KEY?: string;
	AGENTS_BRIDGE_USE_REQUEST_AUTH?: string;
	TASK_LOCAL_MODE?: string;
	TASK_LOCAL_ROOT?: string;
	TASK_LOCAL_EXEC_TIMEOUT_MS?: string;
	TASK_LOCAL_GENERATOR_BIN?: string;
	TASK_LOCAL_GENERATOR_ARGS_JSON?: string;
	TASK_LOCAL_GENERATOR_TIMEOUT_MS?: string;
	TASK_LOCAL_GENERATOR_MODE?: string;
	TASK_LOCAL_BUILTIN_GENERATOR_USER_ID?: string;
	TASK_LOCAL_BUILTIN_GENERATOR_VENDOR?: string;
	TASK_LOCAL_BUILTIN_GENERATOR_MODEL_ALIAS?: string;
	TASK_LOCAL_BUILTIN_GENERATOR_ASPECT_RATIO?: string;
	/** CSV of authenticated API-owner user ids allowed to grant Tanva desktop workspace execution. */
	PUBLIC_AGENTS_PRIVILEGED_DESKTOP_USER_IDS?: string;
	TASK_LOCAL_GENERATOR_POLL_INTERVAL_MS?: string;
	TASK_LOCAL_PROMPT_AGENT_MODEL_ALIAS?: string;
	TASK_LOCAL_PROMPT_AGENT_USER_ID?: string;
	// Local dev: allow /public auth bypass on loopback with explicit secret header.
	TAPCANVAS_DEV_PUBLIC_BYPASS?: string;
	TAPCANVAS_DEV_PUBLIC_BYPASS_SECRET?: string;
	TAPCANVAS_DEV_PUBLIC_BYPASS_USER_ID?: string;
	TAPCANVAS_DEV_PUBLIC_BYPASS_ROLE?: string;
	// Credits finalizer tuning (scheduled or self-host)
	TASK_CREDIT_FINALIZER_DISABLED?: string;
	TASK_CREDIT_FINALIZER_LIMIT?: string;
	TASK_CREDIT_FINALIZER_ORPHAN_RELEASE_MS?: string;
	// 公众号扫码登录。与 Tanva 共用同一个公众号，故这三个值与 Tanva 的 .env 相同；
	// 未配置时功能整体关闭（建会话返 501），不抛栈。
	WECHAT_OFFICIAL_APP_ID?: string;
	WECHAT_OFFICIAL_APP_SECRET?: string;
	/// 验签用；Tanva 转发过来的请求也用它自行验签，故与 Tanva 必须一致
	WECHAT_OFFICIAL_TOKEN?: string;
	WECHAT_OFFICIAL_QR_EXPIRE_SECONDS?: string;
	WECHAT_OFFICIAL_LOGIN_MESSAGE?: string;
	COMMERCE_PLATFORM_OWNER_ID?: string;
};

export type AppEnv = {
	Bindings: WorkerEnv;
	Variables: {
		userId?: string;
		authSessionId?: string;
		activeTeamId?: string | null;
		auth?: unknown;
		apiKeyId?: string;
		apiKeyOwnerId?: string;
		apiKeyScopes?: string[];
		agentsCliScopes?: string[];
		agentsCliBridgeBaseUrl?: string | null;
		// tc_sk key 上显式配置的「计费归属团队」（创建/编辑时已校验成员）。
		// 非空时 resolveBillingTeamId 直接信任并优先返回它 → 分配给谁就扣谁的积分。
		apiKeyBillingTeamId?: string | null;
		requestId?: string;
		/** Server-injected physical executor identity; never accepted from tool/model args. */
		activeAsyncContinuationId?: string;
		activeAsyncContinuationClaimToken?: string;
		traceStartedAtMs?: number;
		traceStage?: string;
		traceEvents?: unknown;
		traceError?: unknown;
		publicApi?: boolean;
		devPublicBypass?: boolean;
		// Public API routing hints (set by /public endpoints)
		routingTaskKind?: string;
		proxyVendorHint?: string;
		proxyDisabled?: boolean;
	};
};

export type AppContext = Context<AppEnv>;
