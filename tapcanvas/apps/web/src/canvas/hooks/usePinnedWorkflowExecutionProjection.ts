import React from 'react'
import { useChatSyncAlertStore } from '../../ui/chat/chatSyncAlertStore'
import { useRFStore } from '../store'
import {
  ensureWorkflowExecutionPlaceholderNode,
  loadWorkflowExecutionProjection,
  resolveWorkflowExecutionSyncPollIntervalMs,
} from '../workflowExecutionProjection'
import { WORKFLOW_EXECUTION_SYNC_REQUEST_EVENT } from '../workflowExecutionRequest'

const ACTIVE_EXECUTION_STATUSES = new Set([
  'queued',
  'running',
  'waiting_external',
  'partial',
])

const SYNC_ERROR_ALERT_THRESHOLD = 3

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function readSyncRequestId(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined
  const record = error as Record<string, unknown>
  const details = record.details && typeof record.details === 'object' && !Array.isArray(record.details)
    ? record.details as Record<string, unknown>
    : null
  for (const value of [record.requestId, details?.requestId, details?.traceId]) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

function selectPinnedExecutionField(field: 'workflowExecutionId' | 'workflowExecutionFamilyId' | 'workflowStatus'): string {
  const node = useRFStore.getState().nodes.find((candidate) => {
    const data = candidate.data
    return Boolean(data)
      && typeof data === 'object'
      && !Array.isArray(data)
      && (data as Record<string, unknown>).managedProjection === 'workflow_execution'
  })
  if (!node?.data || typeof node.data !== 'object' || Array.isArray(node.data)) return ''
  return readString((node.data as Record<string, unknown>)[field])
}

/**
 * Keeps the server-owned execution card on a chapter canvas aligned with the
 * durable execution rows. Chapter canvases do not have the workflow definition
 * flow id, so the exact execution id persisted on the card is the authority.
 */
export function usePinnedWorkflowExecutionProjection(scopeKey: string): void {
  const currentScopeKey = useRFStore((state) => state.graphProvenanceKey)
  const executionId = useRFStore((state) => {
    const node = state.nodes.find((candidate) => {
      const data = candidate.data
      return Boolean(data)
        && typeof data === 'object'
        && !Array.isArray(data)
        && (data as Record<string, unknown>).managedProjection === 'workflow_execution'
    })
    if (!node?.data || typeof node.data !== 'object' || Array.isArray(node.data)) return ''
    return readString((node.data as Record<string, unknown>).workflowExecutionId)
  })
  const executionStatus = useRFStore((state) => {
    const node = state.nodes.find((candidate) => {
      const data = candidate.data
      return Boolean(data)
        && typeof data === 'object'
        && !Array.isArray(data)
        && (data as Record<string, unknown>).managedProjection === 'workflow_execution'
    })
    if (!node?.data || typeof node.data !== 'object' || Array.isArray(node.data)) return ''
    return readString((node.data as Record<string, unknown>).workflowStatus)
  })
  const hasPendingImages = useRFStore(state => scopeKey.startsWith('chapter:') && state.nodes.some(({ data }) =>
    (data.kind === 'image' || data.kind === 'imageEdit') && data.workflowTaskId && !data.imageUrl
      && ['running', 'queued', 'submitting', 'submitted', 'pending', 'processing', 'waiting_external'].includes(String(data.status))))
  const lastMediaRead = React.useRef(0)
  const inFlightExecutionIdRef = React.useRef('')
  const reportedErrorRef = React.useRef('')
  const consecutiveFailuresRef = React.useRef(0)

  React.useEffect(() => {
    consecutiveFailuresRef.current = 0
  }, [executionId])

  React.useEffect(() => {
    reportedErrorRef.current = ''
    useChatSyncAlertStore.getState().clearExecutionSync()
  }, [executionId, scopeKey])

  const sync = React.useCallback(async (): Promise<void> => {
    if (!executionId || !scopeKey) return
    if (currentScopeKey !== scopeKey) return
    if (inFlightExecutionIdRef.current === executionId) return
    inFlightExecutionIdRef.current = executionId
    try {
      // 族根可以解析最新成员，旧状态卡保存的物理执行标识可能已失效。
      const familyId = selectPinnedExecutionField('workflowExecutionFamilyId')
      const projection = await loadWorkflowExecutionProjection(familyId || executionId)
      if (!projection) return
      if (useRFStore.getState().graphProvenanceKey !== scopeKey) return
      if (selectPinnedExecutionField('workflowExecutionId') !== executionId) return
      // The durable status card is user-owned canvas content. Polling may refresh a
      // card that is still present, but must never recreate one after the user deleted it.
      // The server projection sync is responsible for applying updates to the existing node.
      const hasPinnedCard = useRFStore.getState().nodes.some((node) => {
        const data = node.data
        return Boolean(data)
          && typeof data === 'object'
          && !Array.isArray(data)
          && (data as Record<string, unknown>).managedProjection === 'workflow_execution'
      })
      if (hasPinnedCard) ensureWorkflowExecutionPlaceholderNode(projection.executionId, projection.runs, projection.executionStatus, projection.executionFamilyId)
      // 跨进程的回写不一定有本页 SSE，分批回读已受理的图片，终态再核对一次。
      if (scopeKey.startsWith('chapter:') && hasPinnedCard
        && (!ACTIVE_EXECUTION_STATUSES.has(projection.executionStatus) || Date.now() - lastMediaRead.current > 5000)
        && useRFStore.getState().nodes.some(node => node.data.workflowExecutionFamilyId === projection.executionFamilyId
          && node.data.workflowTaskId && !node.data.imageUrl && ['running', 'queued', 'submitting', 'submitted', 'pending', 'processing', 'waiting_external', 'error'].includes(String(node.data.status)))) {
        lastMediaRead.current = Date.now()
        const { syncChapterMediaAttempts } = await import('../../runner/syncChapterMediaAttempts')
        await syncChapterMediaAttempts(scopeKey.slice('chapter:'.length), projection.executionId, projection.executionFamilyId ?? undefined)
      }
      consecutiveFailuresRef.current = 0
      reportedErrorRef.current = ''
      useChatSyncAlertStore.getState().clearExecutionSync()
    } catch (error: unknown) {
      consecutiveFailuresRef.current += 1
      const message = error instanceof Error ? error.message : '无法同步工作流执行状态'
      const errorKey = `${executionId}:${message}`
      // Active cards keep polling with backoff, so wait for 3 consecutive failures
      // to avoid transient toasts; terminal cards only sync once, so surface that
      // single failure immediately through the same restrained in-panel alert.
      const alertThreshold = ACTIVE_EXECUTION_STATUSES.has(executionStatus) ? SYNC_ERROR_ALERT_THRESHOLD : 1
      if (consecutiveFailuresRef.current >= alertThreshold && reportedErrorRef.current !== errorKey) {
        reportedErrorRef.current = errorKey
        useChatSyncAlertStore.getState().reportExecutionSync({
          message,
          requestId: readSyncRequestId(error),
          retry: () => {
            reportedErrorRef.current = ''
            consecutiveFailuresRef.current = 0
            return sync()
          },
        })
      }
    } finally {
      if (inFlightExecutionIdRef.current === executionId) {
        inFlightExecutionIdRef.current = ''
      }
    }
  }, [currentScopeKey, executionId, executionStatus, scopeKey])

  React.useEffect(() => {
    if (!executionId || !scopeKey || currentScopeKey !== scopeKey) return
    let disposed = false
    let pollTimer: number | null = null
    const schedulePoll = (): void => {
      // 工作流可能先结束，已登记的图片仍由异步 worker 对账。最后一张图片落定后停止轮询。
      const active = ACTIVE_EXECUTION_STATUSES.has(executionStatus)
      if (disposed || (!active && !hasPendingImages)) return
      if (pollTimer !== null) window.clearTimeout(pollTimer)
      pollTimer = window.setTimeout(() => {
        pollTimer = null
        void sync().then(() => { schedulePoll() })
      }, active ? resolveWorkflowExecutionSyncPollIntervalMs(consecutiveFailuresRef.current) : 10_000)
    }
    void sync().then(() => { schedulePoll() })
    const handleFocus = (): void => {
      void sync().then(() => { schedulePoll() })
    }
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') handleFocus()
    }
    window.addEventListener('focus', handleFocus)
    window.addEventListener(WORKFLOW_EXECUTION_SYNC_REQUEST_EVENT, handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      disposed = true
      if (pollTimer !== null) window.clearTimeout(pollTimer)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener(WORKFLOW_EXECUTION_SYNC_REQUEST_EVENT, handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [currentScopeKey, executionId, executionStatus, hasPendingImages, scopeKey, sync])

  React.useEffect(() => () => {
    if (!reportedErrorRef.current) return
    reportedErrorRef.current = ''
    useChatSyncAlertStore.getState().clearExecutionSync()
  }, [])
}
