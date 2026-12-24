import React from 'react'
import { listServerAssets, listTaskInbox, type ServerAssetDto, type TaskInboxItemDto } from '../api/server'
import { ASSET_REFRESH_EVENT } from '../ui/assetEvents'
import { mergeAssetLibraryItems } from './assetLibraryModel'

const ASSET_PAGE_SIZE = 60
const TASK_PAGE_SIZE = 100

// 游标 undefined 表示还没取过，null 表示这一路已经取完。
type LibraryCursors = { assets?: string | null; tasks?: string | null }

async function loadLibraryPage(cursors: LibraryCursors, signal?: AbortSignal): Promise<{
  assets: ServerAssetDto[]
  tasks: TaskInboxItemDto[]
  next: { assets: string | null; tasks: string | null }
}> {
  const [assets, tasks] = await Promise.all([
    cursors.assets === null
      ? Promise.resolve(null)
      : listServerAssets({ limit: ASSET_PAGE_SIZE, cursor: cursors.assets }),
    cursors.tasks === null
      ? Promise.resolve(null)
      : listTaskInbox({ cursor: cursors.tasks, limit: TASK_PAGE_SIZE, signal }),
  ])
  return {
    assets: assets?.items ?? [],
    tasks: tasks?.items ?? [],
    // GET /assets 只要返回了行就会附带游标，取不满一页即说明已经到底。
    next: {
      assets: assets && assets.items.length >= ASSET_PAGE_SIZE ? assets.cursor : null,
      tasks: tasks?.nextCursor ?? null,
    },
  }
}

// 我的资产库聚合两路数据：用户上传 / 托管的资产行，以及生成任务的结果。
export function useAssetLibrary(authenticated: boolean) {
  const [assets, setAssets] = React.useState<ServerAssetDto[]>([])
  const [tasks, setTasks] = React.useState<TaskInboxItemDto[]>([])
  const [cursors, setCursors] = React.useState<LibraryCursors>({})
  const [loading, setLoading] = React.useState(authenticated)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [error, setError] = React.useState('')
  const [revision, reload] = React.useReducer((value: number) => value + 1, 0)

  React.useEffect(() => {
    if (!authenticated) {
      setAssets([])
      setTasks([])
      setCursors({})
      setLoading(false)
      setError('')
      return
    }
    const request = new AbortController()
    setLoading(true)
    setError('')
    loadLibraryPage({}, request.signal)
      .then((page) => {
        if (request.signal.aborted) return
        setAssets(page.assets)
        setTasks(page.tasks)
        setCursors(page.next)
      })
      .catch((reason: unknown) => {
        if (!request.signal.aborted) setError(reason instanceof Error ? reason.message : '读取资产库失败')
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false)
      })
    // 生成完成后页面会广播资产刷新事件，停留在这里时跟着重新拉取。
    window.addEventListener(ASSET_REFRESH_EVENT, reload)
    return () => {
      request.abort()
      window.removeEventListener(ASSET_REFRESH_EVENT, reload)
    }
  }, [authenticated, revision])

  const hasMore = cursors.assets != null || cursors.tasks != null

  const loadMore = React.useCallback(async (): Promise<void> => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const page = await loadLibraryPage(cursors)
      setAssets((current) => [...current, ...page.assets])
      setTasks((current) => [...current, ...page.tasks])
      setCursors(page.next)
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : '读取资产库失败')
    } finally {
      setLoadingMore(false)
    }
  }, [cursors, hasMore, loadingMore])

  return {
    items: React.useMemo(() => mergeAssetLibraryItems(assets, tasks), [assets, tasks]),
    loading,
    loadingMore,
    hasMore,
    error,
    loadMore,
    reload,
  }
}
