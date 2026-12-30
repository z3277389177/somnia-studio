import type { Node } from '@xyflow/react'
import { getChapterCanvasFlow } from '../projects/chapterCanvasFlow'
import { useRFStore } from '../canvas/store'
import { remoteApplyGuard } from '../canvas/sync/remoteApplyGuard'

const pending = new Set(['running', 'queued', 'submitting', 'submitted', 'processing', 'pending', 'waiting_external'])

/** 原图与重试可能分属同一族的不同执行。原图仅合并相同任务的终态，保留用户编辑。 */
export function mergeChapterMediaAttempts(current: Node[], saved: Node[], executionId: string, familyId?: string): Node[] {
  const nodes = new Map(current.map(node => [node.id, node]))
  let changed = false
  for (const attempt of saved) {
    const data = attempt.data
    if (attempt.type !== 'taskNode' || !data) continue
    const existing = nodes.get(attempt.id)
    if (existing) {
      const local = existing.data
      if (local.status === 'success' || local.workflowExecutionId !== data.workflowExecutionId
        || local.workflowExecutionFamilyId !== data.workflowExecutionFamilyId
        || local.workflowEffectId !== data.workflowEffectId || local.workflowTaskId !== data.workflowTaskId
        || (local.taskId && local.taskId !== data.taskId)) continue
      if ((data.kind === 'image' || data.kind === 'imageEdit') && data.workflowTaskId
        && (data.workflowExecutionId === executionId || (familyId && data.workflowExecutionFamilyId === familyId))
        && (pending.has(String(local.status)) || (local.status === 'error' && !local.taskId))
        && (data.status === 'success' || data.status === 'error') && data.taskId === data.workflowTaskId) {
        const next = { ...local }
        for (const key of ['status', 'taskId', 'imageTaskId', 'workflowSubmissionState', 'providerStatus', 'assetId',
          'imageUrl', 'imageResults', 'imagePrimaryIndex', 'error', 'errorMessage', 'lastError']) {
          if (key in data) next[key] = data[key]
          else delete next[key]
        }
        nodes.set(attempt.id, { ...existing, data: next })
        changed = true
        continue
      }
    }
    if (data.workflowExecutionId !== executionId) continue
    const source = (data.workflowMediaRetry as { canvasNodeId?: string } | undefined)?.canvasNodeId
      ?? data.videoRetrySourceNodeId
    if (typeof source !== 'string' || !nodes.has(source)) continue
    if (existing && (existing.data.status === data.status || !pending.has(String(existing.data.status)))) continue
    nodes.set(attempt.id, existing ? { ...existing, data } : attempt)
    changed = true
  }
  return changed ? [...nodes.values()] : current
}

export async function syncChapterMediaAttempts(chapterId: string, executionId: string, familyId?: string) {
  const { flow } = await getChapterCanvasFlow(chapterId)
  if (!flow) return
  remoteApplyGuard.run(() => useRFStore.setState(state => {
    if (state.graphProvenanceKey !== 'chapter:' + chapterId) return state
    const nodes = mergeChapterMediaAttempts(state.nodes, flow.nodes as unknown as Node[], executionId, familyId)
    return nodes === state.nodes ? state : { nodes }
  }))
}
