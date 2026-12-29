import React from 'react'
import { IconAlertTriangle, IconCheck, IconChevronDown, IconCopy, IconRefresh } from '@tabler/icons-react'
import { toast } from '../toast'
import type { ChatFailureCardModel } from './chatFailureModel'

export function ChatFailureCard({
  model,
  onRetry,
  retryDisabled,
}: {
  model: ChatFailureCardModel
  onRetry?: () => void
  retryDisabled?: boolean
}): JSX.Element {
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const copyTimerRef = React.useRef<number | null>(null)
  const hasDetail = Boolean(model.requestId || model.detail)

  React.useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
  }, [])

  async function copyRequestId() {
    if (!model.requestId) return
    try {
      await navigator.clipboard.writeText(model.requestId)
      setCopied(true)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast('复制失败', 'error')
    }
  }

  return (
    <div className={`tc-ai-chat-failure tc-ai-chat-failure--${model.tone}`} role="alert">
      <div className="tc-ai-chat-failure__head">
        <IconAlertTriangle className="tc-ai-chat-failure__icon" size={15} stroke={1.9} aria-hidden="true" />
        <div className="tc-ai-chat-failure__body">
          <div className="tc-ai-chat-failure__title">{model.title}</div>
          <div className="tc-ai-chat-failure__reason">{model.reason}</div>
        </div>
      </div>
      {(onRetry || hasDetail) ? (
        <div className="tc-ai-chat-failure__actions">
          {onRetry ? (
            <button
              type="button"
              className="tc-ai-chat-failure__btn tc-ai-chat-failure__btn--primary"
              disabled={retryDisabled}
              onClick={onRetry}
            >
              <IconRefresh size={13} stroke={2} aria-hidden="true" />
              <span>重新生成</span>
            </button>
          ) : null}
          {hasDetail ? (
            <button
              type="button"
              className="tc-ai-chat-failure__btn"
              aria-expanded={detailOpen}
              onClick={() => setDetailOpen((open) => !open)}
            >
              <IconChevronDown
                className={`tc-ai-chat-failure__chevron${detailOpen ? ' is-open' : ''}`}
                size={13}
                stroke={2}
                aria-hidden="true"
              />
              <span>{detailOpen ? '收起详情' : '查看详情'}</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {detailOpen ? (
        <div className="tc-ai-chat-failure__detail">
          {model.requestId ? (
            <div className="tc-ai-chat-failure__detail-row">
              <span className="tc-ai-chat-failure__detail-label">请求 ID</span>
              <code className="tc-ai-chat-failure__detail-value">{model.requestId}</code>
              <button
                type="button"
                className="tc-ai-chat-failure__copy"
                aria-label={copied ? '请求 ID 已复制' : '复制请求 ID'}
                title={copied ? '已复制' : '复制请求 ID'}
                onClick={() => void copyRequestId()}
              >
                {copied
                  ? <IconCheck size={12} stroke={2.2} aria-hidden="true" />
                  : <IconCopy size={12} stroke={1.9} aria-hidden="true" />}
              </button>
            </div>
          ) : null}
          {model.detail ? (
            <div className="tc-ai-chat-failure__detail-row">
              <span className="tc-ai-chat-failure__detail-label">技术详情</span>
              <span className="tc-ai-chat-failure__detail-plain">{model.detail}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
