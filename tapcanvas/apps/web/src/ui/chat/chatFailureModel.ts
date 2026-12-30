import { maskChatRequestId } from './replyDisposition'

export type ChatFailureCardTone = 'error' | 'cancelled'

export type ChatFailureCardModel = {
  tone: ChatFailureCardTone
  title: string
  reason: string
  detail: string
  requestId: string
}

const FAILURE_PREFIX_RE =
  /^(?:小\s*T\s*当前回合(?:失败|异常终止)[：:]\s*|本轮执行失败[：:，,]?\s*|执行失败[：:，,]?\s*|（错误）\s*|\(错误\)\s*)/

const TRAILING_REQUEST_ID_RE = /\s*[（(]\s*请求\s*ID\s*[：:]\s*([^）)\n]+?)\s*[）)]\s*$/i
const INLINE_REQUEST_ID_RE = /(?:请求\s*ID|request[_\s-]?id)\s*[：:]\s*([^\s，。；;）)]+)/i
const PLACEHOLDER_FAILURE_RE = /^本轮执行失败[，,]?\s*未返回可用回复[。.]?$/

export function normalizeChatRequestId(raw: unknown): string {
  const value = String(raw || '').trim()
  if (!value) return ''
  if (value.includes('…') || value.includes('...')) return value
  return maskChatRequestId(value)
}

export function extractChatRequestId(text: string): string {
  const raw = String(text || '')
  const trailing = raw.match(TRAILING_REQUEST_ID_RE)
  if (trailing) return normalizeChatRequestId(trailing[1])
  const inline = raw.match(INLINE_REQUEST_ID_RE)
  return inline ? normalizeChatRequestId(inline[1]) : ''
}

function stripVerdictPrefix(summary: string): string {
  return summary.replace(/^(?:执行失败|部分完成)[：:]\s*/, '').trim()
}

/**
 * Recognizes a terminal assistant failure/cancel reply and splits it into a
 * structured card: human-readable Chinese reason, optional technical detail,
 * and a masked request id. Returns null when the message carries real content
 * (i.e. the failure is only a verdict banner on top of a substantive reply).
 */
export function resolveChatFailureCard(
  message: {
    role: string
    content: string
    kind?: string
    logicalTaskStatus?: string
    turnVerdict?: { status: string; reasons: string[] } | null
  },
  verdictSummary?: string | null,
): ChatFailureCardModel | null {
  if (message.role !== 'assistant') return null
  const raw = String(message.content || '').trim()
  const hasFailureText = FAILURE_PREFIX_RE.test(raw)
  const failedTurn = message.logicalTaskStatus === 'failed' || message.turnVerdict?.status === 'failed'
  const cancelled = message.logicalTaskStatus === 'cancelled' || /^(?:已中断|本轮已中断|本轮已停止)/.test(raw)
  const failed = failedTurn || cancelled || message.kind === 'error' || hasFailureText
  if (!failed) return null

  let text = raw
  let requestId = ''
  const trailing = text.match(TRAILING_REQUEST_ID_RE)
  if (trailing) {
    requestId = normalizeChatRequestId(trailing[1])
    text = text.slice(0, trailing.index).trim()
  }
  if (!requestId) {
    const inline = text.match(INLINE_REQUEST_ID_RE)
    if (inline) {
      requestId = normalizeChatRequestId(inline[1])
      text = text.replace(inline[0], '').trim()
    }
  }

  const isPlaceholder = !raw || PLACEHOLDER_FAILURE_RE.test(raw)
  if (!hasFailureText && !isPlaceholder) {
    if (cancelled && !failedTurn) {
      return {
        tone: 'cancelled',
        title: '本轮已停止',
        reason: raw || '本轮执行已停止',
        detail: '',
        requestId,
      }
    }
    // Failed verdict layered over real assistant content: let the verdict
    // banner and markdown body speak instead of replacing the answer.
    return null
  }

  const stripped = text.replace(FAILURE_PREFIX_RE, '').trim()
  let reason = stripped
  let detail = ''
  const newlineIndex = stripped.indexOf('\n')
  if (newlineIndex >= 0) {
    reason = stripped.slice(0, newlineIndex).trim()
    detail = stripped.slice(newlineIndex + 1).trim()
  }
  if (isPlaceholder || /^未返回可用回复[。.]?$/.test(reason)) {
    reason = stripVerdictPrefix(String(verdictSummary || '')) || '本轮没有形成有效结果'
  }
  if (!reason) {
    reason = cancelled ? '本轮执行已停止' : '本轮执行未形成有效结果'
  }
  return {
    tone: cancelled ? 'cancelled' : 'error',
    title: cancelled ? '本轮已停止' : '本轮执行失败',
    reason,
    detail,
    requestId,
  }
}
