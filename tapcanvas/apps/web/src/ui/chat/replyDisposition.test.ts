import type { AgentLogicalTaskStateV1 } from '@tapcanvas/agent-observability'
import { describe, expect, it } from 'vitest'

import {
  appendMaskedRequestId,
  formatChatFailureMessage,
  formatTurnVerdictSummary,
  isAsyncSubmissionResponse,
  isRunningPlaceholderSummary,
  isTerminalChatStreamResult,
  maskChatRequestId,
  projectTerminalTurnVerdict,
  resolveAssistantReplyText,
  resolveChatTerminalProjection,
  resolveTerminalReply,
  shouldAutoAddAssistantAssetsToCanvas,
  shouldShowMissingCanvasPlanError,
} from './replyDisposition'

it('labels provider failures without claiming a structural failure', () => {
  expect(formatTurnVerdictSummary({ status: 'failed', reasons: ['llm_provider_response_failed'] }))
    .toBe('执行失败：模型供应商未返回完整结果，具体原因已记录在执行日志中')
})

it('maps internal provider and pool error codes to readable Chinese without exposing raw codes', () => {
  expect(formatTurnVerdictSummary({ status: 'failed', reasons: ['deepseek_harness_provider_error'] }))
    .toBe('执行失败：模型服务暂时不可用，请稍后重试')
  expect(formatChatFailureMessage('400: {"message":"No enabled accounts, import cookies first"}'))
    .toBe('模型号池暂无可用账号，请稍后重试')
  expect(formatChatFailureMessage('All accounts are temporarily busy or cooling down, retry later'))
    .toBe('模型号池全部账号暂时繁忙或冷却中，请稍后重试')
  expect(formatChatFailureMessage('proxy_err: HTTP CONNECT failed'))
    .toBe('模型服务网络代理异常，请稍后重试')
  expect(formatChatFailureMessage('deepseek_harness_turn_incomplete'))
    .toBe('模型服务未完成本轮回复，请稍后重试')
})

it('detects the running placeholder so terminal failures can clear it', () => {
  expect(isRunningPlaceholderSummary('小 T 正在执行当前回合')).toBe(true)
  expect(isRunningPlaceholderSummary('等待执行器受理…')).toBe(true)
  expect(isRunningPlaceholderSummary('正在整理最终结果')).toBe(true)
  expect(isRunningPlaceholderSummary('正在应用节点方案')).toBe(false)
})

it('keeps a masked request id on failed terminal replies', () => {
  const turnId = 'public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2b413408fc027b507529a251e77d0952'
  expect(maskChatRequestId(turnId)).toBe('public-chat-turn:14da1fd2…7d0952')
  expect(appendMaskedRequestId('执行失败', turnId)).toBe('执行失败（请求 ID：public-chat-turn:14da1fd2…7d0952）')
  expect(resolveTerminalReply({
    response: {
      trace: {
        logicalTaskState: logicalTaskState('failed', 'deepseek_harness_provider_error'),
        requestId: turnId,
      },
    },
    originalReply: '',
    verdictSummary: '执行失败：模型服务暂时不可用，请稍后重试',
  })).toEqual({
    text: `执行失败：模型服务暂时不可用，请稍后重试（请求 ID：public-chat-turn:14da1fd2…7d0952）`,
    failed: true,
  })
})

function logicalTaskState(
  status: AgentLogicalTaskStateV1['status'],
  reasonCode: string,
): AgentLogicalTaskStateV1 {
  const terminal = status === 'succeeded' || status === 'failed' || status === 'cancelled'
  return {
    version: 1,
    logicalTaskId: 'turn-1',
    status,
    reasonCode,
    physicalRunStatus: status === 'active' ? 'running' : status === 'waiting_external' ? 'handed_off' : 'completed',
    deliveryStatus: status === 'succeeded' ? 'satisfied' : terminal ? 'unsatisfied' : 'pending',
    taskNodeId: 'root',
    taskRevision: 1,
    updatedAt: '2026-08-30T00:00:00.000Z',
    continuationTicket: null,
  }
}

describe('logical task disposition', () => {
  it('treats a suspended physical window as a non-terminal result frame', () => {
    expect(isTerminalChatStreamResult({
      trace: { logicalTaskState: logicalTaskState('active', 'physical_window_suspended') },
    })).toBe(false)
    expect(isTerminalChatStreamResult({
      trace: { logicalTaskState: logicalTaskState('waiting_external', 'managed_async_submission') },
    })).toBe(false)
    expect(isTerminalChatStreamResult({
      trace: { runOutcome: { status: 'suspended' } },
    } as unknown as Parameters<typeof isTerminalChatStreamResult>[0])).toBe(false)
    expect(isTerminalChatStreamResult({
      trace: { logicalTaskState: logicalTaskState('succeeded', 'delivery_verification_satisfied') },
    })).toBe(true)
    expect(isTerminalChatStreamResult({
      trace: { logicalTaskState: logicalTaskState('failed', 'provider_task_failed') },
    })).toBe(true)
    expect(isTerminalChatStreamResult({
      trace: { logicalTaskState: logicalTaskState('waiting_input', 'needs_input') },
    })).toBe(true)
    expect(isTerminalChatStreamResult({
      trace: {},
    } as unknown as Parameters<typeof isTerminalChatStreamResult>[0])).toBe(true)
  })

  it('fails explicitly when the server omits the logical task state', () => {
    expect(resolveTerminalReply({
      response: { trace: {} } as unknown as Parameters<typeof resolveTerminalReply>[0]['response'],
      originalReply: '已完成。',
    })).toEqual({
      text: '本轮执行失败：服务端未返回逻辑任务状态（logical_task_state_missing）。',
      failed: true,
    })
  })

  it('uses only the committed logical task state as lifecycle authority', () => {
    expect(resolveChatTerminalProjection({
      trace: {
        logicalTaskState: logicalTaskState('succeeded', 'delivery_verification_satisfied'),
        deliveryVerification: {
          version: 2,
          contractHash: 'diagnostic-only',
          status: 'unsatisfied',
          criteria: [],
          verifiedAt: '2026-08-30T00:00:00.000Z',
        },
        turnVerdict: { status: 'failed', reasons: ['diagnostic_only'] },
      },
    })).toEqual({ status: 'succeeded', reason: 'delivery_verification_satisfied' })
  })

  it('clears an intermediate partial verdict when the durable task succeeds', () => {
    expect(projectTerminalTurnVerdict({
      status: 'succeeded',
      reason: 'delivery_verification_satisfied',
    })).toEqual({ status: 'satisfied', reasons: [] })
    expect(projectTerminalTurnVerdict({
      status: 'failed',
      reason: 'provider_task_failed',
    })).toEqual({ status: 'failed', reasons: ['provider_task_failed'] })
    expect(projectTerminalTurnVerdict({
      status: 'waiting_external',
      reason: 'managed_async_submission',
    })).toBeNull()
  })

  it('preserves active and waiting states without projecting a terminal failure', () => {
    expect(resolveTerminalReply({
      response: { trace: { logicalTaskState: logicalTaskState('waiting_external', 'managed_async_submission') } },
      originalReply: '任务已提交，等待外部结果。',
    })).toEqual({ text: '任务已提交，等待外部结果。', failed: false })
    expect(resolveAssistantReplyText({
      response: { trace: { logicalTaskState: logicalTaskState('waiting_external', 'managed_async_submission') } },
      reply: '',
    })).toBe('异步编排已持久受理；供应商是否受理与最终交付以真实任务和资产证据为准。')
    expect(resolveAssistantReplyText({
      response: { trace: { logicalTaskState: logicalTaskState('waiting_input', 'request_user_input_pending') } },
      reply: '',
    })).toBe('需要补充信息后才能继续执行。')
  })

  it('keeps delivery evidence useful for side-effect projections, not terminal arbitration', () => {
    expect(isAsyncSubmissionResponse({
      trace: { logicalTaskState: logicalTaskState('waiting_external', 'managed_async_submission') },
    })).toBe(true)
    expect(shouldShowMissingCanvasPlanError({
      hasCanvasPlan: false,
      hasWrongCanvasPlanTag: false,
      response: {
        trace: {
          logicalTaskState: logicalTaskState('failed', 'delivery_verification_failed'),
          deliveryVerification: {
            version: 2,
            contractHash: 'contract-1',
            status: 'unsatisfied',
            criteria: [],
            verifiedAt: '2026-08-30T00:00:00.000Z',
          },
        },
      },
    })).toBe(true)
    expect(shouldAutoAddAssistantAssetsToCanvas({
      canvasPlanExecuted: false,
      aiChatWatchAssetsEnabled: true,
      assistantAssetCount: 1,
      response: {
        trace: {
          logicalTaskState: logicalTaskState('succeeded', 'delivery_verification_satisfied'),
          deliveryEvidence: {
            version: 2,
            items: [],
            artifacts: [],
            assetCount: 1,
            imageAssetCount: 1,
            videoAssetCount: 0,
            wroteCanvas: true,
            generatedAssets: true,
          },
        },
      },
    })).toBe(false)
  })
})
