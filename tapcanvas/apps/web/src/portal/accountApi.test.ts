import { describe, expect, it } from 'vitest'
import { parseAccountCreditsPage, parseAccountCreditSummary, parseProjectCreditsPage } from './accountApi'

const validCreditsPage = {
  creditsTotal: 100,
  creditsFrozen: 30,
  creditsAvailable: 70,
  nextCursor: null,
  items: [{
    id: 'ledger-1',
    type: 'reserve',
    amount: 30,
    taskId: 'task-1',
    taskKind: 'video',
    note: null,
    createdAt: '2026-08-14T15:00:00.000Z',
    creditsTotalAfter: 100,
    creditsFrozenAfter: 30,
    creditsAvailableAfter: 70,
    settlesReservation: false,
  }],
}

describe('account credits response contract', () => {
  it('accepts the current credits contract', () => {
    expect(parseAccountCreditsPage(validCreditsPage)).toEqual(validCreditsPage)
  })

  it('rejects the legacy balance contract instead of rendering NaN', () => {
    expect(() => parseAccountCreditsPage({
      balance: 100,
      creditsFrozen: 30,
      nextCursor: null,
      items: [{ id: 'ledger-1', type: 'reserve', amount: 30, note: null, createdAt: '2026-08-14T15:00:00.000Z' }],
    })).toThrow('creditsTotal 必须是有限数值')
  })

  it('rejects non-finite ledger balances', () => {
    expect(() => parseAccountCreditsPage({
      ...validCreditsPage,
      items: [{ ...validCreditsPage.items[0], creditsAvailableAfter: Number.NaN }],
    })).toThrow('creditsAvailableAfter 必须是有限数值')
  })
})

describe('project credits response contract', () => {
  const validProjectCredits = {
    project: { id: 'project-1', name: '雨夜短片' },
    summary: {
      frozenCredits: 12,
      deductedCredits: 30,
      releasedCredits: 8,
      settlingCount: 1,
      settledCount: 2,
      failedTaskCount: 1,
    },
    nextCursor: null,
    items: [{
      id: 'ledger-1',
      type: 'deduct',
      amount: 6,
      taskId: 'task-1',
      taskKind: 'text_to_image',
      note: 'vendor:muse',
      createdAt: '2026-12-30T10:00:00.000Z',
      settlesReservation: true,
      settlementState: 'settled',
      category: 'image',
      taskStatus: 'failed',
      nodeId: 'node-1',
      workflowExecutionId: 'exec-1',
      failureReason: 'muse 请求超时',
    }],
  }

  it('accepts the project credits contract', () => {
    expect(parseProjectCreditsPage(validProjectCredits)).toEqual(validProjectCredits)
  })

  it('rejects unknown settlement states', () => {
    expect(() => parseProjectCreditsPage({
      ...validProjectCredits,
      items: [{ ...validProjectCredits.items[0], settlementState: 'pending' }],
    })).toThrow('settlementState 无效')
  })
})

describe('account credit category summary contract', () => {
  it('accepts the five-category summary contract', () => {
    const payload = {
      totalCredits: 46,
      categories: [
        { key: 'chat', label: '对话', credits: 10, entries: 2 },
        { key: 'image', label: '生图', credits: 5, entries: 1 },
        { key: 'video', label: '生视频', credits: 20, entries: 1 },
        { key: 'compose', label: '合成', credits: 7, entries: 1 },
        { key: 'other', label: '其他', credits: 4, entries: 2 },
      ],
    }
    expect(parseAccountCreditSummary(payload)).toEqual(payload)
  })

  it('rejects a summary without categories array', () => {
    expect(() => parseAccountCreditSummary({ totalCredits: 0 })).toThrow('categories 必须是数组')
  })
})
