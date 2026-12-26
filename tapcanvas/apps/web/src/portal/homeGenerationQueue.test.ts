import { describe, expect, it } from 'vitest'
import {
  POLL_BUDGET_LONG_MS,
  POLL_BUDGET_MEDIUM_MS,
  POLL_BUDGET_SHORT_MS,
  cancelQueuedTurn,
  enqueueQueueTurn,
  formatWaitSeconds,
  hasActiveQueueTurn,
  hasInFlightQueueTurns,
  pickNextQueuedTurn,
  pollBudgetMs,
  pollIntervalMs,
  queuePositionOf,
  removeQueueTurn,
  shouldDetachPolling,
} from './homeGenerationQueue'

type Turn = { turnId: string; status: 'queued' | 'dispatching' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'detached' }

const turn = (turnId: string, status: Turn['status']): Turn => ({ turnId, status })

describe('home generation queue', () => {
  it('dispatches only the head of a session FIFO and waits while one is active', () => {
    const queued = enqueueQueueTurn(enqueueQueueTurn([], turn('a', 'queued')), turn('b', 'queued'))
    expect(pickNextQueuedTurn(queued)?.turnId).toBe('a')

    const running = [turn('a', 'running'), turn('b', 'queued')]
    expect(hasActiveQueueTurn(running)).toBe(true)
    expect(pickNextQueuedTurn(running)).toBeNull()

    const finished = [turn('a', 'succeeded'), turn('b', 'queued'), turn('c', 'queued')]
    expect(pickNextQueuedTurn(finished)?.turnId).toBe('b')
    expect(queuePositionOf(finished, 'c')).toBe(2)
    expect(queuePositionOf(finished, 'a')).toBe(0)
  })

  it('supports removing and cancelling queued turns only', () => {
    const turns = [turn('a', 'running'), turn('b', 'queued'), turn('c', 'queued')]
    expect(removeQueueTurn(turns, 'b').map((item) => item.turnId)).toEqual(['a', 'c'])
    expect(cancelQueuedTurn(turns, 'b').map((item) => item.turnId)).toEqual(['a', 'c'])
    expect(cancelQueuedTurn(turns, 'a').map((item) => item.turnId)).toEqual(['a', 'b', 'c'])
    expect(hasInFlightQueueTurns(turns)).toBe(true)
    expect(hasInFlightQueueTurns([turn('a', 'succeeded')])).toBe(false)
  })

  it('uses fast polling in the first 15 seconds and slow polling afterwards', () => {
    expect(pollIntervalMs(0)).toBe(1_500)
    expect(pollIntervalMs(14_999)).toBe(1_500)
    expect(pollIntervalMs(15_000)).toBe(3_500)
  })

  it('budgets polling by video duration and detaches after the wall-clock budget', () => {
    expect(pollBudgetMs(6)).toBe(POLL_BUDGET_SHORT_MS)
    expect(pollBudgetMs(10)).toBe(POLL_BUDGET_SHORT_MS)
    expect(pollBudgetMs(15)).toBe(POLL_BUDGET_MEDIUM_MS)
    expect(pollBudgetMs(20)).toBe(POLL_BUDGET_LONG_MS)
    expect(pollBudgetMs(30)).toBe(POLL_BUDGET_LONG_MS)

    const createdAt = 1_000_000
    expect(shouldDetachPolling({ createdAt, now: createdAt + POLL_BUDGET_SHORT_MS - 1, durationSeconds: 6 })).toBe(false)
    expect(shouldDetachPolling({ createdAt, now: createdAt + POLL_BUDGET_SHORT_MS, durationSeconds: 6 })).toBe(true)
    expect(shouldDetachPolling({ createdAt, now: createdAt + POLL_BUDGET_MEDIUM_MS, durationSeconds: 15 })).toBe(true)
    expect(shouldDetachPolling({ createdAt, now: createdAt + POLL_BUDGET_MEDIUM_MS, durationSeconds: 30 })).toBe(false)
  })

  it('shows the wait timer only after 3 seconds without milliseconds', () => {
    expect(formatWaitSeconds(2_999)).toBeNull()
    expect(formatWaitSeconds(3_000)).toBe('已等待 3 秒')
    expect(formatWaitSeconds(12_900)).toBe('已等待 12 秒')
  })
})
