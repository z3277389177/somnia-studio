import React from 'react'
import { IconAlertTriangle, IconCheck, IconChevronDown, IconCopy, IconRefresh } from '@tabler/icons-react'
import { TRACE_CODE_LABEL } from '../../utils/traceCode'
import { toast } from '../toast'
import type { ChatFailureCardModel } from './chatFailureModel'

function TraceRow({
  label,
  display,
  copyValue,
}: {
  label: string
  display: string
  copyValue: string
}): JSX.Element {
  const [copied, setCopied] = React.useState(false)
  const timerRef = React.useRef<number | null>(null)

  React.useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
  }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyValue)
      setCopied(true)
      toast(`${TRACE_CODE_LABEL}已复制`, 'success')
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast('复制失败', 'error')
    }
  }

  return (
    <div className="tc-ai-chat-failure__detail-row">
      <span className="tc-ai-chat-failure__detail-label">{label}</span>
      <code className="tc-ai-chat-failure__detail-value">{display}</code>
      <button
        type="button"
        className="tc-ai-chat-failure__copy"
        aria-label={copied ? `${label}已复制` : `复制${label}`}
        title={copied ? '已复制' : `复制${label}`}
        onClick={() => void copy()}
      >
        {copied
          ? <IconCheck size={12} stroke={2.2} aria-hidden="true" />
          : <IconCopy size={12} stroke={1.9} aria-hidden="true" />}
      </button>
    </div>
  )
}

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
  const hasTrace = Boolean(model.requestId || model.turnId)
  const hasActionRow = Boolean(onRetry || model.detail)

  return (
    <div className={`tc-ai-chat-failure tc-ai-chat-failure--${model.tone}`} role="alert">
      <div className="tc-ai-chat-failure__head">
        <IconAlertTriangle className="tc-ai-chat-failure__icon" size={15} stroke={1.9} aria-hidden="true" />
        <div className="tc-ai-chat-failure__body">
          <div className="tc-ai-chat-failure__title">{model.title}</div>
          <div className="tc-ai-chat-failure__reason">{model.reason}</div>
        </div>
      </div>
      {hasActionRow ? (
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
          {model.detail ? (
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
      {detailOpen && model.detail ? (
        <div className="tc-ai-chat-failure__detail">
          <div className="tc-ai-chat-failure__detail-row">
            <span className="tc-ai-chat-failure__detail-label">技术详情</span>
            <span className="tc-ai-chat-failure__detail-plain">{model.detail}</span>
          </div>
        </div>
      ) : null}
      {hasTrace ? (
        <div className="tc-ai-chat-failure__detail tc-ai-chat-failure__trace">
          {model.requestId ? (
            <TraceRow
              label={TRACE_CODE_LABEL}
              display={model.requestId}
              copyValue={model.rawRequestId || model.requestId}
            />
          ) : null}
          {model.turnId ? (
            <TraceRow label="回合 ID" display={model.turnId} copyValue={model.rawTurnId || model.turnId} />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
