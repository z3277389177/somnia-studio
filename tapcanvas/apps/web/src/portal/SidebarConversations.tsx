import React from 'react'
import { IconPencil, IconTrash } from '@tabler/icons-react'
import type { HomeChatSessionSummaryDto } from '../api/server'
import { toast } from '../ui/toast'
import { homeSessionTitle } from './homeConversation'
import { hasInFlightQueueTurns } from './homeGenerationQueue'
import { useHomeGenerationStore } from './homeGenerationStore'
import { useHomeSessionsStore } from './homeSessionsStore'
import { useHomeSessions } from './useHomeSessions'
import { markOnboardingStep } from './onboardingProgress'

function SidebarConversationRename({ session, title, rename, onDone }: {
  session: HomeChatSessionSummaryDto
  title: string
  rename: (sessionKey: string, title: string) => Promise<void>
  onDone: () => void
}): JSX.Element {
  const [draft, setDraft] = React.useState(title)
  // 回车提交后输入框失焦还会再触发一次，用标记保证一次编辑只提交一次。
  const settled = React.useRef(false)
  const composing = React.useRef(false)

  async function commit(): Promise<void> {
    if (settled.current) return
    settled.current = true
    onDone()
    const next = draft.trim()
    if (!next || next === title) return
    try {
      await rename(session.sessionKey, next)
    } catch (reason: unknown) {
      toast(reason instanceof Error ? reason.message : '重命名对话失败', 'error')
    }
  }

  // 不用表单的隐式提交：中文输入法里按回车是确认候选词，只有非合成态的回车才保存。
  return (
    <div className="somnia-sidebar__session is-editing">
      <input
        className="somnia-sidebar__session-input"
        aria-label="会话标题"
        value={draft}
        maxLength={120}
        autoFocus
        onChange={(event) => setDraft(event.target.value)}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            settled.current = true
            onDone()
          }
        }}
      />
    </div>
  )
}

// 左侧栏常驻的「最近对话」：当前会话高亮，悬停或聚焦时出现重命名与删除。
export function SidebarConversations({ activeKey, onOpen }: {
  activeKey: string | null
  onOpen: (sessionKey: string) => void
}): JSX.Element {
  const items = useHomeSessionsStore((state) => state.items)
  const loading = useHomeSessionsStore((state) => state.loading)
  const ready = useHomeSessionsStore((state) => state.ready)
  const error = useHomeSessionsStore((state) => state.error)
  const turnsBySession = useHomeGenerationStore((state) => state.turnsBySession)
  // rename 与 remove 直接传给行内编辑组件：那个组件不能自己再调一次本 hook，
  // 否则输入框一挂载就会重新拉取列表，可能用旧数据盖掉刚保存的标题。
  const { rename, remove } = useHomeSessions()
  const [editing, setEditing] = React.useState<HomeChatSessionSummaryDto | null>(null)
  const [deleting, setDeleting] = React.useState<HomeChatSessionSummaryDto | null>(null)
  const [saving, setSaving] = React.useState(false)
  const locked = saving

  // 已经有对话的老用户，「启航进度」的首次对话直接记为完成。
  React.useEffect(() => {
    if (items.length) markOnboardingStep('first-chat')
  }, [items.length])

  async function confirmDelete(): Promise<void> {
    if (!deleting) return
    setSaving(true)
    try {
      await remove(deleting.sessionKey)
    } catch (reason: unknown) {
      toast(reason instanceof Error ? reason.message : '删除对话失败', 'error')
    } finally {
      setSaving(false)
      setDeleting(null)
    }
  }

  return (
    <section className="somnia-sidebar__sessions" aria-label="最近对话">
      <div className="somnia-sidebar__group-label">最近对话</div>
      {items.map((item) => {
        const title = homeSessionTitle(item)
        if (editing?.sessionKey === item.sessionKey) {
          return (
            <SidebarConversationRename
              key={item.sessionKey}
              session={item}
              title={title}
              rename={rename}
              onDone={() => setEditing(null)}
            />
          )
        }
        if (deleting?.sessionKey === item.sessionKey) {
          const hasInflight = hasInFlightQueueTurns(turnsBySession[item.sessionKey] ?? [])
          return (
            <div key={item.sessionKey} className="somnia-sidebar__session is-confirming" role="group" aria-label={`删除对话「${title}」`}>
              <span className="somnia-sidebar__session-confirm">
                {hasInflight ? '删除这段对话？正在生成的任务会继续，成片仍会进入资产库。' : '删除这段对话？'}
              </span>
              <button type="button" className="somnia-sidebar__session-choice is-danger" disabled={saving} onClick={() => void confirmDelete()}>
                删除
              </button>
              <button type="button" className="somnia-sidebar__session-choice" disabled={saving} onClick={() => setDeleting(null)}>
                取消
              </button>
            </div>
          )
        }
        const active = item.sessionKey === activeKey
        const sessionTurns = turnsBySession[item.sessionKey] ?? []
        const running = sessionTurns.some((turn) => (
          turn.status === 'queued' || turn.status === 'dispatching' || turn.status === 'running' || turn.status === 'detached'
        ))
        return (
          <div key={item.sessionKey} className={`somnia-sidebar__session${active ? ' is-active' : ''}`}>
            <button
              type="button"
              className="somnia-sidebar__session-open"
              title={title}
              aria-current={active ? 'true' : undefined}
              disabled={active}
              onClick={() => onOpen(item.sessionKey)}
            >
              {running ? <span className="somnia-sidebar__session-dot" aria-hidden="true" /> : null}
              <span className="somnia-sidebar__session-title">{title}</span>
            </button>
            <span className="somnia-sidebar__session-tools">
              <button
                type="button"
                className="somnia-sidebar__session-tool"
                aria-label={`重命名对话「${title}」`}
                title="重命名"
                disabled={locked}
                onClick={() => { setDeleting(null); setEditing(item) }}
              >
                <IconPencil size={13.5} stroke={1.9} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="somnia-sidebar__session-tool somnia-sidebar__session-tool--danger"
                aria-label={`删除对话「${title}」`}
                title="删除"
                disabled={locked}
                onClick={() => { setEditing(null); setDeleting(item) }}
              >
                <IconTrash size={13.5} stroke={1.9} aria-hidden="true" />
              </button>
            </span>
          </div>
        )
      })}
      {loading && !items.length ? (
        <p className="somnia-sidebar__sessions-note" role="status">正在加载…</p>
      ) : error ? (
        <p className="somnia-sidebar__sessions-note somnia-error" role="alert">{error}</p>
      ) : ready && !items.length ? (
        <p className="somnia-sidebar__sessions-note">暂无对话</p>
      ) : null}
    </section>
  )
}
