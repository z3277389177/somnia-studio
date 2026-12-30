import React from 'react'
import { IconArtboard, IconClockPause, IconSparkles } from '@tabler/icons-react'
import { listTaskInbox, type TaskInboxResponseDto } from '../api/server'

export type HomeStatusHeaderProps = Readonly<{
  // 接口未返回或失败时传 null，显示「—」而不是 0。
  projectCount: number | null
  generatingCount: number | null
  pendingCount: number | null
}>

export type HomeInboxCounts = Readonly<{ generating: number; pending: number }>

// 「生成中」= 排队或执行中的任务；「待确认」= 已完成但用户还没看过的任务通知。
export function summarizeTaskInbox(response: TaskInboxResponseDto): HomeInboxCounts {
  return {
    generating: response.items.filter((item) => item.status === 'queued' || item.status === 'running').length,
    pending: response.unreadCount,
  }
}

type InboxState = Readonly<{ counts: HomeInboxCounts | null; error: string }>

const INBOX_IDLE: InboxState = { counts: null, error: '' }

// 首页进入与回到前台时各读一次任务收件箱；不做轮询。
export function useHomeInboxCounts(enabled: boolean): InboxState {
  const [state, setState] = React.useState<InboxState>(INBOX_IDLE)
  React.useEffect(() => {
    if (!enabled) return undefined
    let active = true
    const load = (): void => {
      void listTaskInbox({ limit: 50 })
        .then((response) => { if (active) setState({ counts: summarizeTaskInbox(response), error: '' }) })
        .catch(() => { if (active) setState({ counts: null, error: '任务状态暂时无法加载' }) })
    }
    load()
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [enabled])
  return state
}

// 登录态首页顶部的三项状态统计：画布项目 / 生成中 / 待确认。
export function HomeStatusHeader({ projectCount, generatingCount, pendingCount }: HomeStatusHeaderProps): JSX.Element {
  const stats = [
    { key: 'projects', label: '画布项目', value: projectCount, Icon: IconArtboard, tone: '' },
    { key: 'generating', label: '生成中', value: generatingCount, Icon: IconSparkles, tone: 'is-live' },
    { key: 'pending', label: '待确认', value: pendingCount, Icon: IconClockPause, tone: 'is-pending' },
  ] as const
  return (
    <div className="somnia-status" aria-label="工作台状态">
      {stats.map(({ key, label, value, Icon, tone }) => {
        const active = value !== null && value > 0
        return (
          <div className={`somnia-status__item${active ? ` ${tone}` : ''}`} key={key}>
            <Icon className="somnia-status__icon" size={14} stroke={1.8} aria-hidden="true" />
            <span className="somnia-status__label">{label}</span>
            <span className="somnia-status__value">{value === null ? '—' : value}</span>
            {active && tone === 'is-live' ? <span className="somnia-status__pulse" aria-hidden="true" /> : null}
          </div>
        )
      })}
    </div>
  )
}
