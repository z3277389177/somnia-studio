import React from 'react'
import {
  deleteHomeChatSession,
  listHomeChatSessions,
  renameHomeChatSession,
} from '../api/server'
import { useAuth } from '../auth/store'
import { homeSessionDeleted, useHomeSessionsStore } from './homeSessionsStore'

export function useHomeSessions() {
  const token = useAuth((state) => state.token)
  const revision = useHomeSessionsStore((state) => state.revision)

  React.useEffect(() => {
    if (!token) {
      useHomeSessionsStore.setState({ items: [], loading: false, ready: true, error: '' })
      return
    }
    const request = new AbortController()
    useHomeSessionsStore.setState({ loading: true, error: '' })
    listHomeChatSessions(request.signal)
      .then((items) => {
        if (!request.signal.aborted) useHomeSessionsStore.setState({ items })
      })
      .catch((reason: unknown) => {
        if (!request.signal.aborted) {
          useHomeSessionsStore.setState({ error: reason instanceof Error ? reason.message : '读取最近对话失败' })
        }
      })
      .finally(() => {
        if (!request.signal.aborted) useHomeSessionsStore.setState({ loading: false, ready: true })
      })
    return () => request.abort()
  }, [token, revision])

  const rename = React.useCallback(async (sessionKey: string, title: string): Promise<void> => {
    const summary = await renameHomeChatSession(sessionKey, title)
    // 重命名会刷新会话的最近活动时间，列表按新时间归位。
    useHomeSessionsStore.setState((state) => ({
      items: state.items
        .map((item) => (item.sessionKey === summary.sessionKey ? summary : item))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
    }))
  }, [])

  const remove = React.useCallback(async (sessionKey: string): Promise<void> => {
    await deleteHomeChatSession(sessionKey)
    useHomeSessionsStore.setState((state) => ({ items: state.items.filter((item) => item.sessionKey !== sessionKey) }))
    homeSessionDeleted(sessionKey)
  }, [])

  return { rename, remove }
}
