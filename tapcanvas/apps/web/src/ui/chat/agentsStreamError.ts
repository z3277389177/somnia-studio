import type { AgentsChatStreamEvent } from '../../api/server'
import { appendMaskedRequestId, formatChatFailureMessage } from './replyDisposition'

type AgentsStreamErrorPayload = Extract<AgentsChatStreamEvent, { event: 'error' }>['data']

function trimString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function formatUnknown(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function extractDetailsSummary(details: unknown): string {
  if (typeof details === 'undefined' || details === null) return ''
  if (typeof details === 'string') return details.trim()
  if (typeof details !== 'object' || Array.isArray(details)) return formatUnknown(details)
  const record = details as Record<string, unknown>
  const reason = trimString(record.reason)
  const payloadPreview = trimString(record.payloadPreview)
  const modelKey = trimString(record.modelKey)
  const enabledVideoModelKeys = Array.isArray(record.enabledVideoModelKeys)
    ? record.enabledVideoModelKeys.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    : []
  if (modelKey || enabledVideoModelKeys.length > 0) {
    const modelFact = modelKey ? `模型键=${modelKey}` : ''
    const availableFact = enabledVideoModelKeys.length > 0
      ? `当前可执行视频模型=${enabledVideoModelKeys.join('、')}`
      : '当前可执行视频模型=无'
    return [modelFact, availableFact].filter(Boolean).join('；')
  }
  if (reason && payloadPreview) return `${reason} | payload=${payloadPreview}`
  if (reason) return reason
  if (payloadPreview) return `payload=${payloadPreview}`
  return formatUnknown(details)
}

/**
 * 这些错误的 message 本身就是给用户看的完整说明，附加 code=/details 只会变成噪音。
 * chat_turn_protected_inflight：成片回合在飞、本条消息未发送（见 chat-turn-inflight.ts）。
 */
const SELF_EXPLANATORY_ERROR_CODES = new Set(['chat_turn_protected_inflight'])

const HIDDEN_INTERNAL_ERROR_CODES = new Set([
  'deepseek_harness_provider_error',
  'deepseek_harness_turn_incomplete',
  'deepseek_harness_turn_failed',
  'deepseek_harness_bridge_failed',
  'deepseek_harness_process_restarted',
])

export function formatAgentsStreamErrorMessage(payload: AgentsStreamErrorPayload): string {
  const rawMessage = trimString(payload.message)
  const code = trimString(payload.code)
  const detailsRecord = payload.details && typeof payload.details === 'object' && !Array.isArray(payload.details)
    ? payload.details as Record<string, unknown>
    : null
  const requestId = detailsRecord?.requestId ?? detailsRecord?.traceId
  const translated = rawMessage
    ? formatChatFailureMessage(rawMessage)
    : (code ? formatChatFailureMessage(code) : '')
  const message = translated || '对话流失败'
  if (code && SELF_EXPLANATORY_ERROR_CODES.has(code)) {
    return appendMaskedRequestId(message, requestId)
  }
  const hideDiagnostics = HIDDEN_INTERNAL_ERROR_CODES.has(code)
    || Boolean(rawMessage && translated !== rawMessage)
  if (hideDiagnostics) return appendMaskedRequestId(message, requestId)
  const detailSummary = extractDetailsSummary(payload.details)
  const joined = [
    message,
    code ? `code=${code}` : '',
    detailSummary && detailSummary !== message ? detailSummary : '',
  ].filter(Boolean).join('\n')
  return appendMaskedRequestId(joined, requestId)
}
