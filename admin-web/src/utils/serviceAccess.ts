import { ApiError } from '@/api/http'

/**
 * EXP-67 Key 管理面（api-contract.md v2）前端视图模型与纯函数。
 *
 * 覆盖契约 §四.A/§四.B/§四.C：
 * - 接入地址以 hono 网关自身 /v1 路径为准（上游地址仅核对用）；
 * - rotate 409（当前部署常态）渲染 message + 六容器重建步骤卡，不重试、无「一键成功」语义；
 * - rotate 200（非当前部署形态）展示新旧掩码 + notice，并提示按契约 §5.3 完成同步；
 * - 错误处置：401 unauthorized 跳登录、403 forbidden 非 admin、
 *   401 muse_pool_upstream_auth 提示「管理凭证失效」。
 */

export interface MuseApiKeyInfo {
  api_key_masked: string
  base_url?: string
  models_url?: string
  media_url?: string
}

export interface MuseApiKeyRotateResult {
  ok: boolean
  api_key_masked: string
  previous_masked: string
  notice: string
}

/** 契约 §四.C 前端处置分类。 */
export type KeyAccessErrorKind = 'auth' | 'forbidden' | 'upstream_auth' | 'generic'

export interface KeyAccessErrorView {
  kind: KeyAccessErrorKind
  title: string
  hint?: string
}

/** 接入端点（以 hono 网关源拼接，契约 §四.A）。 */
export interface AccessEndpoint {
  label: string
  path: string
  url: string
}

export function resolveGatewayOrigin(apiBase: string, locationOrigin: string): string {
  const base = (apiBase || '').trim().replace(/\/+$/, '')
  // 默认同源 /api（开发代理或 Nginx 转发至 hono），网关源即页面源。
  if (!base || base === '/api') return locationOrigin
  try {
    if (/^https?:\/\//i.test(base)) return new URL(base).origin
  } catch {
    // 非法配置回退页面源
  }
  return locationOrigin
}

export function buildGatewayEndpoints(origin: string): AccessEndpoint[] {
  const base = origin.replace(/\/+$/, '')
  return [
    { label: 'API Base', path: '/v1', url: `${base}/v1` },
    { label: 'Models', path: '/v1/models', url: `${base}/v1/models` },
    { label: 'Media', path: '/v1/media/{name}', url: `${base}/v1/media/{name}` },
  ]
}

export function describeKeyAccessError(err: unknown): KeyAccessErrorView {
  if (err instanceof ApiError) {
    if (err.status === 401 && err.code === 'unauthorized') {
      return { kind: 'auth', title: '登录已过期', hint: '请重新登录后再操作' }
    }
    if (err.status === 403 && err.code === 'forbidden') {
      return { kind: 'forbidden', title: '需要管理员权限', hint: '当前账号无 hono admin 角色，无法管理生成 Key' }
    }
    if (err.code === 'muse_pool_upstream_auth') {
      return {
        kind: 'upstream_auth',
        title: '管理凭证失效',
        hint: '号池转发凭证无效或已轮换未同步：典型场景为 rotate 后部署 .env 未按「六容器一次重建」口径同步，请核对部署 .env 与容器重建状态',
      }
    }
  }
  const message = err instanceof Error && err.message ? err.message : '请求失败，请稍后重试'
  return { kind: 'generic', title: message }
}

export interface RotateStep {
  title: string
  code?: string
}

/**
 * 契约 §5.3 生成 Key 轮换标准时序（运维步骤卡，409 与 200 分支共用）。
 * `completed`：rotate 已在上游生效（200 分支），步骤 2-3 是「同步」动作；
 * 否则（409 分支）步骤 1-3 是完整的运维操作。
 */
export function buildRotateSyncSteps(completed: boolean): RotateStep[] {
  return [
    {
      title: completed
        ? '已生成新 Key（新 Key 已在 muse2api 生效，本步骤可跳过）'
        : '生成新 Key：openssl rand -hex 24，保留 m2a_ 前缀',
      code: completed ? undefined : 'openssl rand -hex 24',
    },
    {
      title: '编辑部署目录 .env 生成面段（不动 MUSE2API_ADMIN_KEY 管理面段）',
      code: 'MUSE2API_API_KEY=m2a_<新生成 Key>',
    },
    {
      title: '六容器一次重建（生成 Key 全部消费面：muse2api / api / 3 worker / agents-bridge）',
      code: 'docker compose up -d muse2api api credit-finalizer-worker workflow-runtime-worker async-image-worker agents-bridge',
    },
    {
      title: '低峰执行：重建窗口内请求以连接失败 / 502 / 504 表现；新旧交替瞬间可能出现 401 muse_pool_upstream_auth，属预期',
    },
    {
      title: '持久性：新 Key 已落 .env，hono / worker 后续任意重启依旧生效，事实源不漂移',
    },
  ]
}

export interface RotateOutcome {
  /** 'env-managed' = 409 常态分支；'completed' = 200 成功分支（须完成同步）。 */
  type: 'env-managed' | 'completed'
  message: string
  newMasked?: string
  previousMasked?: string
  upstreamStatus?: number
}

/** 从 rotate 调用结果构造结果卡视图模型：409 → 指引卡，200 → 新旧掩码 + 同步提示。 */
export function buildRotateOutcome(
  result: MuseApiKeyRotateResult | null,
  error: unknown,
): RotateOutcome | null {
  if (result && result.ok) {
    return {
      type: 'completed',
      message: result.notice || '已生成新 Key 并立即生效；旧 Key 已失效，请更新下游项目',
      newMasked: result.api_key_masked,
      previousMasked: result.previous_masked,
    }
  }
  if (error instanceof ApiError && error.status === 409) {
    // 409 响应体 = hono 全局错误结构（契约 §四.B 形态 1）：
    // { message, error, code, details: { upstreamStatus, upstreamDetail? }, terminal }。
    // ApiError.details 即响应体，upstreamStatus 可能在 details.details（嵌套）或 details 顶层。
    const body = (error.details && typeof error.details === 'object' ? error.details : {}) as {
      upstreamStatus?: unknown
      details?: { upstreamStatus?: unknown }
    }
    const upstreamStatus
      = typeof body.details?.upstreamStatus === 'number'
        ? body.details.upstreamStatus
        : typeof body.upstreamStatus === 'number'
          ? body.upstreamStatus
          : undefined
    return {
      type: 'env-managed',
      message: error.message,
      upstreamStatus,
    }
  }
  return null
}
