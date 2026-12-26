// 首页任务队列与轮询策略的纯逻辑：不依赖 React 与网络，便于单测。

export type HomeQueueTurnStatus =
  | 'queued'
  | 'dispatching'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'detached'

export type HomeQueueTurn = Readonly<{
  turnId: string
  status: HomeQueueTurnStatus
}>

const ACTIVE_STATUSES = new Set<HomeQueueTurnStatus>(['dispatching', 'running'])

export function hasActiveQueueTurn(turns: readonly HomeQueueTurn[]): boolean {
  return turns.some((turn) => ACTIVE_STATUSES.has(turn.status))
}

// 同一会话只有队首可以派发；已有任务在跑或派发时不取下一个。
export function pickNextQueuedTurn<T extends HomeQueueTurn>(turns: readonly T[]): T | null {
  if (hasActiveQueueTurn(turns)) return null
  return turns.find((turn) => turn.status === 'queued') ?? null
}

export function enqueueQueueTurn<T extends HomeQueueTurn>(turns: readonly T[], turn: T): T[] {
  return [...turns, turn]
}

export function removeQueueTurn<T extends HomeQueueTurn>(turns: readonly T[], turnId: string): T[] {
  return turns.filter((turn) => turn.turnId !== turnId)
}

// 排队位次从 1 开始；不在排队中返回 0。
export function queuePositionOf(turns: readonly HomeQueueTurn[], turnId: string): number {
  const queued = turns.filter((turn) => turn.status === 'queued')
  const index = queued.findIndex((turn) => turn.turnId === turnId)
  return index >= 0 ? index + 1 : 0
}

export function cancelQueuedTurn<T extends HomeQueueTurn>(turns: readonly T[], turnId: string): T[] {
  const target = turns.find((turn) => turn.turnId === turnId)
  if (!target || target.status !== 'queued') return [...turns]
  return turns.filter((turn) => turn.turnId !== turnId)
}

export function hasInFlightQueueTurns(turns: readonly HomeQueueTurn[]): boolean {
  return turns.some((turn) => turn.status === 'queued' || ACTIVE_STATUSES.has(turn.status))
}

export const POLL_FAST_WINDOW_MS = 15_000
export const POLL_FAST_INTERVAL_MS = 1_500
export const POLL_SLOW_INTERVAL_MS = 3_500
export const POLL_BUDGET_SHORT_MS = 8 * 60_000
export const POLL_BUDGET_MEDIUM_MS = 11 * 60_000
export const POLL_BUDGET_LONG_MS = 15 * 60_000

// 前 15 秒快轮询，之后放慢到 3.5 秒。
export function pollIntervalMs(elapsedSinceSubmitMs: number): number {
  return elapsedSinceSubmitMs < POLL_FAST_WINDOW_MS ? POLL_FAST_INTERVAL_MS : POLL_SLOW_INTERVAL_MS
}

// 按视频时长分档的前端主动轮询预算：6/10s → 8 分钟，15s → 11 分钟，20/30s → 15 分钟。
export function pollBudgetMs(durationSeconds?: number | null): number {
  const duration = typeof durationSeconds === 'number' && Number.isFinite(durationSeconds)
    ? Math.trunc(durationSeconds)
    : 0
  if (duration >= 20) return POLL_BUDGET_LONG_MS
  if (duration >= 15) return POLL_BUDGET_MEDIUM_MS
  return POLL_BUDGET_SHORT_MS
}

export function shouldDetachPolling(input: {
  createdAt: number
  now: number
  durationSeconds?: number | null
}): boolean {
  return input.now - input.createdAt >= pollBudgetMs(input.durationSeconds)
}

export const WAIT_TIMER_VISIBLE_AFTER_MS = 3_000

export function formatWaitSeconds(elapsedMs: number): string | null {
  if (!Number.isFinite(elapsedMs) || elapsedMs < WAIT_TIMER_VISIBLE_AFTER_MS) return null
  return `已等待 ${Math.floor(elapsedMs / 1000)} 秒`
}
