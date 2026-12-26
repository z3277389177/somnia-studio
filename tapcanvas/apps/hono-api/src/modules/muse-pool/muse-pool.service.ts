import { fetchWithHttpDebugLog } from "../../httpDebugLog";
import { AppError } from "../../middleware/error";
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
		response = await fetchWithHttpDebugLog(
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

function upstreamError(status: number): AppError {
	const known: Record<number, [string, string]> = {
		400: ["muse_pool_upstream_invalid_request", "Muse 节点拒绝该操作，请检查参数或账号状态"],
		404: ["muse_pool_upstream_not_found", "Muse 节点未找到该资源"],
		409: ["muse_pool_upstream_conflict", "Muse 节点资源忙，请稍后刷新状态"],
		422: ["muse_pool_upstream_validation", "Muse 节点未通过参数校验，请检查提交内容"],
		429: ["muse_pool_upstream_rate_limited", "Muse 节点请求过于频繁"],
	};
	const mapped = known[status];
	if (mapped) {
		return new AppError(mapped[1], { status, code: mapped[0] });
	}
	const authError = status === 401 || status === 403;
	return new AppError(authError ? "Muse 节点鉴权或账号会话校验失败" : "Muse 节点操作失败", {
		status: 502,
		code: authError ? "muse_pool_upstream_auth" : "muse_pool_upstream_error",
		details: { upstreamStatus: status },
	});
}

export async function requestMusePool(node: MusePoolNode, request: MusePoolRequest): Promise<unknown> {
	const url = new URL(node.baseUrl);
	url.pathname = `${url.pathname.replace(/\/+$/, "")}/admin${request.path}`;
	url.search = request.query?.toString() ?? "";
	const timeout = AbortSignal.timeout(request.timeoutMs ?? 30_000);
	const signal = request.signal ? AbortSignal.any([timeout, request.signal]) : timeout;

	let response: Response;
	try {
		response = await fetch(url, {
			method: request.method,
			headers: {
				"Accept": "application/json",
				// 管理面凭证（EXP-66 阶段 1）：只取 adminApiKey，relay（生成面
				// readMusePoolRelay）仍取 node.apiKey，两链路互不串凭证。
				"X-API-Key": node.adminApiKey,
				...(request.body !== undefined ? { "Content-Type": "application/json" } : {}),
			},
			body: request.body === undefined ? undefined : JSON.stringify(request.body),
			redirect: "manual",
			signal,
		});
	} catch {
		throw transportError(timeout);
	}

	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		throw upstreamError(response.status);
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
	// 双凭证脱敏：管理响应可能同时含生成 Key（/admin/apikey 接入信息）与转发
	// 凭证字面值，两把都掩掉。
	return redactResponse(redactResponse(payload, node.adminApiKey), node.apiKey);
}

function transportError(timeout: AbortSignal): AppError {
	return timeout.aborted
		? new AppError("Muse 节点响应超时", { status: 504, code: "muse_pool_upstream_timeout" })
		: new AppError("Muse 节点连接中断或不可用", { status: 502, code: "muse_pool_upstream_unavailable" });
}
