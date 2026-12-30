import React from 'react'
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconRefresh,
  IconX,
} from '@tabler/icons-react'
import { toast } from '../toast'
import { extractChatRequestId, normalizeChatRequestId } from './chatFailureModel'
import { useChatSyncAlertStore } from './chatSyncAlertStore'

type AlertEntry = {
  key: string
  title: string
  hint: string
  message: string
  detail: string
  requestId: string
  retry?: () => void | Promise<unknown>
}

function isRecoveryScopeRejected(message: string): boolean {
  return /作用域|画布已切换|目标挂起回合|会话.*变化|\bscope\b/i.test(message)
}

export function ChatSyncAlertBar({
  sessionKey,
  turnStatusError,
  resumeError = null,
  turnStateUncertain,
  onRefreshTurnStatus,
}: {
  sessionKey: string
  turnStatusError: Error | null
  resumeError?: Error | null
  turnStateUncertain: boolean
  onRefreshTurnStatus: () => Promise<unknown> | void
}): JSX.Element | null {
  const executionSync = useChatSyncAlertStore((state) => state.executionSync)
  const clearExecutionSync = useChatSyncAlertStore((state) => state.clearExecutionSync)
  const [detailsOpen, setDetailsOpen] = React.useState(false)
  const [dismissedSignature, setDismissedSignature] = React.useState('')
  const [retrying, setRetrying] = React.useState(false)
  const [copiedKey, setCopiedKey] = React.useState('')
  const copyTimerRef = React.useRef<number | null>(null)

  React.useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
  }, [])

  const entries = React.useMemo<AlertEntry[]>(() => {
    const list: AlertEntry[] = []
    if (resumeError) {
      const message = String(resumeError.message || '').trim() || '上次执行恢复已停止'
      list.push({
        key: 'turn-resume',
        title: '已停止恢复',
        hint: isRecoveryScopeRejected(message) ? '会话作用域已变化，点击重试' : '点击重试继续上次执行',
        message,
        detail: '',
        requestId: extractChatRequestId(message),
        retry: onRefreshTurnStatus,
      })
    }
    if (executionSync) {
      const message = String(executionSync.message || '').trim()
      const detail = String(executionSync.detail || '').trim()
      list.push({
        key: 'execution-sync',
        title: '执行状态同步失败',
        hint: '画布执行状态暂时无法刷新，当前画面不受影响',
        message: message || '执行状态同步失败',
        detail: detail && detail !== message ? detail : '',
        requestId: normalizeChatRequestId(executionSync.requestId) || extractChatRequestId(message),
        retry: executionSync.retry,
      })
    }
    if (turnStatusError) {
      const message = String(turnStatusError.message || '').trim() || '任务状态同步失败'
      list.push({
        key: 'turn-status',
        title: '任务状态同步失败',
        hint: '当前回合状态暂时无法确认，发送时会自动重新判定',
        message,
        detail: '',
        requestId: extractChatRequestId(message),
        retry: onRefreshTurnStatus,
      })
    } else if (turnStateUncertain) {
      list.push({
        key: 'turn-uncertain',
        title: '上次执行状态待确认',
        hint: '尚未读取到上一次任务的最终状态，可重新读取确认',
        message: '上一次执行状态尚未确认',
        detail: '',
        requestId: '',
        retry: onRefreshTurnStatus,
      })
    }
    return list
  }, [executionSync, onRefreshTurnStatus, resumeError, turnStateUncertain, turnStatusError])

  const signature = React.useMemo(
    () => `${sessionKey}|${entries.map((entry) => `${entry.key}:${entry.message}`).join('|')}`,
    [entries, sessionKey],
  )
  if (!entries.length || dismissedSignature === signature) return null

  const title = entries.length === 1 ? entries[0].title : '状态同步暂时不可用'
  const summary = entries.length === 1
    ? entries[0].hint
    : `${entries.length} 项状态同步异常，可展开查看并重试`
  const hasDetails = entries.some((entry) => entry.message || entry.detail || entry.requestId)
  const retryable = entries.filter((entry) => typeof entry.retry === 'function')

  async function handleRetry() {
    if (retrying || !retryable.length) return
    setRetrying(true)
    try {
      await Promise.allSettled(retryable.map((entry) => Promise.resolve(entry.retry?.())))
    } finally {
      setRetrying(false)
    }
  }

  function handleClose() {
    setDismissedSignature(signature)
    clearExecutionSync()
  }

  async function copyRequestId(entry: AlertEntry) {
    if (!entry.requestId) return
    try {
      await navigator.clipboard.writeText(entry.requestId)
      setCopiedKey(entry.key)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(''), 1500)
    } catch {
      toast('复制失败', 'error')
    }
  }

  return (
    <div className="tc-ai-chat-alert" role="status">
      <div className="tc-ai-chat-alert__main">
        <IconAlertTriangle className="tc-ai-chat-alert__icon" size={15} stroke={1.9} aria-hidden="true" />
        <div className="tc-ai-chat-alert__copy">
          <span className="tc-ai-chat-alert__title">{title}</span>
          <span className="tc-ai-chat-alert__summary">{summary}</span>
        </div>
        <div className="tc-ai-chat-alert__actions">
          {hasDetails ? (
            <button
              type="button"
              className="tc-ai-chat-alert__btn"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((open) => !open)}
            >
              <IconChevronDown
                className={`tc-ai-chat-alert__chevron${detailsOpen ? ' is-open' : ''}`}
                size={13}
                stroke={2}
                aria-hidden="true"
              />
              <span>{detailsOpen ? '收起' : '详情'}</span>
            </button>
          ) : null}
          {retryable.length > 0 ? (
            <button
              type="button"
              className="tc-ai-chat-alert__btn tc-ai-chat-alert__btn--retry"
              disabled={retrying}
              aria-label="重新同步状态"
              onClick={() => void handleRetry()}
            >
              <IconRefresh className={retrying ? 'is-spinning' : undefined} size={13} stroke={2} aria-hidden="true" />
              <span>{retrying ? '重试中' : '重试'}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="tc-ai-chat-alert__btn tc-ai-chat-alert__icon-btn"
            aria-label="关闭同步提示"
            title="关闭"
            onClick={handleClose}
          >
            <IconX size={14} stroke={2} aria-hidden="true" />
          </button>
        </div>
      </div>
      {detailsOpen ? (
        <div className="tc-ai-chat-alert__detail">
          {entries.map((entry) => (
            <div key={entry.key} className="tc-ai-chat-alert__detail-item">
              {entries.length > 1 ? <div className="tc-ai-chat-alert__detail-title">{entry.title}</div> : null}
              {entry.message ? <div className="tc-ai-chat-alert__detail-text">{entry.message}</div> : null}
              {entry.detail ? <div className="tc-ai-chat-alert__detail-text">{entry.detail}</div> : null}
              {entry.requestId ? (
                <div className="tc-ai-chat-alert__detail-row">
                  <span className="tc-ai-chat-alert__detail-label">请求 ID</span>
                  <code className="tc-ai-chat-alert__detail-value">{entry.requestId}</code>
                  <button
                    type="button"
                    className="tc-ai-chat-alert__copy-btn"
                    aria-label={copiedKey === entry.key ? '请求 ID 已复制' : '复制请求 ID'}
                    title={copiedKey === entry.key ? '已复制' : '复制请求 ID'}
                    onClick={() => void copyRequestId(entry)}
                  >
                    {copiedKey === entry.key
                      ? <IconCheck size={12} stroke={2.2} aria-hidden="true" />
                      : <IconCopy size={12} stroke={1.9} aria-hidden="true" />}
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
