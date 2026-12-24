import React from 'react'
import {
  IconAlertCircle,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconDownload,
  IconLayoutGridAdd,
  IconPencil,
  IconQuote,
  IconRefresh,
} from '@tabler/icons-react'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import { toast } from '../ui/toast'
import { HomeMedia } from './HomeMedia'
import type { HomeTurn } from './homeConversation'

function AssistantHead(): JSX.Element {
  return (
    <div className="somnia-assistant__head">
      <SomniaBrandMark className="somnia-assistant__avatar" size={28} />
      <span className="somnia-assistant__name">小 T</span>
    </div>
  )
}

function UserMessage({ turn }: { turn: HomeTurn }): JSX.Element | null {
  if (!turn.user.content && !turn.user.referenceUrls.length) return null
  return (
    <div className="somnia-user">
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
    </div>
  )
}

function AssistantMessage({ turn, busy, onRetry, onEdit, onQuote, onOpenInCanvas }: {
  turn: HomeTurn
  busy: boolean
  onRetry: (turnId: string) => void
  onEdit: (turnId: string) => void
  onQuote: (turnId: string) => void
  onOpenInCanvas: (turn: HomeTurn) => void
}): JSX.Element {
  const { assistant, request } = turn
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const failed = assistant.status === 'failed'

  if (assistant.status === 'pending') {
    return (
      <div className="somnia-assistant">
        <AssistantHead />
        <div className="somnia-assistant__pending" role="status">
          <span className="somnia-dots" aria-hidden="true"><i /><i /><i /></span>
          <span>{assistant.statusMessage}</span>
        </div>
        {request.mode === 'chat' ? null : <div className="somnia-skeleton" aria-hidden="true" />}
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
          <span>{assistant.content}</span>
        </div>
      ) : null}
      <HomeMedia assets={assistant.assets} />
      {request.mode === 'video' && video ? (
        <div className="somnia-assistant__media-actions">
          <a className="somnia-action somnia-action--primary" href={video.url} target="_blank" rel="noreferrer" download>
            <IconDownload size={14} stroke={1.9} />下载视频
          </a>
          <button className="somnia-action" type="button" onClick={() => onOpenInCanvas(turn)}>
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
}): JSX.Element {
  return (
    <div className="somnia-thread">
      {props.loading && !props.turns.length ? <p className="somnia-thread__note" role="status">正在加载会话…</p> : null}
      {props.turns.map((turn) => (
        <article key={turn.id} className="somnia-turn">
          <UserMessage turn={turn} />
          <AssistantMessage
            turn={turn}
            busy={props.busy}
            onRetry={props.onRetry}
            onEdit={props.onEdit}
            onQuote={props.onQuote}
            onOpenInCanvas={props.onOpenInCanvas}
          />
        </article>
      ))}
    </div>
  )
}
