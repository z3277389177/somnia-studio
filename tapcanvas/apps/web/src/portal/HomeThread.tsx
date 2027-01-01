import React from 'react'
import {
  IconAlertCircle,
  IconCheck,
  IconCoins,
  IconChevronDown,
  IconCopy,
  IconLayoutGridAdd,
  IconPencil,
  IconQuote,
  IconRefresh,
  IconX,
} from '@tabler/icons-react'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import { toast } from '../ui/toast'
import { TraceErrorText } from '../ui/TraceErrorText'
import { HomeMedia } from './HomeMedia'
import { HomeMarkdown } from './HomeMarkdown'
import type { HomeTurn } from './homeConversation'
import { formatWaitSeconds } from './homeGenerationQueue'
import { requestPricing } from './accountCenterBridge'

function AssistantHead(): JSX.Element {
  return (
    <div className="somnia-assistant__head">
      <SomniaBrandMark className="somnia-assistant__avatar" size={28} />
      <span className="somnia-assistant__name">小 T</span>
    </div>
  )
}

// 满 3 秒才显示计时，不显示毫秒。
function WaitTimer({ startedAt }: { startedAt?: number }): JSX.Element | null {
  const [, refresh] = React.useState(0)
  React.useEffect(() => {
    if (typeof startedAt !== 'number') return
    const timer = window.setInterval(() => refresh((value) => value + 1), 500)
    return () => window.clearInterval(timer)
  }, [startedAt])
  if (typeof startedAt !== 'number') return null
  const label = formatWaitSeconds(Date.now() - startedAt)
  if (!label) return null
  return <span className="somnia-assistant__timer">{label}</span>
}

function UserMessage({ turn, onEdit, onCancelTurn }: {
  turn: HomeTurn
  onEdit: (turnId: string) => void
  onCancelTurn?: (turnId: string) => void
}): JSX.Element | null {
  if (!turn.user.content && !turn.user.referenceUrls.length) return null
  const queued = turn.assistant.status === 'queued'
  return (
    <div className={`somnia-user${queued ? ' is-queued' : ''}`}>
      {turn.user.referenceUrls.length ? (
        <div className="somnia-user__refs">
          {turn.user.referenceUrls.map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              <img src={url} alt="参考图" loading="lazy" />
            </a>
          ))}
        </div>
      ) : null}
      {turn.user.content ? <div className="somnia-user__bubble">{turn.user.content}</div> : null}
      {queued ? (
        <div className="somnia-user__queue">
          <span>排队中 · 第 {turn.assistant.queuePosition ?? 1} 位</span>
          <span className="somnia-user__queue-tools">
            <button
              type="button"
              className="somnia-user__queue-tool"
              aria-label="编辑排队消息"
              title="编辑"
              onClick={() => onEdit(turn.id)}
            >
              <IconPencil size={13} stroke={1.9} aria-hidden="true" />
            </button>
            {onCancelTurn ? (
              <button
                type="button"
                className="somnia-user__queue-tool"
                aria-label="取消排队消息"
                title="取消"
                onClick={() => onCancelTurn(turn.id)}
              >
                <IconX size={13} stroke={2} aria-hidden="true" />
              </button>
            ) : null}
          </span>
        </div>
      ) : null}
    </div>
  )
}

function AssistantMessage({ turn, busy, onRetry, onEdit, onQuote, onOpenInCanvas, onCancelTurn }: {
  turn: HomeTurn
  busy: boolean
  onRetry: (turnId: string) => void
  onEdit: (turnId: string) => void
  onQuote: (turnId: string) => void
  onOpenInCanvas: (turn: HomeTurn) => void
  onCancelTurn?: (turnId: string) => void
}): JSX.Element {
  const { assistant, request } = turn
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const failed = assistant.status === 'failed'
  const insufficientBalance = failed && /积分不足|余额不足|insufficient_credits|insufficient_balance/i.test(assistant.content)

  if (assistant.status === 'queued') {
    return <></>
  }

  if (assistant.status === 'pending') {
    const streaming = Boolean(assistant.content)
    return (
      <div className="somnia-assistant">
        <AssistantHead />
        {streaming ? (
          <div className="somnia-assistant__content"><HomeMarkdown content={assistant.content} /></div>
        ) : null}
        <div className="somnia-assistant__pending" role="status">
          {!streaming ? <span className="somnia-dots" aria-hidden="true"><i /><i /><i /></span> : null}
          <span>{assistant.statusMessage}</span>
          {!streaming && !assistant.detached ? <WaitTimer startedAt={assistant.startedAt} /> : null}
        </div>
        {request.mode !== 'chat' && !assistant.detached ? <div className="somnia-skeleton" aria-hidden="true" /> : null}
        {!assistant.detached && onCancelTurn ? (
          <div className="somnia-assistant__actions">
            <button type="button" className="somnia-action" onClick={() => onCancelTurn(turn.id)}>
              {request.mode === 'chat' ? '停止' : '停止等待'}
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(assistant.content)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast('复制失败', 'error')
    }
  }

  const images = assistant.assets.filter((asset) => asset.type === 'image').map((asset) => asset.url)
  const video = assistant.assets.find((asset) => asset.type === 'video')

  return (
    <div className={`somnia-assistant${failed ? ' is-failed' : ''}`}>
      <AssistantHead />
      {assistant.content ? (
        <div className="somnia-assistant__content">
          {failed ? <IconAlertCircle className="somnia-assistant__alert" size={16} stroke={1.9} aria-hidden="true" /> : null}
          {failed
            ? (
              <TraceErrorText
                className="somnia-assistant__plain"
                message={assistant.content}
                traceCode={assistant.traceCode}
                turnId={assistant.turnId}
              />
            )
            : <HomeMarkdown content={assistant.content} />}
        </div>
      ) : null}
      <HomeMedia assets={assistant.assets} />
      {request.mode === 'video' && video ? (
        <div className="somnia-assistant__media-actions">
          <button className="somnia-action somnia-action--primary" type="button" onClick={() => onOpenInCanvas(turn)}>
            <IconLayoutGridAdd size={14} stroke={1.9} />转入画布
          </button>
        </div>
      ) : request.mode === 'image' && images.length ? (
        <div className="somnia-assistant__media-actions">
          <button className="somnia-action somnia-action--primary" type="button" onClick={() => onOpenInCanvas(turn)}>
            <IconLayoutGridAdd size={14} stroke={1.9} />转入画布
          </button>
        </div>
      ) : null}
      <div className="somnia-assistant__actions">
        {assistant.detail.length ? (
          <button
            className="somnia-action" type="button" aria-expanded={detailOpen}
            onClick={() => setDetailOpen((current) => !current)}
          >
            <IconChevronDown className={`somnia-action__chevron${detailOpen ? ' is-open' : ''}`} size={14} stroke={2} />
            {detailOpen ? '收起技术详情' : '查看技术详情'}
          </button>
        ) : null}
        {turn.user.content ? (
          <button className="somnia-action" type="button" disabled={busy} onClick={() => onEdit(turn.id)}>
            <IconPencil size={14} stroke={1.9} />编辑后重发
          </button>
        ) : null}
        {failed && assistant.retryable ? (
          <button className="somnia-action somnia-action--primary" type="button" disabled={busy} onClick={() => onRetry(turn.id)}>
            <IconRefresh size={14} stroke={2} />重试
          </button>
        ) : null}
        {insufficientBalance ? (
          <button className="somnia-action somnia-action--primary" type="button" disabled={busy} onClick={() => requestPricing()}>
            <IconCoins size={14} stroke={1.9} />去充值
          </button>
        ) : null}
        {!failed && assistant.content ? (
          <>
            <button className="somnia-action" type="button" disabled={busy} onClick={() => onQuote(turn.id)}>
              <IconQuote size={14} stroke={1.9} />引用
            </button>
            <button className="somnia-action" type="button" onClick={() => void copy()}>
              {copied ? <IconCheck size={14} stroke={2.2} /> : <IconCopy size={14} stroke={1.9} />}
              {copied ? '已复制' : '复制'}
            </button>
          </>
        ) : null}
      </div>
      {detailOpen ? (
        <dl className="somnia-assistant__detail">
          {assistant.detail.map((item) => (
            <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

// 居中阅读列内的消息流：用户消息右对齐气泡，小 T 回复左对齐开放式布局。
export function HomeThread(props: {
  turns: readonly HomeTurn[]
  loading: boolean
  busy: boolean
  onRetry: (turnId: string) => void
  onEdit: (turnId: string) => void
  onQuote: (turnId: string) => void
  onOpenInCanvas: (turn: HomeTurn) => void
  onCancelTurn?: (turnId: string) => void
}): JSX.Element {
  return (
    <div className="somnia-thread">
      {props.loading && !props.turns.length ? <p className="somnia-thread__note" role="status">正在加载会话…</p> : null}
      {props.turns.map((turn) => (
        <article key={turn.id} className="somnia-turn">
          <UserMessage turn={turn} onEdit={props.onEdit} onCancelTurn={props.onCancelTurn} />
          <AssistantMessage
            turn={turn}
            busy={props.busy}
            onRetry={props.onRetry}
            onEdit={props.onEdit}
            onQuote={props.onQuote}
            onOpenInCanvas={props.onOpenInCanvas}
            onCancelTurn={props.onCancelTurn}
          />
        </article>
      ))}
    </div>
  )
}
