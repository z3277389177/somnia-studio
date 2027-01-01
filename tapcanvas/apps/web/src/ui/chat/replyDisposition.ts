import type { AgentsChatResponseDto } from '../../api/server'
import type { AgentLogicalTaskStatusV1 } from '@tapcanvas/agent-observability'

export type ChatTurnVerdict = NonNullable<NonNullable<AgentsChatResponseDto['trace']>['turnVerdict']>
type ChatTurnVerdictCarrier = { trace?: { turnVerdict?: ChatTurnVerdict } }

const ASCII_INTERNAL_CODE = /^[a-z][a-z0-9_]*$/
const RAW_UPSTREAM_PAYLOAD = /^\d{3}\s*:|^\s*\{/
const RUNNING_PLACEHOLDER_TEXT = /^(小 T 正在执行当前回合|正在处理你的请求|等待执行器受理…?|正在整理最终结果|正在校验并提交请求)$/

export function isRunningPlaceholderSummary(text: unknown): boolean {
  return RUNNING_PLACEHOLDER_TEXT.test(String(text || '').trim())
}

export function maskChatRequestId(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return ''
  const colon = raw.lastIndexOf(':')
  const prefix = colon >= 0 ? raw.slice(0, colon + 1) : ''
  const tail = colon >= 0 ? raw.slice(colon + 1) : raw
  if (tail.length <= 14) return raw
  return `${prefix}${tail.slice(0, 8)}…${tail.slice(-6)}`
}

export function appendMaskedRequestId(text: string, requestId: unknown): string {
  const masked = maskChatRequestId(requestId)
  if (!masked || /请求 ID：/.test(text)) return text
  return `${text}（请求 ID：${masked}）`
}

/**
 * Translate internal provider/account error codes and raw upstream payloads into
 * readable Chinese guidance. No internal error code or raw upstream JSON is exposed.
 */
export function formatChatFailureMessage(reasonOrMessage: unknown): string {
  const raw = typeof reasonOrMessage === 'string' ? reasonOrMessage.trim() : ''
  if (!raw) return '模型服务暂时不可用，请稍后重试'
  const lower = raw.toLowerCase()
  if (raw === 'llm_provider_response_failed') {
    return '模型供应商未返回完整结果，具体原因已记录在执行日志中'
  }
  if (
    lower.includes('no enabled accounts') ||
    lower.includes('no available accounts') ||
    lower.includes('import cookies first')
  ) {
    return '模型号池暂无可用账号，请稍后重试'
  }
  if (
    lower.includes('temporarily busy or cooling down') ||
    lower.includes('cooling down') ||
    lower.includes('all accounts are busy')
  ) {
    return '模型号池全部账号暂时繁忙或冷却中，请稍后重试'
  }
  if (lower.includes('proxy') || lower.includes('http 407') || /\b407\b/.test(lower)) {
    return '模型服务网络代理异常，请稍后重试'
  }
  if (
    lower.includes('token quota') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    /\b429\b/.test(lower) ||
    /\b402\b/.test(lower)
  ) {
    return '模型服务额度或频率受限，请稍后重试'
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('deadline')) {
    return '模型服务响应超时，请稍后重试'
  }
  if (raw === 'deepseek_harness_turn_incomplete') {
    return '模型服务未完成本轮回复，请稍后重试'
  }
  if (raw.startsWith('delivery_verification')) {
    return '本轮回复未通过交付校验，请稍后重试'
  }
  if (
    raw === 'deepseek_harness_provider_error' ||
    raw === 'deepseek_harness_turn_failed' ||
    raw === 'deepseek_harness_bridge_failed' ||
    raw === 'deepseek_harness_process_restarted' ||
    lower.includes('provider_error') ||
    lower.includes('provider error') ||
    lower.includes('upstream') ||
    lower.includes('econn') ||
    lower.includes('network') ||
    lower.includes('connect')
  ) {
    return '模型服务暂时不可用，请稍后重试'
  }
  if (ASCII_INTERNAL_CODE.test(raw) || RAW_UPSTREAM_PAYLOAD.test(raw)) {
    return '模型服务暂时不可用，请稍后重试'
  }
  return raw
}

type ChatTerminalCarrier = Pick<AgentsChatResponseDto, 'trace'>

export type ChatTerminalProjection = Readonly<{
  status: AgentLogicalTaskStatusV1
  reason: string
}>

/**
 * Reconcile a legacy/diagnostic turn verdict with the durable logical-task
 * terminal state. The verdict is allowed to describe an intermediate handoff,
 * but it cannot keep a terminal success-looking message marked partial after
 * the server has durably verified delivery.
 */
export function projectTerminalTurnVerdict(input: ChatTerminalProjection): ChatTurnVerdict | null {
  if (input.status === 'succeeded') {
    return { status: 'satisfied', reasons: [] }
  }
  if (input.status === 'failed' || input.status === 'cancelled') {
    return { status: 'failed', reasons: [input.reason] }
  }
  return null
}

/**
 * Consume the single Hono-committed logical-task state. The browser does not
 * re-arbitrate completion from delivery evidence, verdict prose, transport
 * completion or legacy request terminals.
 */
export function resolveChatTerminalProjection(
  response: ChatTerminalCarrier,
): ChatTerminalProjection {
  const state = response.trace?.logicalTaskState
  if (!state) return { status: 'failed', reason: 'logical_task_state_missing' }
  return {
    status: state.status,
    reason: String(state.reasonCode || '').trim() || 'logical_task_reason_missing',
  }
}

/**
 * 终态 result 才允许收尾本地聊天传输。物理执行窗口挂起（logicalTaskState 为
 * active / waiting_external，或 runOutcome 为 suspended / active / waiting_external）
 * 只是持久回合事件流里的中间帧，必须保持 SSE 与 activePublicTurnId 继续对账。
 */
export function isTerminalChatStreamResult(
  response: Pick<AgentsChatResponseDto, 'trace'>,
): boolean {
  const logicalStatus = response.trace?.logicalTaskState?.status
  if (logicalStatus) {
    return logicalStatus === 'succeeded'
      || logicalStatus === 'failed'
      || logicalStatus === 'cancelled'
      || logicalStatus === 'waiting_input'
  }
  const runStatus = response.trace?.runOutcome?.status
  if (runStatus === 'suspended' || runStatus === 'active' || runStatus === 'waiting_external') {
    return false
  }
  // 旧版/最小 result 信封没有生命周期投影时保持原行为，视为终态。
  return true
}

export function readChatTurnVerdict(
  response: ChatTurnVerdictCarrier,
): ChatTurnVerdict | null {
  const verdict = response.trace?.turnVerdict
  if (!verdict) return null
  const status = verdict.status
  if (status !== 'satisfied' && status !== 'partial' && status !== 'failed') return null
  const reasons = Array.isArray(verdict.reasons)
    ? verdict.reasons
      .map((item) => String(item || '').trim())
      .filter(Boolean)
    : []
  if (!reasons.length) return null
  return { status, reasons }
}

export function formatTurnVerdictSummary(
  verdict: ChatTurnVerdict | null | undefined,
): string | null {
  if (!verdict || verdict.status === 'satisfied') return null
  const labels = verdict.reasons.map((reason) => {
    switch (reason) {
      case 'llm_provider_response_failed':
        return '模型供应商未返回完整结果，具体原因已记录在执行日志中'
      case 'invalid_canvas_plan':
        return '返回的画布计划无效'
      case 'parsed_plan_without_nodes':
        return '返回的画布计划没有可创建节点'
      case 'force_asset_generation_unmet':
        return '后端判定本轮未满足强制产资产约束'
      case 'empty_response_without_execution':
        return '后端判定本轮没有可用结果，也没有执行落点'
      case 'tool_execution_issues':
        return '存在工具执行异常'
      case 'diagnostic_flags_present':
        return '存在结构诊断标记'
      case 'todo_checklist_incomplete':
        return 'Checklist 仍有未完成关键项'
      case 'video_prompt_core_fields_missing':
        return '视频提示词缺少 storyBeatPlan 或 prompt'
      case 'video_prompt_contract_missing':
        return '视频提示词缺少结构化合同'
      case 'video_prompt_explicitness_missing':
        return '视频提示词缺少显式动作清单'
      case 'video_prompt_physics_constraints_missing':
        return '视频提示词缺少物理/空间约束'
      case 'video_prompt_cinematic_precedent_missing':
        return '未说明是否可借鉴经典镜头语法'
      case 'video_prompt_preproduction_decision_missing':
        return '未声明是否需要预生产资产'
      case 'video_prompt_preproduction_assets_missing':
        return '视频提示词依赖的预生产资产尚未补齐'
      default:
        return formatChatFailureMessage(reason)
    }
  })
  const prefix = verdict.status === 'failed' ? '执行失败' : '部分完成'
  return `${prefix}：${labels.join('；')}`
}

export function isFailedChatTurn(
  response: ChatTerminalCarrier,
): boolean {
  return resolveChatTerminalProjection(response).status === 'failed'
}

export function resolveTerminalReply(input: {
  response: ChatTerminalCarrier
  originalReply: string
  verdictSummary?: string | null
}): { text: string; failed: boolean } {
  const projection = resolveChatTerminalProjection(input.response)
  const requestId = input.response.trace?.requestId
  if (projection.status === 'failed' && projection.reason === 'logical_task_state_missing') {
    return {
      text: '本轮执行失败：服务端未返回逻辑任务状态（logical_task_state_missing）。',
      failed: true,
    }
  }
  if (projection.status !== 'failed') {
    return { text: input.originalReply, failed: false }
  }
  const base = input.verdictSummary || `本轮执行失败：${formatChatFailureMessage(projection.reason)}`
  return {
    text: appendMaskedRequestId(base, requestId),
    failed: true,
  }
}

export function isAsyncSubmissionResponse(
  response: Pick<AgentsChatResponseDto, 'trace'>,
): boolean {
  const logicalState = response.trace?.logicalTaskState
  const terminalReason = String(logicalState?.reasonCode || '').trim()
  if (
    terminalReason === 'managed_async_submission' ||
    terminalReason === 'agents_bridge_request_accepted_pending'
  ) {
    return true
  }

  if (response.trace?.runtime?.deliveryReport?.satisfiedByAsyncSubmission === true) {
    return true
  }

  return response.trace?.deliveryEvidence?.artifacts.some(
    (artifact) => artifact.deliveryState === 'accepted_async',
  ) === true
}

export function resolveAssistantReplyText(input: {
  response: Pick<AgentsChatResponseDto, 'trace'>
  reply: string
}): string {
  const normalizedReply = String(input.reply || '').trim()
  if (normalizedReply) return normalizedReply
  const logicalState = input.response.trace?.logicalTaskState
  if (logicalState?.status === 'waiting_external' || logicalState?.status === 'active') {
    return isAsyncSubmissionResponse(input.response)
      ? '异步编排已持久受理；供应商是否受理与最终交付以真实任务和资产证据为准。'
      : '当前执行窗口已结束，任务已进入持久续跑。'
  }
  if (logicalState?.status === 'waiting_input') return '需要补充信息后才能继续执行。'
  return '（空响应）'
}

export function shouldShowMissingCanvasPlanError(input: {
  hasCanvasPlan: boolean
  hasWrongCanvasPlanTag: boolean
  response: Pick<AgentsChatResponseDto, 'trace'>
}): boolean {
  if (input.hasCanvasPlan) return false
  if (input.hasWrongCanvasPlanTag) return true
  const verification = input.response.trace?.deliveryVerification
	return verification?.status === 'unsatisfied' &&
		input.response.trace?.logicalTaskState?.status === 'failed'
}

export function shouldAutoAddAssistantAssetsToCanvas(input: {
  canvasPlanExecuted: boolean
  aiChatWatchAssetsEnabled: boolean
  assistantAssetCount: number
  response: Pick<AgentsChatResponseDto, 'trace'>
}): boolean {
  if (input.canvasPlanExecuted) return false
  if (!input.aiChatWatchAssetsEnabled) return false
  if (input.assistantAssetCount <= 0) return false

  const backendWroteCanvas = input.response.trace?.deliveryEvidence?.wroteCanvas === true

  if (backendWroteCanvas) return false
	if (input.response.trace?.deliveryVerification?.status === 'unsatisfied') return false
	if (input.response.trace?.logicalTaskState?.status === 'failed') return false

  return true
}
