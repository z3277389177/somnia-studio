import { ordersRouter } from "./modules/commercial/orders.routes";
import { paymentsRouter } from "./modules/commercial/payments.routes";
import { commercialBillingRouter } from "./modules/commercial/catalog.routes";
import { siteRouter, csrfRouter } from "./modules/commercial/settings.routes";
import { announcementsPublicRouter } from "./modules/commercial/announcements.routes";
import { billingSubscriptionsRouter } from "./modules/commercial/subscriptions.routes";
import { applyRuntimeSettings } from "./modules/commercial/settings-runtime";
import { effective } from "./modules/commercial/settings.service";
import { commercialAdminRouter } from "./modules/commercial/admin.routes";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { MiddlewareHandler, Next } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { honoErrorHandler } from "./middleware/error";
import { httpDebugLoggerMiddleware } from "./middleware/httpDebugLogger";
import { requestTraceMiddleware } from "./middleware/requestTrace";
import { authRouter } from "./modules/auth/auth.routes";
import { projectRouter } from "./modules/project/project.routes";
import { communityRouter } from "./modules/community/community.routes";
import { chapterRouter } from "./modules/chapter/chapter.routes";
import { flowRouter } from "./modules/flow/flow.routes";
import { museModelsRouter } from "./modules/muse-pool/muse-models.routes";
import {
	isMuseExtensionImportPath, MUSE_POOL_PROXY_PATH, museExtensionImportRouter, musePoolRouter,
} from "./modules/muse-pool/muse-pool.routes";
import { aiRouter, adminAiRouter } from "./modules/ai/ai.routes";
import { agentsRouter, adminAgentsRouter } from "./modules/agents/agents.routes";
import { draftRouter } from "./modules/draft/draft.routes";
import { assetRouter } from "./modules/asset/asset.routes";
import { projectDirectoryRouter } from "./modules/project-directory/project-directory.routes";
import { resolveRouter } from "./modules/asset/resolve.routes";
import { taskRouter } from "./modules/task/task.routes";
import { statsRouter } from "./modules/stats/stats.routes";
import { requestLogsAdminRouter } from "./modules/observability/request-logs.routes";
import { executionRouter, workflowTriggerRouter } from "./modules/execution/execution.routes";
import { apiKeyRouter, publicApiRouter } from "./modules/apiKey/apiKey.routes";
import { teamRouter } from "./modules/team/team.routes";
import {
	referralRouter,
	adminReferralRouter,
} from "./modules/referral/referral.routes";
import { billingRouter } from "./modules/billing/billing.routes";
import { userAdminRouter } from "./modules/user-admin/user-admin.routes";
import { projectAdminRouter } from "./modules/project-admin/project-admin.routes";
import { productRouter } from "./modules/product/product.routes";
import { commerceRouter } from "./modules/commerce/commerce.routes";
import { materialRouter } from "./modules/material/material.routes";
import { worldInfoRouter } from "./modules/worldinfo/world-info.routes";
import { memoryRouter } from "./modules/memory/memory.routes";
import type { AppContext, AppEnv } from "./types";
import { browserOriginGuard, resolveAllowedCorsOrigin } from "./middleware/http-security";
import {
	API_DOCS_ZH_MD,
	renderCopyableDocsHtml,
	renderEndpointExplorerHtml,
} from "./openapi/docs.zh";
import { installDomParserIfNeeded } from "./polyfills/domparser";
import { internalRouter } from "./modules/internal/internal.routes";
import { accountAdminRouter, accountRouter } from "./modules/account/account.routes";
import { getRuntimeLifecycleStatus } from "./platform/node/runtime-lifecycle";
import {
	promptLibraryRouter,
} from "./modules/prompt-library/prompt-library.routes";
import { promptLibraryAdminRouter } from "./modules/prompt-library/prompt-library.admin.routes";

const API_BOOT_TIME_ISO = new Date().toISOString();

function readRuntimeEnvValue(c: AppContext, key: string): string {
	const env = (c.env as Record<string, unknown> | undefined)?.[key];
	if (typeof env === "string" && env.trim()) return env.trim();
	const fromProcess = (
		globalThis as { process?: { env?: Record<string, string | undefined> } }
	).process?.env?.[key];
	return typeof fromProcess === "string" ? fromProcess.trim() : "";
}

// 无鉴权接口文档默认仅非生产环境开放；生产环境需显式 PUBLIC_API_DOCS_ENABLED=1。
function isPublicApiDocsEnabled(c: AppContext): boolean {
	const explicit = readRuntimeEnvValue(c, "PUBLIC_API_DOCS_ENABLED").toLowerCase();
	if (["1", "true", "yes", "on"].includes(explicit)) return true;
	if (["0", "false", "no", "off"].includes(explicit)) return false;
	return readRuntimeEnvValue(c, "NODE_ENV").toLowerCase() !== "production";
}

function readRuntimeBuildVersionMeta(): {
	version: string;
	gitHash: string;
	buildTime: string;
	pid: number | null;
} {
	const processRef = (globalThis as any)?.process;
	const env = processRef?.env || {};
	const version = String(env.TAP_API_VERSION || env.npm_package_version || "0.1.0");
	const gitHash = String(
		env.TAP_BUILD_GIT_SHA ||
			env.GIT_COMMIT_SHA ||
			"unknown",
	).trim();
	const buildTime = String(
		env.TAP_BUILD_TIME ||
			env.BUILD_TIME ||
			"unknown",
	).trim();
	const pidRaw = Number(processRef?.pid);
	const pid = Number.isFinite(pidRaw) && pidRaw > 0 ? Math.trunc(pidRaw) : null;
	return { version, gitHash, buildTime, pid };
}

export async function createTapCanvasApp(): Promise<OpenAPIHono<AppEnv>> {
	await installDomParserIfNeeded();

	const app = new OpenAPIHono<AppEnv>({
		defaultHook: (result, c) => {
			if (result.success === false) {
				return c.json(
					{
						success: false,
						error: "请求参数不合法",
						issues: result.error.issues,
					},
					400,
				);
			}
		},
	});

	// Request tracing / slow-request watchdog (stdout + Prisma DB; enable via REQUEST_TRACE_* envs)
	app.use("*", requestTraceMiddleware);

	// Global HTTP debug logger (local-only; enable via DEBUG_HTTP_LOG=1)
	app.use("*", (c, next) => {
		// 仅用于日志判断。反代误留 /api 前缀的请求即使返回 404，也可能携带凭据。
		const path = c.req.path.replace(/^\/api\//, "/");
		const sensitive = path === MUSE_POOL_PROXY_PATH ||
			path.startsWith(`${MUSE_POOL_PROXY_PATH}/`) ||
			/^\/(admin\/settings|auth|billing|payments)(\/|$)/.test(path);
		return sensitive ? next() : httpDebugLoggerMiddleware(c, next);
	});

	app.use("*", secureHeaders({
		crossOriginResourcePolicy: "cross-origin",
		strictTransportSecurity: false,
		referrerPolicy: "strict-origin-when-cross-origin",
		xFrameOptions: "DENY",
		xContentTypeOptions: "nosniff",
		permissionsPolicy: {
			camera: [],
			geolocation: [],
			microphone: ["self"],
		},
	}));
	// HSTS 仅在 TLS 终止器明确告知 X-Forwarded-Proto=https 时下发，且不带 includeSubDomains。
	app.use("*", async (c, next) => {
		await next();
		const forwardedProto = (c.req.header("x-forwarded-proto") || "")
			.split(",")[0]
			?.trim()
			.toLowerCase();
		if (forwardedProto === "https") {
			c.header("Strict-Transport-Security", "max-age=31536000");
		}
	});
	// 浏览器扩展导入接口（CESH-110）由 muse-pool 路由自带 CORS（放行 chrome-extension:// 与 loopback），
	// 全局 Origin 守卫与 CORS 对该路径放行，否则扩展的 Origin 会被 403 拦截。
	const skipExtensionImport = (handler: MiddlewareHandler<AppEnv>) => async (c: AppContext, next: Next) =>
		isMuseExtensionImportPath(c.req.path) ? next() : handler(c, next);
	app.use("*", skipExtensionImport(browserOriginGuard));

	// Global CORS
	app.use(
		"*",
		skipExtensionImport(cors({
			origin: (origin, context) => resolveAllowedCorsOrigin(origin, context as AppContext),
			allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
				// Keep in sync with frontend requests (e.g. /assets/upload sends X-File-Name/X-File-Size).
				// Keep in sync with frontend requests.
				// X-Trace-ID / X-Request-ID carry the frontend-generated trace ID.
				allowHeaders: [
					"Content-Type",
					"Authorization",
					"Accept",
					"Range",
					"X-API-Key",
					"tenant-id",
					"terminal",
					"X-File-Name",
					"X-File-Size",
					"X-Tap-No-Retry",
					"X-TapCanvas-Source",
					"x-tapcanvas-referrer-path",
					"x-tapcanvas-page-path",
					"x-tapcanvas-ref-code",
					"X-Trace-ID",
					"X-Request-ID",
					"X-Team-Id",
					"Idempotency-Key",
					"X-CSRF-Token",
					"X-Canvas-Conn-Id",
				],
				// Expose trace ids and attachment filenames to browser clients.
				exposeHeaders: ["X-Trace-ID", "Content-Disposition"],
				credentials: true,
				maxAge: 600,
			})),
		);

	// Global error handler (AppError -> JSON with proper status/code)
	// NOTE: Hono routes throw into `onError` (middleware try/catch won't see them).
	app.onError(honoErrorHandler);

	// Copyable Chinese API docs (Markdown)
	app.get("/", (c) => {
		if (!isPublicApiDocsEnabled(c)) {
			return c.json({ error: "Not Found", code: "not_found" }, 404);
		}
		return c.html(
			renderCopyableDocsHtml({
				title: "Somnia Studio 接口文档（可一键复制）",
				markdown: API_DOCS_ZH_MD,
				openapiJsonUrl: "/openapi.json",
				rawMarkdownUrl: "/docs.md",
				endpointExplorerUrl: "/docs",
			}),
		);
	});
	app.get("/docs", (c) => {
		if (!isPublicApiDocsEnabled(c)) {
			return c.json({ error: "Not Found", code: "not_found" }, 404);
		}
		return c.html(
			renderEndpointExplorerHtml({
				title: "单接口可视化",
				openapiJsonUrl: "/openapi.json",
				copyableDocsUrl: "/",
				rawMarkdownUrl: "/docs.md",
			}),
		);
	});
	app.get("/docs.md", (c) => {
		if (!isPublicApiDocsEnabled(c)) {
			return c.json({ error: "Not Found", code: "not_found" }, 404);
		}
		return c.text(API_DOCS_ZH_MD, 200, {
			"Content-Type": "text/markdown; charset=utf-8",
		});
	});
	app.get("/health/version", (c) => {
		const meta = readRuntimeBuildVersionMeta();
		const now = Date.now();
		const bootAt = Date.parse(API_BOOT_TIME_ISO);
		const uptimeMs = Number.isFinite(bootAt) ? Math.max(0, now - bootAt) : null;
		return c.json({
			ok: true,
			service: "tapcanvas-hono-api",
			version: meta.version,
			gitHash: meta.gitHash,
			buildTime: meta.buildTime,
			bootTime: API_BOOT_TIME_ISO,
			pid: meta.pid,
			uptimeMs,
		});
	});
	app.get("/health/ready", (c) => {
		const lifecycle = getRuntimeLifecycleStatus();
		return c.json(
			{
				ok: lifecycle.ready,
				service: "tapcanvas-hono-api",
				lifecycle,
			},
			lifecycle.ready ? 200 : 503,
		);
	});

	// OpenAPI schema
	// NOTE: `doc31()` only includes routes registered on this `app` instance via `app.openapi(...)`.
	// We also expose Public API routes under `/public/*` via a sub-router, so we merge its OpenAPI doc here.
	app.get("/openapi.json", (c) => {
		if (!isPublicApiDocsEnabled(c)) {
			return c.json({ error: "Not Found", code: "not_found" }, 404);
		}
		const config = {
			openapi: "3.1.0",
			info: {
				title: "Somnia Studio Hono API",
				version: "0.1.0",
			},
		};

		const rootDoc = app.getOpenAPI31Document(config);
		const publicDoc = publicApiRouter.getOpenAPI31Document(config);

		const publicPaths = Object.fromEntries(
			Object.entries(publicDoc.paths ?? {}).map(([path, item]) => [
				`/public${path}`,
				item,
			]),
		);

		const mergedTags = (() => {
			const out: any[] = [];
			const seen = new Set<string>();
			for (const tag of [...(rootDoc.tags ?? []), ...(publicDoc.tags ?? [])]) {
				const name = typeof (tag as any)?.name === "string" ? (tag as any).name : "";
				if (!name || seen.has(name)) continue;
				seen.add(name);
				out.push(tag as any);
			}
			return out.length ? out : undefined;
		})();

		const mergedComponents = (() => {
			const a = (rootDoc as any).components ?? {};
			const b = (publicDoc as any).components ?? {};
			const mergeRecord = (key: string) => ({
				...(a?.[key] ?? {}),
				...(b?.[key] ?? {}),
			});

			const merged = { ...a, ...b };
			merged.schemas = mergeRecord("schemas");
			merged.parameters = mergeRecord("parameters");
			merged.responses = mergeRecord("responses");
			merged.requestBodies = mergeRecord("requestBodies");
			merged.headers = mergeRecord("headers");
			merged.securitySchemes = mergeRecord("securitySchemes");
			merged.examples = mergeRecord("examples");
			merged.links = mergeRecord("links");
			merged.callbacks = mergeRecord("callbacks");

			// Drop empty components to keep the output clean.
			const hasAny = Object.keys(merged).some(
				(k) => merged[k] && Object.keys(merged[k]).length > 0,
			);
			return hasAny ? merged : undefined;
		})();

		return c.json(
			{
				...rootDoc,
				paths: {
					...(rootDoc.paths ?? {}),
					...publicPaths,
				},
				...(mergedTags ? { tags: mergedTags } : {}),
				...(mergedComponents ? { components: mergedComponents } : {}),
			},
			200,
		);
	});

	// Public API only (handy for external consumers)
	app.get("/openapi.public.json", (c) => {
		if (!isPublicApiDocsEnabled(c)) {
			return c.json({ error: "Not Found", code: "not_found" }, 404);
		}
		const config = {
			openapi: "3.1.0",
			info: {
				title: "Somnia Studio Public API",
				version: "0.1.0",
			},
		};
		const doc = publicApiRouter.getOpenAPI31Document(config);
		const publicPaths = Object.fromEntries(
			Object.entries(doc.paths ?? {}).map(([path, item]) => [`/public${path}`, item]),
		);
		return c.json(
			{
				...doc,
				paths: publicPaths,
			},
			200,
		);
	});

	// 旧的售分、提权及覆盖入口统一封堵。
	app.use("*", async (c, next) => {
		const path = c.req.path;
		const write = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
		const retired = /^\/admin\/users\/[^/]+\/(credits|membership|send-email)/.test(path)
			|| (c.req.method === "DELETE" && /^\/admin\/users\/[^/]+$/.test(path))
			|| /^\/commerce\/products\/[^/]+\/entitlement$/.test(path)
			|| /^\/billing\/model-costs(?:\/|$)/.test(path)
			|| path === "/admin/account/settings" || path === "/admin/referral/config";
		if (write && retired) return c.json({ code: "UNIFIED_ENTRY_REQUIRED", message: "请使用统一设置或交易操作入口" }, 409);
		return next();
	});
	app.use("*", async (c, next) => {
		const path = c.req.path;
		const staticOrMedia = path === "/" || path === "/docs" || path === "/docs.md"
			|| path === "/openapi.json" || path === "/openapi.public.json"
			|| /^\/(health|assets\/local|assets\/muse)(\/|$)/.test(path);
		if (!staticOrMedia) {
			await applyRuntimeSettings(c);
			if (c.req.method === "POST" && ["/public/tasks", "/tasks", "/public/chat"].includes(path)) {
				const site = await effective(c.env.DB, "site");
				if (site.values.maintenance) return c.json({ code: "MAINTENANCE", message: site.values.maintenanceMessage }, 503);
			}
		}
		return next();
	});
	app.route("/site/announcements", announcementsPublicRouter);
	app.route("/site", siteRouter);
	app.route("/billing", csrfRouter);
	app.route("/billing", commercialBillingRouter);
	app.route("/billing/orders", ordersRouter);
	app.route("/billing/subscriptions", billingSubscriptionsRouter);
	// ZPAY 异步通知独立协议，不经过登录与页面回跳。
	app.route("/payments", paymentsRouter);
	// 浏览器扩展导入（CESH-110）：必须先于下方的 `/admin` 挂载，否则会被其通配鉴权拦成 401。
	app.route(MUSE_POOL_PROXY_PATH, museExtensionImportRouter);
	app.route("/admin", commercialAdminRouter);
	// Auth routes
	app.route("/auth", authRouter);
	app.route("/account", accountRouter);
	app.route("/admin/account", accountAdminRouter);
	app.route(MUSE_POOL_PROXY_PATH, musePoolRouter);

	// External API keys & public endpoints
	app.route("/api-keys", apiKeyRouter);
	app.route("/public", publicApiRouter);

	// Project & Flow routes
	app.route("/projects", projectRouter);
	app.route("/chapters", chapterRouter);
	app.route("/flows", flowRouter);

	// Community (public projects + social)
	app.route("/community", communityRouter);
	app.route("/prompt-library", promptLibraryRouter);

	// Sora routes

	// Muse pool models (status toggle is admin-only; pricing lives in billing)
	app.route("/muse-models", museModelsRouter);

	// AI helper routes (prompt samples)
	app.route("/ai", aiRouter);
	app.route("/admin/ai", adminAiRouter);

	// Agents: skills & presets
	app.route("/agents", agentsRouter);
	app.route("/admin/agents", adminAgentsRouter);
	app.route("/admin/prompt-library", promptLibraryAdminRouter);

	// Draft suggestion routes
	app.route("/drafts", draftRouter);

	// Assets routes
	app.route("/assets", assetRouter);
	app.route("/project-directory", projectDirectoryRouter);
	app.route("/resolve", resolveRouter);

	// Stats routes
	app.route("/stats", statsRouter);

	// Team / enterprise routes
	app.route("/teams", teamRouter);

	// Referral campaign (popup ad + referrer bonus)
	app.route("/api/referral", referralRouter);
	app.route("/admin/referral", adminReferralRouter);

	// Billing / plans (admin only)
	app.route("/billing", billingRouter);

	// User management (admin only)
	app.route("/admin/users", userAdminRouter);

	// Request log lookup by requestId (observability, admin only — EXP-84 P0-2)
	app.route("/admin/request-logs", requestLogsAdminRouter);

	// Project management (admin only)
	app.route("/admin/projects", projectAdminRouter);

	// Unified task routes
	app.route("/tasks", taskRouter);
	// Workflow execution routes (n8n-like)
	app.route("/executions", executionRouter);
	app.route("/workflow-triggers", workflowTriggerRouter);

	// Commerce routes
	app.route("/products", productRouter);
	app.route("/commerce", commerceRouter);
	app.route("/materials", materialRouter);
	app.route("/world-info", worldInfoRouter);
	app.route("/memory", memoryRouter);
	// Internal ops endpoints (token protected; not in OpenAPI docs)
	app.route("/internal", internalRouter);

	return app;
}
