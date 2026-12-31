import type { AgentsChatResponseDto } from '../../api/server'

type TraceCanvasMutation = NonNullable<NonNullable<AgentsChatResponseDto['trace']>['canvasMutation']>

export function dedupeNodeIds(nodeIds: readonly string[]): string[] {
  return Array.from(new Set(nodeIds.map((nodeId) => String(nodeId || '').trim()).filter(Boolean)))
}

export function collectTracePatchedNodeIds(
  traceCanvasMutation?: TraceCanvasMutation | null,
): string[] {
  return dedupeNodeIds([
    ...(Array.isArray(traceCanvasMutation?.patchedNodeIds) ? traceCanvasMutation.patchedNodeIds : []),
    ...(Array.isArray(traceCanvasMutation?.executableNodeIds) ? traceCanvasMutation.executableNodeIds : []),
  ])
}

// 用户本轮明确要求节点先不运行（如音色库入口「节点建好后先不要运行，等我改完文案再合成」）时，
// 前端不能替用户自动运行 agent 新建的节点；agent 侧已按指令只建 idle 节点。
const IDLE_INSTRUCTION_RE = /(?:(?:不要|不必|不用|别|勿|暂不|先不)\s*(?:运行|执行|跑)|(?:保持|维持)?(?:不|未)(?:运行|执行)|do\s*not\s+(?:run|execute)|don'?t\s+(?:run|execute))/i

export function userRequestedIdleNodes(prompt: string | null | undefined): boolean {
  return Boolean(prompt && IDLE_INSTRUCTION_RE.test(prompt))
}

export function resolveAiChatReloadAutoRunPlan(input: {
  newNodeIds: readonly string[]
  traceCanvasMutation?: TraceCanvasMutation | null
  failedTurn: boolean
  keepIdle?: boolean
}): {
  focusNodeIds: string[]
  autoRunNewNodeIds: string[]
  autoRunPatchedNodeIds: string[]
} {
  const focusNodeIds = dedupeNodeIds(input.newNodeIds)
  if (input.keepIdle) {
    return { focusNodeIds, autoRunNewNodeIds: [], autoRunPatchedNodeIds: [] }
  }
  if (input.failedTurn) {
    const executableNodeIds = dedupeNodeIds(
      Array.isArray(input.traceCanvasMutation?.executableNodeIds)
        ? input.traceCanvasMutation.executableNodeIds
        : [],
    )
    const executableNodeIdSet = new Set(executableNodeIds)
    const autoRunNewNodeIds = focusNodeIds.filter((nodeId) => executableNodeIdSet.has(nodeId))
    const newNodeIdSet = new Set(autoRunNewNodeIds)
    return {
      focusNodeIds,
      // A failed terminal claim does not invalidate already-persisted, structurally
      // executable canvas work. Resume only IDs backed by successful flow-patch
      // evidence; node-level readiness checks still guard the actual execution.
      autoRunNewNodeIds,
      autoRunPatchedNodeIds: executableNodeIds.filter((nodeId) => !newNodeIdSet.has(nodeId)),
    }
  }

  return {
    focusNodeIds,
    autoRunNewNodeIds: focusNodeIds,
    autoRunPatchedNodeIds: collectTracePatchedNodeIds(input.traceCanvasMutation),
  }
}
