import React from 'react'
import { IconArrowUpRight, IconHistory, IconPhotoVideo, IconPlus, IconRefresh } from '@tabler/icons-react'
import {
  getHomeChatSession, listHomeChatSessions, listTaskInbox,
  type ChatSessionSummaryDto, type PublicConversationSessionDto, type TaskInboxItemDto,
} from '../api/server'
import { isHttpAssetUrl } from './homeComposerModel'

const MEDIA_KINDS = new Set(['text_to_image', 'image_edit', 'text_to_video', 'image_to_video', 'video_edit', 'video_enhance', 'image_remove_bg'])
const STATUS_LABEL = { queued: '排队中', running: '生成中', succeeded: '已完成', failed: '失败' }

type MediaAsset = { type: string | null; url: string; thumbnailUrl?: string | null; title?: string | null }

export function HomeMedia({ assets }: { assets: readonly MediaAsset[] }): JSX.Element | null {
  const viewable = assets.filter((asset) => isHttpAssetUrl(asset.url))
  if (!viewable.length) return null
  return (
    <div className="somnia-media">
      {viewable.map((asset) => {
        if (asset.type === 'video') return <video key={asset.url} src={asset.url} poster={asset.thumbnailUrl || undefined} preload="metadata" controls playsInline />
        if (asset.type === 'audio') return <audio key={asset.url} src={asset.url} preload="none" controls />
        if (asset.type !== 'image') return null
        return <a key={asset.url} href={asset.url} target="_blank" rel="noreferrer"><img src={asset.url} alt={asset.title || '生成图像'} loading="lazy" /></a>
      })}
    </div>
  )
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date)
}

function GenerationRow({ task }: { task: TaskInboxItemDto }): JSX.Element {
  const kind = task.kind.includes('video') ? '视频' : '图片'
  return (
    <details className="somnia-activity__generation">
      <summary>
        <span className="somnia-activity__line"><strong>{task.prompt || `${kind}生成`}</strong><IconArrowUpRight size={15} /></span>
        <span className={`somnia-activity__meta somnia-activity__meta--${task.status}`}>{kind} · {STATUS_LABEL[task.status]} · {formatDate(task.updatedAt)}</span>
      </summary>
      {task.errorMessage ? <p className="somnia-error">{task.errorMessage}</p> : null}
      <HomeMedia assets={task.assets} />
      {task.status === 'succeeded' && !task.assets.length ? <p className="somnia-activity__meta">该任务没有可预览的资产。</p> : null}
    </details>
  )
}

type ActivityTab = 'sessions' | 'generations'

export function HomeActivity(props: {
  authenticated: boolean
  initialTab: ActivityTab
  revision: number
  busy: boolean
  sessionKey: string | null
  onSession: (session: PublicConversationSessionDto | null) => void
  onRequestLogin: () => void
  onLoadingSession: (loading: boolean) => void
}): JSX.Element {
  const { authenticated, busy, sessionKey, revision, onSession, onLoadingSession } = props
  const [tab, setTab] = React.useState<ActivityTab>(props.initialTab)
  const [sessions, setSessions] = React.useState<ChatSessionSummaryDto[]>([])
  const [tasks, setTasks] = React.useState<TaskInboxItemDto[]>([])
  const [cursor, setCursor] = React.useState<string | null>(null)
  const [pageCursor, setPageCursor] = React.useState<string | null>(null)
  const [reload, setReload] = React.useState(0)
  const [loading, setLoading] = React.useState(authenticated)
  const [opening, setOpening] = React.useState<string | null>(null)
  const [error, setError] = React.useState('')
  const [sessionError, setSessionError] = React.useState('')
  const detailRequest = React.useRef<AbortController | null>(null)

  React.useEffect(() => () => detailRequest.current?.abort(), [])

  React.useEffect(() => {
    if (!authenticated) return
    const request = new AbortController()
    setLoading(true)
    setError('')
    const load = async () => {
      try {
        if (tab === 'sessions') {
          const items = await listHomeChatSessions(request.signal)
          if (!request.signal.aborted) setSessions(items)
        } else {
          const page = await listTaskInbox({ cursor: pageCursor, limit: 30, signal: request.signal })
          if (request.signal.aborted) return
          const media = page.items.filter((item) => MEDIA_KINDS.has(item.kind))
          setTasks((current) => pageCursor ? [...current, ...media.filter((item) => !current.some((saved) => saved.taskId === item.taskId))] : media)
          setCursor(page.nextCursor)
        }
      } catch (reason: unknown) {
        if (!request.signal.aborted) setError(reason instanceof Error ? reason.message : '读取记录失败')
      } finally {
        if (!request.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => request.abort()
  }, [authenticated, tab, pageCursor, reload, revision])

  const reloadActivity = () => {
    setPageCursor(null)
    setReload((value) => value + 1)
  }

  async function openSession(key: string) {
    if (busy || detailRequest.current) return
    const request = new AbortController()
    detailRequest.current = request
    setOpening(key)
    onLoadingSession(true)
    setSessionError('')
    try {
      const session = await getHomeChatSession(key, request.signal)
      if (!request.signal.aborted) onSession(session)
    } catch (reason: unknown) {
      if (!request.signal.aborted) setSessionError(reason instanceof Error ? reason.message : '打开会话失败')
    } finally {
      detailRequest.current = null
      if (!request.signal.aborted) {
        setOpening(null)
        onLoadingSession(false)
      }
    }
  }

  return (
    <aside className="somnia-activity" aria-label="创作记录">
      <div className="somnia-activity__heading">
        <h2>创作记录</h2>
        {authenticated && <button className="somnia-icon-button" type="button" title="刷新记录" aria-label="刷新记录" disabled={loading} onClick={reloadActivity}><IconRefresh size={18} /></button>}
      </div>
      <nav className="somnia-activity__tabs" aria-label="记录类型">
        <button type="button" aria-pressed={tab === 'sessions'} onClick={() => { setTab('sessions'); setPageCursor(null) }}><IconHistory size={16} />最近会话</button>
        <button type="button" aria-pressed={tab === 'generations'} onClick={() => { setTab('generations'); setPageCursor(null) }}><IconPhotoVideo size={16} />生成记录</button>
      </nav>
      {!authenticated ? (
        <div className="somnia-activity__empty"><p>登录后查看你的{tab === 'sessions' ? '对话' : '图片与视频'}。</p><button className="somnia-text-button" type="button" onClick={props.onRequestLogin}>登录</button></div>
      ) : (
        <>
          {loading && <p className="somnia-activity__meta" role="status">正在加载记录…</p>}
          {error && <p className="somnia-error" role="alert">{error} <button type="button" className="somnia-text-button" onClick={() => setReload((value) => value + 1)}>重试</button></p>}
          {tab === 'sessions' ? (
            <>
              <button className="somnia-new-session" type="button" disabled={busy || opening !== null} onClick={() => { setSessionError(''); onSession(null) }}><IconPlus size={17} />新建会话</button>
              {sessionError && <p className="somnia-error" role="alert">{sessionError}</p>}
              {sessions.map((session) => (
                <button
                  key={session.sessionKey} className="somnia-activity__session" type="button"
                  aria-current={sessionKey === session.sessionKey ? 'true' : undefined}
                  disabled={busy || opening !== null} onClick={() => void openSession(session.sessionKey)}
                >
                  <strong>{session.firstUserMessage || '未命名会话'}</strong>
                  <span className="somnia-activity__meta">{opening === session.sessionKey ? '正在打开…' : formatDate(session.updatedAt)}</span>
                </button>
              ))}
              {!loading && !error && !sessions.length && <p className="somnia-activity__empty">发出第一条消息后，会话会出现在这里。</p>}
            </>
          ) : (
            <>
              {tasks.map((task) => <GenerationRow key={task.taskId} task={task} />)}
              {!loading && !error && !tasks.length && <p className="somnia-activity__empty">{cursor ? '这一页暂无图片或视频任务。' : '图片和视频生成任务会出现在这里。'}</p>}
              {cursor && <button type="button" className="somnia-text-button" disabled={loading} onClick={() => setPageCursor(cursor)}>加载更多</button>}
            </>
          )}
        </>
      )}
    </aside>
  )
}
