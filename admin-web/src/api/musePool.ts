import { ApiError, apiRequest, resolveUrl } from './http'

export interface MuseProxyInput {
  server: string
  username?: string
  password?: string | null
}

export interface MuseProxyConfig extends MuseProxyInput {
  has_password?: boolean
}

export interface MuseProxyStatus {
  ok: boolean
  proxy_configured?: boolean
  proxy_reachable?: boolean
  exit_ip?: string | null
  session_ok?: boolean
  workspace_status?: number | null
  message?: string
  checked_at?: number | string | null
  tested_saved_proxy?: boolean
}

export interface MuseQuotaInfo {
  found?: boolean
  source?: string | null
  plan?: string | null
  weekly_reset?: string | null
  weekly_reset_at?: number | string | null
  weekly_used_pct?: number | null
  quota_status?: string | null
  extra_used_pct?: number | null
  extra_left?: string | null
  extra_expires?: string | null
  raw?: unknown
  checked_at?: number | string | null
}

export interface MuseAccount {
  id: string
  label?: string
  enabled: boolean
  ok: boolean | null
  note?: string | null
  created_at?: number | string | null
  checked_at?: number | string | null
  synced_at?: number | string | null
  last_used?: number | string | null
  last_keepalive?: number | string | null
  use_count?: number
  cookie_count?: number
  essential_ok?: boolean
  expires_at?: number | string | null
  sess_expires_at?: number | string | null
  onetap_expires_at?: number | string | null
  one_tap_ready?: boolean
  one_tap_due?: boolean
  proxy?: MuseProxyConfig | null
  proxy_status?: MuseProxyStatus | null
  quota?: MuseQuotaInfo | null
  video_enabled?: boolean
  video_24h_count?: number
  video_24h_sec?: number
  video_7d_count?: number
  video_7d_sec?: number
  video_recovering_24h_sec?: number
  video_cycle_reset_at?: number | string | null
  video_cooldown_until?: number | string | null
  video_cooldown_left?: number | null
  video_cooldown_reason?: string | null
  consecutive_failures?: number
  cooldown_until?: number | string | null
  cooldown_left?: number | null
  cooldown_reason?: string | null
  last_probe_at?: number | string | null
  probe_result?: string | null
}

export interface MuseAccountStats {
  total: number
  enabled: number
  disabled: number
  healthy: number
  error: number
  expiring: number
  expired: number
  cooldown?: number
}

export interface MuseTaskItem {
  id: string
  kind?: string
  prompt?: string
  size?: string
  status: 'queued' | 'processing' | 'completed' | 'failed' | string
  progress?: number | null
  account?: string | null
  attempt?: number | null
  created_at?: number | string | null
  started_at?: number | string | null
  updated_at?: number | string | null
  elapsed?: number | null
  total_elapsed?: number | null
  error?: string | null
  last_error?: string | null
  result?: unknown
}

export interface MuseNodeInfo {
  id: string
  name?: string
  baseUrl?: string
  enabled?: boolean
  default?: boolean
}

export interface MusePoolStatusResponse {
  nodeId?: string
  nodes?: MuseNodeInfo[]
  accounts: MuseAccount[]
  stats: MuseAccountStats
  generation_queue?: { queue_timeout: number }
  tasks?: MuseTaskItem[]
  media_count?: number
  browser_running?: boolean
  transport?: string | null
  noise_available?: boolean
  rust_worker?: boolean
  rust_active_tasks?: number
  warm_noise_conns?: number
  max_concurrency?: number
  browser_fallback_count?: number
  essential_cookies?: string[]
  base_url?: string
  config?: Record<string, unknown>
}

export interface MuseKeepaliveStatus {
  running: boolean
  last_run: number | string | null
  last_result: {
    checked_at?: number | string
    refreshed_count?: number
    skipped_count?: number
    refreshed?: Array<Record<string, unknown>>
    skipped?: Array<{ id?: string; label?: string; reason?: string }>
  } | null
  next_run: number | string | null
}

const PREFIX = '/admin/muse-pool'

function nodeQuery(nodeId?: string) {
  return nodeId ? { nodeId } : undefined
}

export function getMusePoolStatus(nodeId?: string) {
  return apiRequest<MusePoolStatusResponse>(`${PREFIX}/status`, { query: nodeQuery(nodeId) })
}

export function getMuseKeepaliveStatus(nodeId?: string) {
  return apiRequest<MuseKeepaliveStatus>(`${PREFIX}/keepalive/status`, { query: nodeQuery(nodeId) })
}

export function importMuseAccounts(
  payload: {
    label?: string
    cookies?: Record<string, string>
    cookie_header?: string
    batch?: string
    proxy?: MuseProxyInput | null
  },
  nodeId?: string,
) {
  return apiRequest<{ added: Array<{ id: string; label?: string; cookie_count?: number }>; count: number; warning?: string }>(
    `${PREFIX}/accounts`,
    { method: 'POST', query: nodeQuery(nodeId), body: payload },
  )
}

export function patchMuseAccount(
  aid: string,
  payload: { label?: string; enabled?: boolean; proxy?: MuseProxyInput | null },
  nodeId?: string,
) {
  return apiRequest<MuseAccount>(`${PREFIX}/accounts/${encodeURIComponent(aid)}`, {
    method: 'PATCH',
    query: nodeQuery(nodeId),
    body: payload,
  })
}

export function deleteMuseAccount(aid: string, nodeId?: string) {
  return apiRequest<{ deleted: boolean; id: string }>(`${PREFIX}/accounts/${encodeURIComponent(aid)}`, {
    method: 'DELETE',
    query: nodeQuery(nodeId),
  })
}

export function updateMuseAccountCookies(
  aid: string,
  payload: { cookies?: Record<string, string>; cookie_header?: string },
  nodeId?: string,
) {
  return apiRequest<{ ok: boolean; id: string; cookie_count?: number }>(
    `${PREFIX}/accounts/${encodeURIComponent(aid)}/cookies`,
    { method: 'POST', query: nodeQuery(nodeId), body: payload },
  )
}

export function testMuseAccount(aid: string, nodeId?: string) {
  return apiRequest<{ ok: boolean; message?: string; quota?: MuseQuotaInfo }>(
    `${PREFIX}/accounts/${encodeURIComponent(aid)}/test`,
    { method: 'POST', query: nodeQuery(nodeId) },
  )
}

export function reloginMuseAccount(aid: string, nodeId?: string) {
  return apiRequest<{ ok: boolean; message?: string; quota?: MuseQuotaInfo }>(
    `${PREFIX}/accounts/${encodeURIComponent(aid)}/relogin`,
    { method: 'POST', query: nodeQuery(nodeId) },
  )
}

export function testMuseAccountProxy(aid: string, proxy?: MuseProxyInput, nodeId?: string) {
  return apiRequest<MuseProxyStatus>(`${PREFIX}/accounts/${encodeURIComponent(aid)}/proxy/test`, {
    method: 'POST',
    query: nodeQuery(nodeId),
    body: proxy ? { proxy } : undefined,
  })
}

export function fetchMuseAccountQuota(aid: string, nodeId?: string) {
  return apiRequest<MuseQuotaInfo>(`${PREFIX}/accounts/${encodeURIComponent(aid)}/quota`, {
    method: 'POST',
    query: nodeQuery(nodeId),
  })
}

export function fetchMusePoolQuota(nodeId?: string) {
  return apiRequest<MuseQuotaInfo>(`${PREFIX}/quota`, {
    method: 'POST',
    query: nodeQuery(nodeId),
  })
}

export function clearMuseAccountCooldown(aid: string, nodeId?: string) {
  return apiRequest<{ ok: boolean }>(`${PREFIX}/accounts/${encodeURIComponent(aid)}/clear-cooldown`, {
    method: 'POST',
    query: nodeQuery(nodeId),
  })
}

export function triggerMuseAllKeepalive(force = true, nodeId?: string) {
  return apiRequest<Record<string, unknown>>(`${PREFIX}/accounts/keepalive`, {
    method: 'POST',
    query: { ...(nodeQuery(nodeId) || {}), force },
  })
}

export function triggerMuseAccountKeepalive(aid: string, nodeId?: string) {
  return apiRequest<Record<string, unknown>>(`${PREFIX}/accounts/${encodeURIComponent(aid)}/keepalive`, {
    method: 'POST',
    query: nodeQuery(nodeId),
  })
}

export function getMuseGenerationQueue(nodeId?: string) {
  return apiRequest<{ queue_timeout: number }>(`${PREFIX}/generation-queue`, {
    query: nodeQuery(nodeId),
  })
}

export function updateMuseGenerationQueue(queue_timeout: number, nodeId?: string) {
  return apiRequest<{ queue_timeout: number }>(`${PREFIX}/generation-queue`, {
    method: 'PUT',
    query: nodeQuery(nodeId),
    body: { queue_timeout },
  })
}

export function listMuseTasks(limit = 50, nodeId?: string) {
  return apiRequest<{ tasks: MuseTaskItem[] }>(`${PREFIX}/tasks`, {
    query: { ...(nodeQuery(nodeId) || {}), limit },
  })
}

export function deleteMuseTask(tid: string, nodeId?: string) {
  return apiRequest<{ deleted: boolean }>(`${PREFIX}/tasks/${encodeURIComponent(tid)}`, {
    method: 'DELETE',
    query: nodeQuery(nodeId),
  })
}

export function clearMuseTasks(keep = 0, nodeId?: string) {
  return apiRequest<{ removed: number }>(`${PREFIX}/tasks/clear`, {
    method: 'POST',
    query: nodeQuery(nodeId),
    body: { keep },
  })
}

// ---------------- Key 管理面（EXP-67，契约 §二/§四.A/§四.B） ----------------

/** GET /apikey 接入信息：仅掩码形态，原始 api_key 不出现在响应（契约 §三）。 */
export interface MuseApiKeyInfo {
  api_key_masked: string
  /** 以下为上游按其 MUSE2API_PUBLIC_BASE 拼接的接入 URL，可为空串；仅核对用。 */
  base_url?: string
  models_url?: string
  media_url?: string
}

/** POST /apikey/rotate 形态 2（上游 409 条件不成立时）成功响应；形态 1 走 409 错误（契约 §四.B）。 */
export interface MuseApiKeyRotateResult {
  ok: boolean
  api_key_masked: string
  previous_masked: string
  notice: string
}

export function getMuseApiKey() {
  return apiRequest<MuseApiKeyInfo>(`${PREFIX}/apikey`)
}

/**
 * rotate 每次调用产生一次真实轮换（非幂等），调用方必须先二次确认。
 * 当前部署形态（env+Docker）下上游固定 409：ApiError(status=409, code=muse_pool_rotate_env_managed)，
 * 展示指引、不重试（契约 §5.3.6）。
 */
export function rotateMuseApiKey() {
  return apiRequest<MuseApiKeyRotateResult>(`${PREFIX}/apikey/rotate`, { method: 'POST' })
}

// ---------------- 浏览器扩展导入（CESH-110） ----------------

/** POST /extension/token：15 分钟有效的短时令牌与一键连接码，仅用于扩展导入接口。 */
export interface MuseExtensionToken {
  token: string
  expiresAt: string
  importUrl: string
  connectCode: string
}

export const MUSE_EXTENSION_ZIP_FILENAME = 'somnia-muse-cookie-extension.zip'

/** origin 为扩展回传 Cookie 的目标管理端源，默认当前页面源（兼容 :5176 / :41004 / :41014 与 HTTPS 域名）。 */
export function createMuseExtensionToken(origin: string = window.location.origin) {
  return apiRequest<MuseExtensionToken>(`${PREFIX}/extension/token`, {
    method: 'POST',
    body: { origin },
  })
}

export function getMuseExtensionDownloadUrl() {
  return resolveUrl(`${PREFIX}/extension.zip`)
}

/** 扩展安装包需登录态，走同源 fetch 取回后以附件保存，避免 401 时打开 JSON 页面。 */
export async function downloadMuseExtensionZip() {
  const res = await fetch(getMuseExtensionDownloadUrl(), { credentials: 'include' })
  if (res.status === 401) throw new ApiError('登录已过期，请刷新页面后重试', 401)
  if (!res.ok) throw new ApiError(`下载失败 (${res.status})`, res.status)
  const href = URL.createObjectURL(await res.blob())
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = MUSE_EXTENSION_ZIP_FILENAME
  anchor.click()
  URL.revokeObjectURL(href)
}
