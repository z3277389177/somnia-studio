import type { Node } from '@xyflow/react'
import { getChapterCanvasFlow } from '../projects/chapterCanvasFlow'
import { useRFStore } from '../canvas/store'
import { remoteApplyGuard } from '../canvas/sync/remoteApplyGuard'

/** worker 与 API 可能分进程，终态再读一次章节，补齐 SSE 未推送的重试节点。 */
export async function syncChapterMediaAttempts(chapterId: string, executionId: string) {
  const { flow } = await getChapterCanvasFlow(chapterId)
  if (!flow) return
  const attempts = (flow.nodes as unknown as Node[]).filter(node =>
    node.type === 'taskNode' && node.data.workflowExecutionId === executionId
    && (node.data.workflowMediaRetry || node.data.videoRetrySourceNodeId))
  if (!attempts.length) return
  remoteApplyGuard.run(() => useRFStore.setState(state => {
    if (state.graphProvenanceKey !== 'chapter:' + chapterId) return {}
    const nodes = new Map(state.nodes.map(node => [node.id, node]))
    for (const attempt of attempts) {
      const existing = nodes.get(attempt.id)
      if (existing?.data.status === 'success') continue
      const source = (attempt.data.workflowMediaRetry as { canvasNodeId?: string } | undefined)?.canvasNodeId
        ?? attempt.data.videoRetrySourceNodeId
      if (typeof source !== 'string' || !nodes.has(source)) continue
      nodes.set(attempt.id, existing ? { ...existing, data: attempt.data } : attempt)
    }
    return { nodes: [...nodes.values()] }
  }))
}
