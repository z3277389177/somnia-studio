import { muse2apiFetch, muse2apiHeader } from "../../muse2apiRequest"; // EXP-84 P0-3.4
import { AppError } from "../../middleware/error";
import { tracedFetch } from "../../outbound-trace";
import type { WorkerEnv } from "../../types";

export type MusePoolRelay = { baseUrl: string; token: string };

type MusePoolNode = {
	baseUrl: URL;
	/** 生成面 Key（/v1/* Bearer 中转，relay 链路专用）。 */
	apiKey: string;
	/** 管理面 Key（/admin/* 转发 X-API-Key）；未配置时回退 apiKey（与 muse2api 侧回退语义对齐）。 */
	adminApiKey: string;
};

type MusePoolRequest = {
	method: string;
	path: string;
	body?: unknown;
	query?: URLSearchParams;
	timeoutMs?: number;
	signal?: AbortSignal;
};

export type MusePoolModelListItem = {
	id: string;
	description?: string;
};

// 号池三条真实能力对应的模型 id；/v1/models 另公布 *-2.0 等兼容名。
export const MUSE_CHAT_MODEL_KEY = "muse-spark";
export const MUSE_IMAGE_MODEL_KEY = "muse-image";
export const MUSE_VIDEO_MODEL_KEY = "muse-video";

function readMusePoolEnv(
	env: WorkerEnv,
	key: "MUSE2API_BASE_URL" | "MUSE2API_API_KEY" | "MUSE2API_ADMIN_KEY",
): string {
	const fromEnv = env[key];
	const fromProcess = globalThis.process?.env?.[key];
	return (typeof fromEnv === "string" ? fromEnv : typeof fromProcess === "string" ? fromProcess : "")
		.trim();
}

// 管理 Key 缺失回退只告警一次（进程级），避免每次管理请求刷日志。
let adminKeyFallbackWarned = false;

// Node 由服务端配置选定，后续可以在这里解析已登记的节点。
export function getMusePoolNode(env: WorkerEnv): MusePoolNode {
	const apiKey = readMusePoolEnv(env, "MUSE2API_API_KEY");
	if (!apiKey) {
		throw new AppError("Muse 号池未配置 API Key", { status: 503, code: "muse_pool_not_configured" });
	}
	try {
		const baseUrl = new URL(readMusePoolEnv(env, "MUSE2API_BASE_URL") || "http://127.0.0.1:18610");
		if (!["http:", "https:"].includes(baseUrl.protocol) ||
			baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
			throw new Error();
		}
		// 管理 Key（EXP-66 阶段 1）：未配置时回退生成 Key，保持旧部署兼容；
		// 生产由部署 .env / deploy.sh 校验保证两把 Key 独立。
		const adminApiKey = readMusePoolEnv(env, "MUSE2API_ADMIN_KEY") || apiKey;
		if (adminApiKey === apiKey && !adminKeyFallbackWarned) {
			adminKeyFallbackWarned = true;
			console.warn(
				"[muse-pool] MUSE2API_ADMIN_KEY 未配置（或与生成 Key 同值）：/admin/* 转发回退使用生成 Key；"
				+ "生产部署请配置独立管理 Key",
			);
		}
		return { baseUrl, apiKey, adminApiKey };
	} catch {
		throw new AppError("Muse 号池节点地址配置无效", { status: 503, code: "muse_pool_invalid_node" });
	}
}

/** 号池 OpenAI 兼容接口（/v1/*）的中转配置；未配置 API Key 时返回 null。 */
export function readMusePoolRelay(env: WorkerEnv): MusePoolRelay | null {
	if (!readMusePoolEnv(env, "MUSE2API_API_KEY")) return null;
	const node = getMusePoolNode(env);
	return { baseUrl: node.baseUrl.toString().replace(/\/+$/, ""), token: node.apiKey };
}

export function requireMusePoolRelay(env: WorkerEnv): MusePoolRelay {
	const relay = readMusePoolRelay(env);
	if (!relay) {
		throw new AppError("Muse 号池未配置（MUSE2API_API_KEY）", {
			status: 500,
			code: "muse_pool_not_configured",
		});
	}
	return relay;
}

/** 号池未配置对外地址时媒体地址是相对路径，这里补全为节点绝对地址。 */
export function resolveMusePoolMediaUrl(relay: Pick<MusePoolRelay, "baseUrl">, url: string): string {
	const trimmed = url.trim();
	if (!trimmed || /^(?:https?:|data:|blob:)/i.test(trimmed)) return trimmed;
	return new URL(trimmed, `${relay.baseUrl}/`).toString();
}

const MODEL_LIST_CACHE_TTL_MS = 5 * 60_000;

let cachedModelList: { expiresAt: number; rows: MusePoolModelListItem[] } | null = null;
let modelListRefreshPromise: Promise<MusePoolModelListItem[]> | null = null;

async function doFetchMusePoolModels(env: WorkerEnv): Promise<MusePoolModelListItem[]> {
	const relay = requireMusePoolRelay(env);
	const url = `${relay.baseUrl}/v1/models`;
	let response: Response;
	try {
		response = await muse2apiFetch(
			{ env } as never,
			url,
			{
				method: "GET",
				headers: { Authorization: `Bearer ${relay.token}`, Accept: "application/json" },
			},
			{ tag: "muse-pool-model-list" },
		);
	} catch (error) {
		throw new AppError("Muse 号池模型目录网络请求失败", {
			status: 502,
			code: "muse_pool_model_list_request_failed",
			details: {
				reason: "network_error",
				message: error instanceof Error ? error.message : String(error),
			},
		});
	}
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		throw new AppError(
			response.status === 401 || response.status === 403
				? "Muse 号池鉴权失败，请检查 MUSE2API_API_KEY"
				: "Muse 号池模型目录请求失败",
			{
				status: 502,
				code: response.status === 401 || response.status === 403
					? "muse_pool_upstream_auth"
					: "muse_pool_model_list_request_failed",
				details: { upstreamStatus: response.status },
			},
		);
	}

	let payload: unknown;
	try {
		payload = await response.json();
	} catch {
		throw new AppError("Muse 号池模型目录响应不是合法 JSON", {
			status: 502,
			code: "muse_pool_model_list_invalid",
		});
	}
	const rows = (payload as { data?: unknown } | null)?.data;
	if (!Array.isArray(rows)) {
		throw new AppError("Muse 号池模型目录响应缺少 data 数组", {
			status: 502,
			code: "muse_pool_model_list_invalid",
			details: { reason: "data_not_array" },
		});
	}
	return rows.flatMap((row: unknown) => {
		const id = typeof (row as { id?: unknown } | null)?.id === "string"
			? (row as { id: string }).id.trim()
			: "";
		if (!id) return [];
		const description = typeof (row as { description?: unknown }).description === "string"
			? (row as { description: string }).description.trim()
			: "";
		return [{ id, ...(description ? { description } : {}) }];
	});
}

function cacheModelList(rows: MusePoolModelListItem[]): MusePoolModelListItem[] {
	cachedModelList = { expiresAt: Date.now() + MODEL_LIST_CACHE_TTL_MS, rows };
	return rows;
}

export async function fetchMusePoolModels(
	env: WorkerEnv,
	options?: { fresh?: boolean },
): Promise<MusePoolModelListItem[]> {
	const now = Date.now();
	if (!options?.fresh && cachedModelList && now < cachedModelList.expiresAt) {
		return cachedModelList.rows;
	}
	// 过期后的并发读共用同一次刷新；刷新失败保持显式失败，不拿旧目录冒充成功。
	if (!options?.fresh && modelListRefreshPromise) return modelListRefreshPromise;
	const request = doFetchMusePoolModels(env).then(cacheModelList).finally(() => {
		if (modelListRefreshPromise === request) modelListRefreshPromise = null;
	});
	modelListRefreshPromise = request;
	return request;
}

const diagnosticFields = new Set([
	"detail", "error", "last_error", "quota_error", "message", "note", "reason", "video_cooldown_reason", "warning",
]);

function redactResponse(value: unknown, apiKey: string): unknown {
	if (typeof value === "string") {
		return value.replaceAll(apiKey, "[已隐藏]")
			.replace(/\b(?:https?|socks5h?):\/\/[^\s/@]+@/gi, (match) => match.slice(0, match.indexOf("://") + 3))
			.replace(/\b(?:__Host-)?hatch_[\w-]+\s*[:=]\s*[^;\s,]*/gi, "[已隐藏]");
	}
	if (Array.isArray(value)) return value.map((entry: unknown) => redactResponse(entry, apiKey));
	if (!value || typeof value !== "object") return value;

	return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => {
		const normalized = key.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
		// 保留布尔或计数等状态字段，剔除凭证、原始报文和 Cookie 字典。
		if (key === "has_password" && typeof entry === "boolean") return [[key, entry]];
		const safeCookieMetadata = (key === "cookie_count" && typeof entry === "number") ||
			(key === "cookies_rotated" && typeof entry === "boolean") ||
			(key === "essential_cookies" && Array.isArray(entry) &&
				entry.every((name: unknown) => typeof name === "string" && /^(?:__Host-)?hatch_[a-z_]+$/.test(name)));
		if ((!safeCookieMetadata && normalized.includes("cookie")) ||
			/^(?:host)?hatch|password$|apikey$|token$|secret$|authorization$|^headers$|^raw$|^key$/.test(normalized)) {
			return [];
		}
		if (diagnosticFields.has(key) && entry && (typeof entry === "string" || typeof entry === "object")) {
			// 上游异常文本可能包含会话或代理信息，即使外层 HTTP 状态为 200。
			return [[key, "请在 Muse 节点查看详细信息"]];
		}
		return [[key, redactResponse(entry, apiKey)]];
	}));
}

function upstreamError(status: number, upstreamDetail?: string): AppError {
	const known: Record<number, [string, string]> = {
		400: ["muse_pool_upstream_invalid_request", "Muse 节点拒绝该操作，请检查参数或账号状态"],
		404: ["muse_pool_upstream_not_found", "Muse 节点未找到该资源"],
		409: ["muse_pool_upstream_conflict", "Muse 节点资源忙，请稍后刷新状态"],
		422: ["muse_pool_upstream_validation", "Muse 节点未通过参数校验，请检查提交内容"],
		429: ["muse_pool_upstream_rate_limited", "Muse 节点请求过于频繁"],
	};
	const details = {
		upstreamStatus: status,
		...(upstreamDetail ? { upstreamDetail } : {}),
	};
	const mapped = known[status];
	if (mapped) {
		return new AppError(mapped[1], { status, code: mapped[0], details });
	}
	// 401/403 按真实状态码透传（EXP-67，AC-1/RISK-3）：管理面依赖 401 识别
	// 「转发凭证失效」（如 rotate 后未同步 .env），折算 502 会掩盖根因。
	const authError = status === 401 || status === 403;
	return new AppError(
		authError
			? status === 401
				? "Muse 节点鉴权失败：转发凭证无效或已轮换，请检查管理 Key 配置"
				: "Muse 节点拒绝访问：转发凭证无此操作权限"
			: "Muse 节点操作失败",
		{
			status: authError ? status : 502,
			code: authError ? "muse_pool_upstream_auth" : "muse_pool_upstream_error",
			details,
		},
	);
}

/** 上游非 2xx 时尽量带回一条脱敏后的原因文本（管理面排障用），读不到就省略。 */
async function readUpstreamDetail(response: Response, node: MusePoolNode): Promise<string | undefined> {
	try {
		const text = (await response.text()).trim();
		if (!text) return undefined;
		let detail: unknown = text;
		try {
			const body = JSON.parse(text) as { detail?: unknown; message?: unknown };
			detail = typeof body.detail === "string" && body.detail.trim()
				? body.detail
				: typeof body.message === "string" && body.message.trim()
				? body.message
				: undefined;
		} catch {
			// 非 JSON 响应体保留原始文本（仍会过脱敏）。
		}
		if (typeof detail !== "string" || !detail.trim()) return undefined;
		const redacted = redactResponse(redactResponse(detail, node.adminApiKey), node.apiKey);
		return typeof redacted === "string" && redacted.trim()
			? redacted.length > 300 ? `${redacted.slice(0, 300)}…` : redacted
			: undefined;
	} catch {
		return undefined;
	}
}

/** 掩码口径（EXP-67 契约）：前 4 + **** + 后 4；不足 8 位整体掩码；空值表示未配置。 */
export function maskSecretKey(key: string): string {
	const trimmed = key.trim();
	if (!trimmed) return "";
	return trimmed.length >= 8 ? `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}` : "****";
}

export async function requestMusePool(
	node: MusePoolNode,
	request: MusePoolRequest,
	options?: {
		beforeRedact?: (payload: Record<string, unknown>) => Record<string, unknown>;
		// EXP-84 H-01 / N-1：管理面出站注入 X-Request-ID（与 X-API-Key 管理凭证
		// 并列，互不干扰）。调用方持有请求上下文时传 c 的 requestId；后台
		// （pool-health 等）不传——头缺席，muse2api 侧按 H-02 自生成。
		requestId?: string;
	},
): Promise<unknown> {
	const url = new URL(node.baseUrl);
	url.pathname = `${url.pathname.replace(/\/+$/, "")}/admin${request.path}`;
	url.search = request.query?.toString() ?? "";
	const timeout = AbortSignal.timeout(request.timeoutMs ?? 30_000);
	const signal = request.signal ? AbortSignal.any([timeout, request.signal]) : timeout;

	let response: Response;
	try {
		response = await tracedFetch("muse2api", url, {
			method: request.method,
			headers: {
				"Accept": "application/json",
				// EXP-84 H-01 / N-1：管理面转发携带请求 ID（≤128，同 ensureRequestId 口径）
				...muse2apiHeader(options?.requestId),
				// 管理面凭证（EXP-66 阶段 1）：只取 adminApiKey，relay（生成面
				// readMusePoolRelay）仍取 node.apiKey，两链路互不串凭证。
				"X-API-Key": node.adminApiKey,
				...(request.body !== undefined ? { "Content-Type": "application/json" } : {}),
			},
			body: request.body === undefined ? undefined : JSON.stringify(request.body),
			redirect: "manual",
			signal,
		}, { requestId: options?.requestId });
	} catch {
		throw transportError(timeout);
	}

	if (!response.ok) {
		throw upstreamError(response.status, await readUpstreamDetail(response, node));
	}

	let payload: unknown;
	try {
		payload = await response.json();
	} catch {
		if (signal.aborted) throw transportError(timeout);
	}
	if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
		throw new AppError("Muse 节点返回无效的 JSON 对象", {
			status: 502, code: "muse_pool_upstream_response",
		});
	}
	// Key 管理面（EXP-67）：beforeRedact 先把上游原始凭证替换为掩码形态——
	// redactResponse 对 apikey 字段是无条件剔除，事后无法补写。
	const record = payload as Record<string, unknown>;
	const prepared = options?.beforeRedact ? options.beforeRedact(record) : record;
	// 双凭证脱敏：管理响应可能同时含生成 Key（/admin/apikey 接入信息）与转发
	// 凭证字面值，两把都掩掉。
	return redactResponse(redactResponse(prepared, node.adminApiKey), node.apiKey);
}

/** GET /admin/apikey 掩码视图：上游返回原始生成 Key，转发层只输出 api_key_masked（契约 §端点 A）。 */
export async function fetchMusePoolApiKey(
	node: MusePoolNode,
	opts?: { requestId?: string },
): Promise<unknown> {
	return requestMusePool(node, { method: "GET", path: "/apikey" }, {
		requestId: opts?.requestId,
		beforeRedact: (payload) => {
			const raw = typeof payload.api_key === "string" ? payload.api_key : "";
			const { api_key: _rawKey, ...rest } = payload;
			return { ...rest, api_key_masked: maskSecretKey(raw) };
		},
	});
}

/** POST /admin/apikey/rotate：env 管理模式下上游固定 409，这里换成可操作口径（契约 §端点 B）。 */
export async function rotateMusePoolApiKey(
	node: MusePoolNode,
	opts?: { requestId?: string },
): Promise<unknown> {
	try {
		return await requestMusePool(node, { method: "POST", path: "/apikey/rotate" }, {
			requestId: opts?.requestId,
			// 成功响应含新旧两把原始 Key（api_key / previous），转发层只保留掩码形态；
			// 上游 message 属代码内静态文案，复制为 notice（message 键会被脱敏策略折叠）。
			beforeRedact: (payload) => {
				const raw = typeof payload.api_key === "string" ? payload.api_key : "";
				const previous = typeof payload.previous === "string" ? payload.previous : "";
				const message = typeof payload.message === "string" ? payload.message : "";
				const { api_key: _rawKey, previous: _prev, message: _msg, ...rest } = payload;
				return {
					...rest,
					api_key_masked: maskSecretKey(raw),
					previous_masked: maskSecretKey(previous),
					notice: message ||
						"新 Key 已在 muse2api 生效；hono 与 worker 侧仍持旧凭证，须更新部署 .env 并按 muse2api/api/3 worker/agents-bridge 六容器一次重建口径重启后恢复",
				};
			},
		});
	} catch (error) {
		const details = error instanceof AppError && error.details && typeof error.details === "object"
			? error.details as { upstreamStatus?: unknown }
			: undefined;
		if (error instanceof AppError && details?.upstreamStatus === 409) {
			// 改造版 rotate 的 409 只有「密钥由部署环境管理」一种语义；通用映射文案
			// （资源忙）不适用，替换为可操作口径（生成 Key 消费面 = 六容器，契约 §5.3），
			// 原始原因保留在 details.upstreamDetail。
			throw new AppError(
				"密钥由部署环境 .env 统一管理，无法在线轮换：请更新部署 .env 中生成 Key 后，按 muse2api/api/3 worker/agents-bridge 六容器一次重建口径重启生效",
				{ status: 409, code: "muse_pool_rotate_env_managed", details: error.details },
			);
		}
		throw error;
	}
}

function transportError(timeout: AbortSignal): AppError {
	return timeout.aborted
		? new AppError("Muse 节点响应超时", { status: 504, code: "muse_pool_upstream_timeout" })
		: new AppError("Muse 节点连接中断或不可用", { status: 502, code: "muse_pool_upstream_unavailable" });
}
