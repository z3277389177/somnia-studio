// 全链路追踪码的前端统一格式：消息文本携带完整 ID（如 fe_… / public-chat-turn:…），
// 展示时按需遮蔽中段，复制时始终使用完整 ID 以便在管理端「日志与排障 → 请求追踪」一键还原。

export const TRACE_CODE_LABEL = '追踪码'

const TRACE_SUFFIX_RE = /\s*（追踪码：([^）\n]+)）\s*$/
const MAX_TRACE_ID_LENGTH = 256

export function normalizeTraceId(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_TRACE_ID_LENGTH) return ''
  return trimmed
}

/** 展示用简短追踪码：`public-chat-turn:14da1fd2…7d0952` / `fe_1a2b3c4d…9f0e1d` */
export function maskTraceCode(raw: unknown): string {
  const id = normalizeTraceId(raw)
  if (!id) return ''
  const colon = id.lastIndexOf(':')
  const prefix = colon >= 0 ? id.slice(0, colon + 1) : ''
  const tail = colon >= 0 ? id.slice(colon + 1) : id
  if (tail.length <= 16) return id
  return `${prefix}${tail.slice(0, 8)}…${tail.slice(-6)}`
}

export function appendTraceCode(message: string, rawId: unknown): string {
  const base = String(message || '').trim()
  const id = normalizeTraceId(rawId)
  if (!base || !id || TRACE_SUFFIX_RE.test(base)) return base
  return `${base}（${TRACE_CODE_LABEL}：${id}）`
}

export function splitTraceCode(message: string): { text: string; code: string } {
  const raw = String(message || '')
  const match = raw.match(TRACE_SUFFIX_RE)
  if (!match) return { text: raw, code: '' }
  return { text: raw.slice(0, match.index).trimEnd(), code: match[1].trim() }
}

/** 展示文案：把消息里的完整追踪码替换成简短形式。 */
export function formatTraceMessage(message: string): string {
  const { text, code } = splitTraceCode(message)
  if (!code) return String(message || '')
  return appendTraceCode(text, maskTraceCode(code))
}

export function traceIdFromError(error: unknown): string {
  if (!error || typeof error !== 'object') return ''
  const record = error as Record<string, unknown>
  const details = record.details && typeof record.details === 'object'
    ? record.details as Record<string, unknown>
    : null
  const direct =
    normalizeTraceId(record.requestId) ||
    normalizeTraceId(record.traceId) ||
    normalizeTraceId(record.turnId) ||
    normalizeTraceId(details?.requestId)
  if (direct) return direct
  const message = typeof record.message === 'string' ? record.message : ''
  return splitTraceCode(message).code
}

export function traceCodeFromText(text: string): string {
  return splitTraceCode(text).code
}

/** 从响应（JSON 体 / details / 响应头 / fetch 拦截器标记）中取完整追踪码。 */
export function readResponseTraceId(r: unknown, body: unknown): string {
  const record = body && typeof body === 'object' ? body as Record<string, unknown> : null
  const details = record && record.details && typeof record.details === 'object'
    ? record.details as Record<string, unknown>
    : null
  const fromBody = normalizeTraceId(record?.requestId) || normalizeTraceId(details?.requestId)
  if (fromBody) return fromBody
  const headers = r && typeof r === 'object'
    ? (r as { headers?: { get?: (name: string) => string | null } }).headers
    : null
  const fromHeader =
    normalizeTraceId(headers?.get?.('x-trace-id')) ||
    normalizeTraceId(headers?.get?.('x-request-id'))
  if (fromHeader) return fromHeader
  return normalizeTraceId((r as { __tapTraceId?: unknown } | null)?.__tapTraceId)
}
