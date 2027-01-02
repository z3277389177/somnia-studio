// @vitest-environment jsdom

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  token: 'session' as string | null,
  agentsChat: vi.fn(),
  agentsChatStream: vi.fn(),
  interruptAgentsChatTurn: vi.fn(),
  appendHomeChatSessionTurn: vi.fn(),
  getHomeChatSession: vi.fn(),
  runPublicTaskWithAuth: vi.fn(),
  fetchPublicTaskResultWithAuth: vi.fn(),
  toast: vi.fn(),
  spaNavigate: vi.fn(),
}))

vi.mock('../auth/store', () => ({
  useAuth: (selector?: (state: { token: string | null; user: null }) => unknown) => {
    const state = { token: mocks.token, user: null }
    return selector ? selector(state) : state
  },
}))

vi.mock('../api/server', () => ({
  agentsChat: mocks.agentsChat,
  agentsChatStream: mocks.agentsChatStream,
  interruptAgentsChatTurn: mocks.interruptAgentsChatTurn,
  appendHomeChatSessionTurn: mocks.appendHomeChatSessionTurn,
  getHomeChatSession: mocks.getHomeChatSession,
  runPublicTaskWithAuth: mocks.runPublicTaskWithAuth,
  fetchPublicTaskResultWithAuth: mocks.fetchPublicTaskResultWithAuth,
}))

vi.mock('../ui/toast', () => ({ toast: mocks.toast }))
vi.mock('../utils/spaNavigate', () => ({ spaNavigate: mocks.spaNavigate }))

import {
  adoptPendingHomeTurns,
  cancelHomeTurn,
  deleteHomeSessionTurns,
  enqueueHomeTurn,
  getTrackedTurn,
  resetHomeGeneration,
  useHomeGenerationStore,
} from './homeGenerationStore'
import { useHomeSessionsStore } from './homeSessionsStore'

const SESSION = 'home:11111111-1111-4111-8111-111111111111'
const IMAGE_URL = 'http://127.0.0.1:8788/assets/local/gen/images/u/out.png'

function videoRequest(prompt = '让画面动起来') {
  return { mode: 'video' as const, prompt, referenceUrls: [], modelKey: 'muse-video-2.0', aspectRatio: '16:9', durationSeconds: 6 }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.token = 'session'
  mocks.appendHomeChatSessionTurn.mockResolvedValue(undefined)
  mocks.fetchPublicTaskResultWithAuth.mockResolvedValue({
    vendor: 'muse',
    result: { id: 'task-1', kind: 'text_to_video', status: 'succeeded', assets: [{ type: 'video', url: 'https://cdn.example.com/clip.mp4' }], raw: {} },
  })
  useHomeSessionsStore.setState({ items: [], loading: false, ready: false, error: '', activeKey: null, busy: false, revision: 0 })
  resetHomeGeneration()
})

afterEach(() => {
  resetHomeGeneration()
  vi.useRealTimers()
})

describe('home generation store', () => {
  it('adopts a persisted pending placeholder and resumes polling to the terminal state', async () => {
    vi.useFakeTimers()
    adoptPendingHomeTurns(SESSION, [{
      id: 'turn-pending',
      user: { id: 'turn-pending-user', content: '让画面动起来', referenceUrls: [] },
      assistant: {
        id: 'home-turn:video:digest:turn-pending:assistant',
        status: 'pending',
        content: '',
        statusMessage: '正在生成视频…',
        assets: [],
        detail: [],
        retryable: false,
        taskId: 'task-1',
        startedAt: Date.now(),
      },
      request: { mode: 'video', prompt: '让画面动起来', referenceUrls: [], modelKey: 'muse-video-2.0', aspectRatio: '16:9', durationSeconds: 6 },
    }])

    expect(getTrackedTurn(SESSION, 'turn-pending')).toMatchObject({ status: 'running', taskId: 'task-1' })
    await vi.advanceTimersByTimeAsync(1_600)
    await Promise.resolve()
    await Promise.resolve()

    expect(getTrackedTurn(SESSION, 'turn-pending')).toMatchObject({ status: 'succeeded', taskId: 'task-1' })
    expect(mocks.fetchPublicTaskResultWithAuth).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task-1' }))
    expect(mocks.appendHomeChatSessionTurn).toHaveBeenCalledWith(SESSION, expect.objectContaining({
      clientTurnId: 'turn-pending',
      status: 'succeeded',
      taskId: 'task-1',
    }))
  })

  it('does not write terminal state after the running conversation was deleted', async () => {
    vi.useFakeTimers()
    let resolvePoll: (value: unknown) => void = () => undefined
    mocks.runPublicTaskWithAuth.mockResolvedValue({
      vendor: 'muse',
      result: { id: 'task-1', kind: 'text_to_video', status: 'running', assets: [], raw: {} },
    })
    mocks.fetchPublicTaskResultWithAuth.mockImplementation(() => new Promise((resolve) => { resolvePoll = resolve }))

    enqueueHomeTurn({ sessionKey: SESSION, turnId: 'turn-1', request: videoRequest() })
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
    expect(getTrackedTurn(SESSION, 'turn-1')).toMatchObject({ status: 'running', taskId: 'task-1' })

    await vi.advanceTimersByTimeAsync(1_600)
    expect(mocks.fetchPublicTaskResultWithAuth).toHaveBeenCalledTimes(1)

    deleteHomeSessionTurns(SESSION)
    expect(useHomeGenerationStore.getState().turnsBySession[SESSION]).toBeUndefined()

    await resolvePoll({
      vendor: 'muse',
      result: { id: 'task-1', kind: 'text_to_video', status: 'succeeded', assets: [{ type: 'video', url: 'https://cdn.example.com/clip.mp4' }], raw: {} },
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(mocks.appendHomeChatSessionTurn.mock.calls.some(([, body]) => (body as { status?: string }).status === 'succeeded')).toBe(false)
  })

  it('keeps FIFO order within a session and cancels queued turns', async () => {
    mocks.runPublicTaskWithAuth.mockResolvedValue({
      vendor: 'muse',
      result: { id: 'task-img', kind: 'text_to_image', status: 'running', assets: [], raw: {} },
    })
    enqueueHomeTurn({ sessionKey: SESSION, turnId: 'first', request: videoRequest('第一条') })
    enqueueHomeTurn({ sessionKey: SESSION, turnId: 'second', request: videoRequest('第二条') })

    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    expect(getTrackedTurn(SESSION, 'first')?.status).toBe('running')
    expect(getTrackedTurn(SESSION, 'second')?.status).toBe('queued')
    expect(mocks.runPublicTaskWithAuth).toHaveBeenCalledTimes(1)

    cancelHomeTurn(SESSION, 'second')
    expect(getTrackedTurn(SESSION, 'second')).toBeNull()
  })

  it('isolates concurrent chat streams across sessions and interrupts only the selected turn', async () => {
    const SESSION_B = 'home:22222222-2222-4222-8222-222222222222'
    const streams = new Map<string, {
      onEvent: (event: { event: string; data: Record<string, unknown> }) => void
      release: ReturnType<typeof vi.fn>
    }>()
    mocks.agentsChatStream.mockImplementation(async (
      payload: { sessionKey: string },
      handlers: {
        onOpen?: (context: { turnId: string }) => void
        onEvent: (event: { event: string; data: Record<string, unknown> }) => void
      },
    ) => {
      const release = vi.fn()
      streams.set(payload.sessionKey, { onEvent: handlers.onEvent, release })
      handlers.onOpen?.({ turnId: `turn:${payload.sessionKey}` })
      return release
    })
    mocks.interruptAgentsChatTurn.mockResolvedValue({})

    enqueueHomeTurn({
      sessionKey: SESSION,
      turnId: 'chat-a',
      request: { mode: 'chat', prompt: '会话 A', referenceUrls: [], modelKey: 'muse-spark' },
    })
    enqueueHomeTurn({
      sessionKey: SESSION_B,
      turnId: 'chat-b',
      request: { mode: 'chat', prompt: '会话 B', referenceUrls: [], modelKey: 'muse-spark' },
    })
    for (let i = 0; i < 10; i += 1) await Promise.resolve()

    expect(streams.has(SESSION)).toBe(true)
    expect(streams.has(SESSION_B)).toBe(true)
    streams.get(SESSION)?.onEvent({ event: 'content', data: { delta: 'A 回复' } })
    streams.get(SESSION_B)?.onEvent({ event: 'content', data: { delta: 'B 回复' } })
    expect(getTrackedTurn(SESSION, 'chat-a')?.content).toBe('A 回复')
    expect(getTrackedTurn(SESSION_B, 'chat-b')?.content).toBe('B 回复')

    cancelHomeTurn(SESSION, 'chat-a')
    expect(mocks.interruptAgentsChatTurn).toHaveBeenCalledWith({
      sessionKey: SESSION,
      turnId: `turn:${SESSION}`,
      cancellationScope: 'logical_task',
    })
    expect(getTrackedTurn(SESSION, 'chat-a')?.status).toBe('cancelled')
    expect(getTrackedTurn(SESSION_B, 'chat-b')?.status).toBe('running')
    expect(streams.get(SESSION_B)?.release).not.toHaveBeenCalled()
  })

  it('keeps a chat turn running until a terminal result arrives', async () => {
    const streams = new Map<string, {
      onEvent: (event: { event: string; data: Record<string, unknown> }) => void
      release: ReturnType<typeof vi.fn>
    }>()
    mocks.agentsChatStream.mockImplementation(async (
      payload: { sessionKey: string },
      handlers: {
        onOpen?: (context: { turnId: string }) => void
        onEvent: (event: { event: string; data: Record<string, unknown> }) => void
      },
    ) => {
      const release = vi.fn()
      streams.set(payload.sessionKey, { onEvent: handlers.onEvent, release })
      handlers.onOpen?.({ turnId: 'turn:chat-suspended' })
      return release
    })
    enqueueHomeTurn({
      sessionKey: SESSION,
      turnId: 'chat-suspended',
      request: { mode: 'chat', prompt: '你好', referenceUrls: [], modelKey: 'muse-spark' },
    })
    for (let i = 0; i < 8; i += 1) await Promise.resolve()

    const stream = streams.get(SESSION)
    expect(stream).toBeDefined()
    const baseState = {
      version: 1,
      logicalTaskId: 'turn:chat-suspended',
      taskNodeId: 'root',
      taskRevision: 0,
      updatedAt: '2027-01-02T00:00:00.000Z',
      continuationTicket: null,
    }
    stream?.onEvent({
      event: 'result',
      data: {
        response: {
          id: 'result-suspended',
          vendor: 'agents',
          text: '',
          trace: {
            logicalTaskState: {
              ...baseState,
              status: 'waiting_external',
              reasonCode: 'physical_window_suspended',
              physicalRunStatus: 'handed_off',
              deliveryStatus: 'pending',
            },
          },
        },
      },
    })
    stream?.onEvent({ event: 'done', data: { reason: 'physical_suspended' } })
    expect(getTrackedTurn(SESSION, 'chat-suspended')?.status).toBe('running')
    expect(stream?.release).not.toHaveBeenCalled()

    stream?.onEvent({
      event: 'result',
      data: {
        response: {
          id: 'result-done',
          vendor: 'agents',
          text: '完成了',
          trace: {
            logicalTaskState: {
              ...baseState,
              status: 'succeeded',
              reasonCode: 'delivery_verified',
              physicalRunStatus: 'completed',
              deliveryStatus: 'satisfied',
            },
          },
        },
      },
    })
    expect(getTrackedTurn(SESSION, 'chat-suspended')).toMatchObject({ status: 'succeeded', content: '完成了' })
  })

  it('marks a running chat turn stop as a logical user interrupt for billing', async () => {
    mocks.agentsChatStream.mockImplementation(async () => () => {})
    mocks.interruptAgentsChatTurn.mockResolvedValue({})
    enqueueHomeTurn({
      sessionKey: SESSION,
      turnId: 'chat-turn-1',
      request: { mode: 'chat', prompt: '你好', referenceUrls: [], modelKey: 'muse-spark' },
    })
    for (let i = 0; i < 6; i += 1) await Promise.resolve()

    expect(getTrackedTurn(SESSION, 'chat-turn-1')?.status).toBe('running')
    cancelHomeTurn(SESSION, 'chat-turn-1')

    expect(mocks.interruptAgentsChatTurn).toHaveBeenCalledWith({
      sessionKey: SESSION,
      turnId: 'chat-turn-1',
      cancellationScope: 'logical_task',
    })
    expect(getTrackedTurn(SESSION, 'chat-turn-1')?.status).toBe('cancelled')
  })
})
