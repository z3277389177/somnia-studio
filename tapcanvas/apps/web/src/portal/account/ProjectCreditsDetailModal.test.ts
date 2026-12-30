import { describe, expect, it } from 'vitest'
import { presentProjectCreditEntry } from './ProjectCreditsDetailModal'

describe('project credit detail presentation', () => {
  it('distinguishes a pending freeze from a settled deduction', () => {
    expect(presentProjectCreditEntry({
      type: 'reserve',
      amount: 12,
      settlementState: 'settling',
      taskStatus: null,
      nodeId: null,
      workflowExecutionId: null,
    })).toMatchObject({
      label: '冻结积分',
      amountText: '冻结 12',
      statusLabel: '结算中',
      statusTone: 'settling',
      retryable: false,
    })
    expect(presentProjectCreditEntry({
      type: 'deduct',
      amount: 6,
      settlementState: 'settled',
      taskStatus: 'succeeded',
      nodeId: 'node-1',
      workflowExecutionId: null,
    })).toMatchObject({
      label: '实扣积分',
      amountText: '−6',
      statusLabel: '已结算',
      statusTone: 'settled',
      retryable: false,
    })
  })

  it('marks a released freeze and exposes retry for a failed task with a node', () => {
    expect(presentProjectCreditEntry({
      type: 'release',
      amount: 8,
      settlementState: 'released',
      taskStatus: 'failed',
      nodeId: 'node-2',
      workflowExecutionId: 'exec-2',
    })).toMatchObject({
      label: '解冻积分',
      amountText: '解冻 8',
      statusLabel: '任务失败',
      statusTone: 'failed',
      retryable: true,
    })
  })

  it('does not offer retry when the failed task has no canvas anchor', () => {
    expect(presentProjectCreditEntry({
      type: 'release',
      amount: 3,
      settlementState: 'released',
      taskStatus: 'failed',
      nodeId: null,
      workflowExecutionId: null,
    }).retryable).toBe(false)
  })
})
