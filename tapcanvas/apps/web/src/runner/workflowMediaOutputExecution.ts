import type { Node } from '@xyflow/react'
import {
  getWorkflowExecution,
  getWorkflowExecutionFamily,
  listWorkflowNodeRuns,
  resumeWorkflowExecution,
  type WorkflowMediaRetryRequestDto,
  type WorkflowNodeRunDto,
} from '../api/server'
import { resolveWorkflowMediaOutputSlot, type WorkflowMediaOutputSlot } from '../canvas/workflowMediaAttemptProjection'

type JsonRecord = Record<string, unknown>

export type WorkflowMediaRetryPlan = Readonly<{
  nodeId: string
  mediaRetries?: readonly WorkflowMediaRetryRequestDto[]
}>

export class WorkflowMediaExecutionStillActiveError extends Error {
  readonly executionId: string
  readonly executionStatus: string
  readonly attemptStatus: string
  readonly hasProviderTaskReceipt: boolean
  readonly submissionState: string | null

  constructor(input: Readonly<{
    executionId: string
    executionStatus: string
    attempt: WorkflowMediaOutputSlot['activeAttempt']
  }>) {
    const hasProviderTaskReceipt = Boolean(input.attempt.taskId)
    const orphanedImage = input.attempt.kind !== 'video'
      && normalizeMediaStatus(input.attempt.status) === 'failed'
      && !hasProviderTaskReceipt
      && input.attempt.assetUrls.length === 0
    const imagePreUpstreamRejected = input.attempt.kind !== 'video'
      && normalizeMediaStatus(input.attempt.status) === 'failed'
      && !hasProviderTaskReceipt
      && input.attempt.submissionState === 'rejected_pre_upstream'
    const message = imagePreUpstreamRejected
      ? `工作流仍在运行；当前图片有上游提交前拒绝记录，但执行尚未结束，暂不能追加安全重试。已打开执行快照查看持久执行状态。`
      : orphanedImage
      ? `工作流仍在运行；当前图片占位没有供应商 task 回执，无法确认供应商是否已受理，因此本次未重提。已打开执行快照查看持久执行状态。`
      : `工作流仍在运行；本次没有提交新的媒体任务。已打开执行快照查看执行状态。`
    super(message)
    this.name = 'WorkflowMediaExecutionStillActiveError'
    this.executionId = input.executionId
    this.executionStatus = input.executionStatus
    this.attemptStatus = input.attempt.status
    this.hasProviderTaskReceipt = hasProviderTaskReceipt
    this.submissionState = input.attempt.submissionState
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function normalizeMediaStatus(value: string): string {
  if (value === 'error') return 'failed'
  if (value === 'succeeded') return 'success'
  if (value === 'cancelled') return 'canceled'
  return value
}

function hasExactInputContractRejection(run: WorkflowNodeRunDto): boolean {
  if (!isRecord(run.outputRefs) || !isRecord(run.outputRefs.evidence)) return false
  const rejection = run.outputRefs.evidence.inputContractRejection
  if (!isRecord(rejection)
    || rejection.protocolVersion !== 'workflow.input-contract-rejection/v1'
    || readString(rejection.consumerNodeId) !== run.nodeId
    || !Array.isArray(rejection.rejectedBindings)
    || rejection.rejectedBindings.length === 0) return false
  return rejection.rejectedBindings.every((binding) => isRecord(binding)
    && readString(binding.targetPortId) !== null
    && readString(binding.sourceNodeId) !== null
    && readString(binding.sourceNodeRunId) !== null
    && readString(binding.sourcePortId) !== null
    && isRecord(binding.expectedContract)
    && Array.isArray(binding.artifacts))
}

function parentNodeIdForRuntime(runtimeNodeId: string): string {
  const itemMarker = '::item::'
  const markerIndex = runtimeNodeId.lastIndexOf(itemMarker)
  return markerIndex >= 0 ? runtimeNodeId.slice(0, markerIndex) : runtimeNodeId
}

function failedItemRetries(
  run: WorkflowNodeRunDto,
  slot: WorkflowMediaOutputSlot,
): readonly WorkflowMediaRetryRequestDto[] {
  const expectedExecutor = slot.activeAttempt.kind === 'video'
    ? 'tapcanvas.video.generate/v1'
    : 'tapcanvas.image.generate/v1'
  if (!isRecord(run.outputRefs) || run.outputRefs.executionMode !== 'each'
    || run.outputRefs.nodeId !== run.nodeId || run.outputRefs.executorRef !== expectedExecutor
    || !Array.isArray(run.outputRefs.itemRuns)) return []
  const activeCanvasNodeId = slot.activeAttempt.canvasNodeId
  const logicalRuntimeNodeId = slot.activeAttempt.runtimeNodeId
  return run.outputRefs.itemRuns.flatMap((value) => {
    if (!isRecord(value) || value.status !== 'failed') return []
    const itemId = readString(value.itemId)
    const itemRuntimeNodeId = readString(value.runtimeNodeId)
    const evidence = isRecord(value.evidence) ? value.evidence : null
    if (!itemId || !evidence
      || !itemRuntimeNodeId || !logicalRuntimeNodeId
      || readString(evidence.canvasNodeId) !== activeCanvasNodeId) return []
    const taskId = readString(evidence.taskId)
    if (slot.activeAttempt.taskId && taskId !== slot.activeAttempt.taskId) return []
    // 同一素材也可能被另一条管线引用。仅允许同一画布尝试和同一已受理任务的唯一回执。
    if (itemRuntimeNodeId !== logicalRuntimeNodeId && (!taskId || taskId !== slot.activeAttempt.taskId)) return []
    const preUpstreamVideoFailure = slot.activeAttempt.kind === 'video'
      && evidence.taskId === null
      && evidence.workflowSubmissionState === 'rejected_pre_upstream'
    const preUpstreamImageFailure = slot.activeAttempt.kind !== 'video'
      && evidence.taskId === null
      && evidence.providerStatus === 'failed'
      && evidence.workflowSubmissionState === 'rejected_pre_upstream'
      && Boolean(slot.activeAttempt.workflowTaskId)
      && readString(evidence.workflowTaskId) === slot.activeAttempt.workflowTaskId
    if (evidence.providerStatus !== 'failed'
      && !preUpstreamVideoFailure) return []
    if (slot.activeAttempt.assetUrls.length > 0) return []
    if (taskId === null && !preUpstreamVideoFailure && !preUpstreamImageFailure) return []
    return [{ nodeId: run.nodeId, itemId, taskId }]
  })
}

function failedSingleNodeRetry(
  run: WorkflowNodeRunDto,
  slot: WorkflowMediaOutputSlot,
): WorkflowMediaRetryRequestDto | null {
  const rawOutput = run.outputRefs
  if (!isRecord(rawOutput) || rawOutput.executionMode !== 'once' || rawOutput.nodeId !== run.nodeId) return null
  const evidenceValue = rawOutput.evidence
  if (!isRecord(evidenceValue)) return null
  const output = rawOutput
  const evidence = evidenceValue
  const activeAttempt = slot.activeAttempt
  const canvasNodeId = readString(evidence.canvasNodeId)
  const expectedExecutor = activeAttempt.kind === 'video'
    ? 'tapcanvas.video.generate/v1'
    : 'tapcanvas.image.generate/v1'
  if (output.executorRef !== expectedExecutor || canvasNodeId !== activeAttempt.canvasNodeId
    || !Object.prototype.hasOwnProperty.call(evidence, 'taskId') || activeAttempt.assetUrls.length > 0) return null
  const taskIdValue = evidence.taskId
  const taskId = readString(taskIdValue)
  if (taskIdValue !== null && !taskId) return null
  if (activeAttempt.taskId && taskId !== activeAttempt.taskId) return null
  const preUpstreamVideoFailure = activeAttempt.kind === 'video'
    && evidence.workflowSubmissionState === 'rejected_pre_upstream'
    && activeAttempt.submissionState === 'rejected_pre_upstream'
  const preUpstreamImageFailure = activeAttempt.kind !== 'video'
    && taskIdValue === null
    && evidence.providerStatus === 'failed'
    && evidence.workflowSubmissionState === 'rejected_pre_upstream'
    && Boolean(activeAttempt.workflowTaskId)
    && readString(evidence.workflowTaskId) === activeAttempt.workflowTaskId
  if (evidence.providerStatus !== 'failed' && !preUpstreamVideoFailure) return null
  if (taskId === null && !preUpstreamVideoFailure && !preUpstreamImageFailure) return null
  if (activeAttempt.assetUrls.length > 0) return null
  return { nodeId: run.nodeId, itemId: null, taskId }
}

export function planWorkflowMediaOutputRetry(input: Readonly<{
  slot: WorkflowMediaOutputSlot
  run: WorkflowNodeRunDto
}>): WorkflowMediaRetryPlan {
  const { slot, run } = input
  if (run.status !== 'failed' && run.status !== 'success') {
    throw new Error(`工作流节点当前状态为“${run.status}”，没有可验证的失败节点回执；本次未提交重试。`)
  }
  if (normalizeMediaStatus(slot.activeAttempt.status) !== 'failed') {
    throw new Error('此逻辑卡位的当前尝试没有处于失败状态；已有结果与回执保持不变。')
  }
  if (run.status === 'failed' && hasExactInputContractRejection(run)) {
    return { nodeId: run.nodeId }
  }
  const mediaRetries = failedItemRetries(run, slot)
  if (mediaRetries.length === 1) return { nodeId: run.nodeId, mediaRetries }
  if (mediaRetries.length > 1) {
    throw new Error('此画布卡位对应多个失败媒体项，无法从单卡点击安全推断目标项；请在执行快照中逐项选择重试。')
  }
  const singleNodeRetry = failedSingleNodeRetry(run, slot)
  if (singleNodeRetry && run.status === 'failed') return { nodeId: run.nodeId, mediaRetries: [singleNodeRetry] }
  throw new Error('没有找到与此画布尝试完全匹配的失败媒体回执；为避免重复提交或扣费，本次未重试。')
}

/** 仅表示规划时没有回执，不用于提交失败、身份冲突或仍在运行的任务。 */
export class MissingWorkflowMediaReceiptError extends Error {}

function resolveLatestFailedRun(
  runs: readonly WorkflowNodeRunDto[],
  slot: WorkflowMediaOutputSlot,
): WorkflowNodeRunDto {
  const { runtimeNodeId, taskId } = slot.activeAttempt
  if (!runtimeNodeId) throw new Error('素材缺少原始生成记录，请刷新画布后再试。')
  const candidates = runs.flatMap((run): WorkflowNodeRunDto[] => {
    const output = run.outputRefs
    if (!isRecord(output) || output.executorRef !== 'workflow.pipeline.run/v1') return [run]
    // once 在节点本身保存步骤，each 在每个外层 item 保存步骤。
    const scopes = output.executionMode === 'once'
      ? [{ runtimeNodeId: run.nodeId, evidence: output.evidence }]
      : Array.isArray(output.itemRuns) ? output.itemRuns : []
    return scopes.flatMap((scope): WorkflowNodeRunDto[] => {
      if (!isRecord(scope) || !isRecord(scope.evidence)) return []
      const state = scope.evidence.pipelineState
      const id = readString(scope.runtimeNodeId)
      if (!id || !isRecord(state) || state.protocolVersion !== 'workflow.pipeline.state/v1' || !isRecord(state.steps)) return []
      return Object.entries(state.steps).flatMap(([key, step]): WorkflowNodeRunDto[] => {
        if (!isRecord(step) || !isRecord(step.outputRefs)
          || (step.status !== 'success' && step.status !== 'failed')) return []
        const nodeId = `${id}::step::${encodeURIComponent(key)}`
        if (step.outputRefs.nodeId !== nodeId) return []
        return [{ ...run, nodeId, status: step.status, outputRefs: step.outputRefs }]
      })
    })
  })
  const direct = candidates.filter(run => run.nodeId === parentNodeIdForRuntime(runtimeNodeId)
    && (hasExactInputContractRejection(run) || failedItemRetries(run, slot).length || failedSingleNodeRetry(run, slot)))
  if (direct.length === 1) return direct[0]!
  // 共享素材在最新执行里可能仅剩另一引用方的步骤，不能只按对象名或旧执行重放。
  const alternate = taskId ? candidates.filter(run => failedItemRetries(run, slot).length
    || failedSingleNodeRetry(run, slot)) : []
  if (alternate.length === 1) return alternate[0]!
  if (alternate.length > 1 || direct.length > 1) throw new Error('该素材有多条重试记录，请在执行快照中选择具体任务。')
  throw new MissingWorkflowMediaReceiptError('原任务的失败记录已变更，请刷新画布确认最新结果。')
}

function statusReason(status: string): string {
  if (status === 'success') return '该工作流执行已经成功，已有生成结果保留；如需新版本，请从工作流发起新执行。'
  if (status === 'canceled') return '该工作流执行已取消；请从工作流恢复入口处理，媒体卡不会覆盖原执行记录。'
  return `该工作流执行状态为“${status}”，当前没有可安全重试的失败回执。`
}

/** Resume a durable workflow from the exact failed media receipt behind a visible logical slot. */
export async function resumeWorkflowMediaOutputs(
  nodes: readonly Node[], targetNodeIds: readonly string[], options?: { exactMediaRetriesOnly?: boolean },
) {
  if (targetNodeIds.length === 0) throw new Error('缺少要恢复的媒体节点。')
  const slots = targetNodeIds.map((targetNodeId) => {
    const slot = resolveWorkflowMediaOutputSlot(nodes, targetNodeId)
    if (!slot) throw new Error('该素材未关联可恢复的工作流，请刷新画布。')
    const sourceExecutionId = slot.activeAttempt.executionId
    const runtimeNodeId = slot.activeAttempt.runtimeNodeId
    const familyId = slot.activeAttempt.executionFamilyId
    if (!sourceExecutionId || !runtimeNodeId || !familyId) {
      throw new Error('素材缺少原始生成记录，请刷新画布后再试。')
    }
    return { slot, sourceExecutionId, familyId }
  })
  if (new Set(slots.map((item) => item.familyId)).size !== 1) {
    throw new Error('上游媒体属于不同工作流执行族，无法作为一次恢复提交。')
  }
  const family = await getWorkflowExecutionFamily(slots[0]!.sourceExecutionId, 200)
  if (family.executionFamilyId && family.executionFamilyId !== slots[0]!.familyId) {
    throw new Error('素材和当前工作流不一致，请刷新画布。')
  }
  const latestExecution = await getWorkflowExecution(family.latestExecutionId)
  if (family.activeExecutionCount > 0 || latestExecution.status === 'queued' || latestExecution.status === 'running') {
    throw new WorkflowMediaExecutionStillActiveError({
      executionId: latestExecution.id,
      executionStatus: latestExecution.status,
      attempt: slots[0]!.slot.activeAttempt,
    })
  }
  if (latestExecution.status !== 'failed' && latestExecution.status !== 'success') {
    throw new Error(statusReason(latestExecution.status))
  }

  const runs = await listWorkflowNodeRuns(latestExecution.id)
  const plans = slots.map(({ slot }) => planWorkflowMediaOutputRetry({ slot, run: resolveLatestFailedRun(runs, slot) }))
  const mediaRetries = plans.flatMap((plan) => plan.mediaRetries ?? [])
  if (options?.exactMediaRetriesOnly && plans.some((plan) => !plan.mediaRetries)) {
    throw new Error('视频上游图片缺少精确失败媒体 item 回执，不能扩大恢复范围。')
  }
  if (mediaRetries.length > 0 && plans.some((plan) => !plan.mediaRetries)) {
    throw new Error('上游媒体恢复请求包含不同类型的失败回执，无法作为一次恢复提交。')
  }
  const retryFrontiers = new Set(mediaRetries.map((retry) => retry.nodeId.split(/::(?:item|step)::/u, 1)[0]))
  if (retryFrontiers.size > 1) throw new Error('上游媒体分属不同的恢复节点，无法作为一次恢复提交。')
  const exactRetries = [...new Map(mediaRetries.map((retry) => [JSON.stringify([retry.nodeId, retry.itemId]), retry])).values()]
  return resumeWorkflowExecution(latestExecution.id, {
    ...(exactRetries.length > 0 ? { mediaRetries: exactRetries } : { nodeId: plans[0]!.nodeId }),
  })
}

/** Resume a durable workflow from the exact failed media receipt behind a visible logical slot. */
export async function resumeWorkflowMediaOutput(nodes: readonly Node[], targetNodeId: string) {
  return resumeWorkflowMediaOutputs(nodes, [targetNodeId])
}
