// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  token: null as string | null,
  agentsChat: vi.fn(),
  agentsChatStream: vi.fn(),
  interruptAgentsChatTurn: vi.fn(),
  appendHomeChatSessionTurn: vi.fn(),
  getHomeChatSession: vi.fn(),
  runPublicTaskWithAuth: vi.fn(),
  fetchPublicTaskResultWithAuth: vi.fn(),
  upsertProject: vi.fn(),
  spaNavigate: vi.fn(),
  toast: vi.fn(),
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
  upsertProject: mocks.upsertProject,
}))

vi.mock('../utils/spaNavigate', () => ({ spaNavigate: mocks.spaNavigate }))
vi.mock('../ui/toast', () => ({ toast: mocks.toast }))

vi.mock('../config/useModelOptions', () => ({
  useModelOptionsState: () => ({ options: [], loading: false, error: null, retry: vi.fn() }),
  findModelOptionByIdentifier: () => null,
  getModelOptionRequestAlias: (_options: unknown[], value: string) => value,
}))

import {
  homeSessionDeleted,
  openHomeConversation,
  registerHomeComposer,
  startHomeConversation,
  useHomeSessionsStore,
} from './homeSessionsStore'
import { resetHomeGeneration } from './homeGenerationStore'
import { useHomeComposer } from './useHomeComposer'

const SESSION_KEY = 'home:11111111-1111-4111-8111-111111111111'
const OTHER_KEY = 'home:22222222-2222-4222-8222-222222222222'
const IMAGE_URL = 'http://127.0.0.1:8788/assets/local/gen/images/u/20261223/out.png'
const REF = 'http://127.0.0.1:8788/assets/local/uploads/user/u/20261223/ref.png'

function chatResponse(text = '收到。') {
  return {
    id: 'chat-1',
    vendor: 'muse',
    modelKey: 'muse-spark',
    text,
    assets: [],
    trace: {
      requestId: 'req_1',
      outputMode: 'text_only',
      toolStatusSummary: {
        totalToolCalls: 0, succeededToolCalls: 0, failedToolCalls: 0, deniedToolCalls: 0, blockedToolCalls: 0, runMs: 1830,
      },
      turnVerdict: { status: 'satisfied', reasons: [] },
      logicalTaskState: {
        version: 1,
        logicalTaskId: 'lt-1',
        status: 'succeeded',
        reasonCode: 'delivered',
        physicalRunStatus: 'completed',
        deliveryStatus: 'satisfied',
        taskNodeId: '',
        taskRevision: 1,
        updatedAt: '',
        continuationTicket: null,
      },
    },
  }
}

// 模拟 SSE：初始帧、增量帧与终态帧；返回释放句柄。
function streamWith(text = '收到。') {
  mocks.agentsChatStream.mockImplementation(async (_payload: unknown, handlers: {
    onEvent: (event: { event: string; data: Record<string, unknown> }) => void
  }) => {
    handlers.onEvent({ event: 'initial', data: { requestId: 'public-chat-turn:1', messageId: 'msg-1' } })
    handlers.onEvent({ event: 'content', data: { delta: text } })
    handlers.onEvent({ event: 'result', data: { response: chatResponse(text) } })
    return vi.fn()
  })
}

function storedSession(sessionKey: string) {
  return {
    sessionId: `row-${sessionKey}`,
    sessionKey,
    updatedAt: '2026-12-24T02:00:00.000Z',
    messages: [
      { id: 'u1', role: 'user', content: '你好', assets: [], createdAt: '' },
      { id: 'a1', role: 'assistant', content: '你好，我在。', assets: [], createdAt: '' },
    ],
  }
}

function renderComposer() {
  return renderHook(() => useHomeComposer({ onRequestLogin: vi.fn() }))
}

beforeEach(() => {
  // jsdom 没有实现 Object URL 的释放接口。
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true })
  mocks.token = 'session'
  mocks.appendHomeChatSessionTurn.mockResolvedValue(undefined)
  mocks.interruptAgentsChatTurn.mockResolvedValue({})
  streamWith()
  window.history.replaceState({}, '', '/home')
  resetHomeGeneration()
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  registerHomeComposer(null)
  resetHomeGeneration()
  useHomeSessionsStore.setState({ items: [], loading: false, ready: false, error: '', activeKey: null, busy: false, revision: 0 })
})

describe('useHomeComposer conversation flow', () => {
  it('restores the conversation named by ?conversation= when it mounts', async () => {
    window.history.replaceState({}, '', `/home?conversation=${encodeURIComponent(SESSION_KEY)}`)
    mocks.getHomeChatSession.mockResolvedValue(storedSession(SESSION_KEY))
    const { result } = renderComposer()

    expect(result.current.restoring).toBe(true)
    await waitFor(() => expect(result.current.restoring).toBe(false))
    expect(result.current.sessionKey).toBe(SESSION_KEY)
    expect(result.current.turns.map((turn) => [turn.user.content, turn.assistant.content])).toEqual([['你好', '你好，我在。']])
  })

  it('falls back to the empty state and clears the url when that conversation no longer exists', async () => {
    window.history.replaceState({}, '', `/home?conversation=${encodeURIComponent(SESSION_KEY)}`)
    mocks.getHomeChatSession.mockRejectedValue(Object.assign(new Error('找不到该会话'), { status: 404 }))
    const { result } = renderComposer()

    await waitFor(() => expect(result.current.restoring).toBe(false))
    expect(result.current.turns).toEqual([])
    expect(result.current.sessionKey).toBeNull()
    expect(window.location.search).toBe('')
  })

  it('keeps the url when the conversation fails to load for other reasons', async () => {
    window.history.replaceState({}, '', `/home?conversation=${encodeURIComponent(SESSION_KEY)}`)
    mocks.getHomeChatSession.mockRejectedValue(new Error('network error'))
    const { result } = renderComposer()

    await waitFor(() => expect(result.current.restoring).toBe(false))
    expect(window.location.search).toBe(`?conversation=${encodeURIComponent(SESSION_KEY)}`)
  })

  it('streams a sent message into the thread, syncs the url and clears the draft', async () => {
    streamWith('收到。')
    const { result } = renderComposer()

    act(() => result.current.setPrompt('你好，请只回复两个字：收到'))
    await act(async () => { await result.current.submit() })

    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('ready'))
    expect(mocks.agentsChatStream).toHaveBeenCalledWith(expect.objectContaining({
      sessionKey: expect.stringMatching(/^home:/),
      modelKey: 'muse-spark',
      prompt: '你好，请只回复两个字：收到',
    }), expect.anything())
    const [turn] = result.current.turns
    expect(turn.user.content).toBe('你好，请只回复两个字：收到')
    expect(turn.assistant).toMatchObject({ status: 'ready', content: '收到。' })
    expect(turn.assistant.detail).toContainEqual({ label: '耗时', value: '1.8 s' })
    expect(result.current.sessionKey).toBe(mocks.agentsChatStream.mock.calls[0][0].sessionKey)
    expect(window.location.search).toBe(`?conversation=${encodeURIComponent(result.current.sessionKey ?? '')}`)
    expect(result.current.prompt).toBe('')
  })

  it('falls back to the blocking agentsChat request when VITE_HOME_CHAT_STREAM is off', async () => {
    const previous = import.meta.env.VITE_HOME_CHAT_STREAM
    import.meta.env.VITE_HOME_CHAT_STREAM = '0'
    try {
      mocks.agentsChat.mockResolvedValue(chatResponse('阻塞回复'))
      const { result } = renderComposer()

      act(() => result.current.setPrompt('你好'))
      await act(async () => { await result.current.submit() })

      await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('ready'))
      expect(mocks.agentsChat).toHaveBeenCalled()
      expect(mocks.agentsChatStream).not.toHaveBeenCalled()
      expect(result.current.turns[0].assistant.content).toBe('阻塞回复')
    } finally {
      import.meta.env.VITE_HOME_CHAT_STREAM = previous
    }
  })

  it('turns a rejected request into a retryable 小 T notice instead of restoring the draft', async () => {
    mocks.agentsChatStream.mockRejectedValueOnce(Object.assign(new Error('积分不足，无法调用三方生成，请联系管理员分配额度'), {
      status: 402,
      code: 'team_insufficient_credits',
    }))
    const { result } = renderComposer()

    act(() => result.current.setPrompt('你好'))
    await act(async () => { await result.current.submit() })

    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('failed'))
    expect(result.current.turns[0].assistant).toMatchObject({
      status: 'failed',
      retryable: true,
      content: '积分不足，无法调用三方生成，请联系管理员分配额度',
    })
    expect(result.current.turns[0].assistant.detail).toContainEqual({ label: '状态', value: '失败（HTTP 402）' })
    expect(result.current.prompt).toBe('')

    streamWith('收到')
    await act(async () => { await result.current.retryTurn(result.current.turns[0].id) })

    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('ready'))
    expect(result.current.turns).toHaveLength(1)
    expect(result.current.turns[0].assistant).toMatchObject({ status: 'ready', content: '收到' })
  })

  it('reuses one conversation for follow-up messages and lets a new conversation return to the empty state', async () => {
    const { result } = renderComposer()

    act(() => result.current.setPrompt('第一句'))
    await act(async () => { await result.current.submit() })
    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('ready'))

    act(() => result.current.setPrompt('第二句'))
    await act(async () => { await result.current.submit() })
    await waitFor(() => expect(result.current.turns[1]?.assistant.status).toBe('ready'))

    const firstKey = mocks.agentsChatStream.mock.calls[0][0].sessionKey
    expect(firstKey).toMatch(/^home:/)
    expect(mocks.agentsChatStream.mock.calls[1][0].sessionKey).toBe(firstKey)
    expect(result.current.turns.map((turn) => turn.user.content)).toEqual(['第一句', '第二句'])
    expect(result.current.sessionKey).toBe(firstKey)
    expect(window.location.search).toBe(`?conversation=${encodeURIComponent(firstKey)}`)

    act(() => result.current.selectSession(null))

    expect(result.current.turns).toEqual([])
    expect(result.current.sessionKey).toBeNull()
    expect(window.location.search).toBe('')
  })

  it('queues a second message in the same conversation behind the running one', async () => {
    let releaseFirst: () => void = () => undefined
    mocks.agentsChatStream.mockImplementationOnce((_payload: unknown, handlers: {
      onEvent: (event: { event: string; data: Record<string, unknown> }) => void
    }) => new Promise((resolve) => {
      releaseFirst = () => {
        handlers.onEvent({ event: 'result', data: { response: chatResponse('第一条回复') } })
        resolve(vi.fn())
      }
    }))
    streamWith('第二条回复')
    const { result } = renderComposer()

    act(() => result.current.setPrompt('第一句'))
    await act(async () => { await result.current.submit() })
    act(() => result.current.setPrompt('第二句'))
    await act(async () => { await result.current.submit() })

    await waitFor(() => expect(result.current.turns).toHaveLength(2))
    expect(result.current.turns[0].assistant.status).toBe('pending')
    expect(result.current.turns[1].assistant).toMatchObject({ status: 'queued', queuePosition: 1 })
    expect(mocks.agentsChatStream).toHaveBeenCalledTimes(1)

    await act(async () => { releaseFirst() })
    await waitFor(() => expect(result.current.turns[0].assistant.status).toBe('ready'))
    await waitFor(() => expect(result.current.turns[1].assistant.status).toBe('ready'))
    expect(result.current.turns[1].assistant.content).toBe('第二条回复')
  })

  it('binds a generation to a conversation, writes a pending placeholder then the finished result', async () => {
    mocks.runPublicTaskWithAuth.mockResolvedValue({
      vendor: 'muse',
      result: {
        id: 'task-1',
        kind: 'text_to_image',
        status: 'succeeded',
        assets: [{ type: 'image', url: IMAGE_URL, assetName: 'Image | demo' }],
        raw: {},
      },
    })
    const { result } = renderComposer()

    act(() => result.current.setMode('image'))
    act(() => result.current.setAspectRatio('9:16'))
    act(() => result.current.setPrompt('一只在窗边打盹的猫'))
    await act(async () => { await result.current.submit() })

    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('ready'))
    expect(mocks.runPublicTaskWithAuth).toHaveBeenCalledWith(expect.objectContaining({
      request: expect.objectContaining({ kind: 'text_to_image', extras: expect.objectContaining({ modelKey: 'muse-image-2.0', aspectRatio: '9:16' }) }),
    }))
    expect(result.current.turns[0].assistant).toMatchObject({ status: 'ready', content: '' })
    expect(result.current.turns[0].assistant.assets).toEqual([
      { type: 'image', url: IMAGE_URL, title: 'Image | demo', thumbnailUrl: null, vendor: null, modelKey: null, taskId: 'task-1' },
    ])
    const key = result.current.sessionKey
    expect(key).toMatch(/^home:/)
    expect(window.location.search).toBe(`?conversation=${encodeURIComponent(key ?? '')}`)
    await waitFor(() => expect(mocks.appendHomeChatSessionTurn).toHaveBeenCalledTimes(2))
    expect(mocks.appendHomeChatSessionTurn.mock.calls[0][1]).toMatchObject({
      clientTurnId: result.current.turns[0].id,
      kind: 'image',
      prompt: '一只在窗边打盹的猫',
      modelKey: 'muse-image-2.0',
      taskId: 'task-1',
      status: 'pending',
    })
    expect(mocks.appendHomeChatSessionTurn.mock.calls[1]).toEqual([key, {
      clientTurnId: result.current.turns[0].id,
      kind: 'image',
      prompt: '一只在窗边打盹的猫',
      referenceImages: [],
      modelKey: 'muse-image-2.0',
      taskId: 'task-1',
      status: 'succeeded',
      assets: [{ type: 'image', url: IMAGE_URL, title: 'Image | demo' }],
    }])
  })

  it('stores a failed generation with its reason, and replaces it when the retry succeeds', async () => {
    mocks.runPublicTaskWithAuth.mockResolvedValue({
      vendor: 'muse',
      result: { id: 'task-2', kind: 'image_to_video', status: 'failed', assets: [], raw: { error: '号池繁忙' } },
    })
    const { result } = renderComposer()
    const ref = 'http://127.0.0.1:8788/assets/local/uploads/user/u/20261223/ref.png'

    act(() => result.current.setMode('video'))
    act(() => result.current.attachments.restoreReferences([ref]))
    act(() => result.current.setPrompt('让画面动起来'))
    await act(async () => { await result.current.submit() })

    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('failed'))
    expect(result.current.turns[0].assistant).toMatchObject({ status: 'failed', content: '号池繁忙', retryable: true })
    expect(result.current.attachments.references).toEqual([])
    const key = result.current.sessionKey
    await waitFor(() => expect(mocks.appendHomeChatSessionTurn).toHaveBeenCalledTimes(2))
    expect(mocks.appendHomeChatSessionTurn.mock.calls[1]).toEqual([key, {
      clientTurnId: result.current.turns[0].id,
      kind: 'video',
      prompt: '让画面动起来',
      referenceImages: [ref],
      modelKey: 'muse-video-2.0',
      taskId: 'task-2',
      status: 'failed',
      message: '号池繁忙',
    }])

    act(() => result.current.editTurn(result.current.turns[0].id))

    expect(result.current.prompt).toBe('让画面动起来')
    expect(result.current.attachments.references.map((item) => [item.status, item.url])).toEqual([['ready', ref]])

    mocks.runPublicTaskWithAuth.mockResolvedValue({
      vendor: 'muse',
      result: { id: 'task-3', kind: 'image_to_video', status: 'succeeded', assets: [{ type: 'video', url: `${REF}/clip.mp4` }], raw: {} },
    })
    await act(async () => { await result.current.retryTurn(result.current.turns[0].id) })

    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('ready'))
    await waitFor(() => expect(mocks.appendHomeChatSessionTurn).toHaveBeenCalledTimes(4))
    // 同一个 clientTurnId 再次落库，服务端据此替换上一次的失败记录。
    expect(mocks.appendHomeChatSessionTurn.mock.calls[2][0]).toBe(key)
    expect(mocks.appendHomeChatSessionTurn.mock.calls[3][1]).toMatchObject({ status: 'succeeded', taskId: 'task-3' })
    expect(mocks.appendHomeChatSessionTurn.mock.calls[0][1].clientTurnId)
      .toBe(mocks.appendHomeChatSessionTurn.mock.calls[3][1].clientTurnId)
  })

  it('does not write a generation to history when the request is rejected before a task exists', async () => {
    mocks.runPublicTaskWithAuth.mockRejectedValue(Object.assign(new Error('积分不足，无法调用三方生成，请联系管理员分配额度'), { status: 402 }))
    const { result } = renderComposer()

    act(() => result.current.setMode('image'))
    act(() => result.current.setPrompt('一只猫'))
    await act(async () => { await result.current.submit() })

    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('failed'))
    expect(result.current.turns[0].assistant).toMatchObject({ status: 'failed', retryable: true })
    expect(mocks.appendHomeChatSessionTurn).not.toHaveBeenCalled()
  })

  it('keeps polling a generation until the task reaches a terminal state', async () => {
    vi.useFakeTimers()
    try {
      mocks.runPublicTaskWithAuth.mockResolvedValue({
        vendor: 'muse',
        result: {
          id: 'task-poll', kind: 'text_to_video', status: 'running', assets: [], raw: {},
          progress: { stage: 'generating', progress: 40, elapsedSeconds: 12, queueElapsedSeconds: 2, statusText: '正在渲染 15 秒视频' },
        },
      })
      mocks.fetchPublicTaskResultWithAuth.mockResolvedValue({
        vendor: 'muse',
        result: { id: 'task-poll', kind: 'text_to_video', status: 'succeeded', assets: [{ type: 'video', url: `${REF}/clip.mp4` }], raw: {} },
      })
      const { result } = renderComposer()

      act(() => result.current.setMode('video'))
      act(() => result.current.setDurationSeconds(15))
      act(() => result.current.setPrompt('让画面动起来'))
      await act(async () => { await result.current.submit() })
      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(result.current.turns[0].assistant.statusMessage).toBe('正在渲染 15 秒视频')
      await act(async () => { await vi.advanceTimersByTimeAsync(1_600) })
      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(result.current.turns[0].assistant.status).toBe('ready')
      expect(mocks.fetchPublicTaskResultWithAuth).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task-poll', taskKind: 'text_to_video' }))
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('useHomeComposer and the sidebar', () => {
  it('publishes the open conversation without locking the list while a turn is running', async () => {
    let release: () => void = () => undefined
    mocks.agentsChatStream.mockImplementationOnce((_payload: unknown, handlers: {
      onEvent: (event: { event: string; data: Record<string, unknown> }) => void
    }) => new Promise((resolve) => {
      release = () => {
        handlers.onEvent({ event: 'result', data: { response: chatResponse() } })
        resolve(vi.fn())
      }
    }))
    const { result, unmount } = renderComposer()

    act(() => result.current.setPrompt('你好'))
    await act(async () => { await result.current.submit() })
    await waitFor(() => expect(result.current.sessionKey).not.toBeNull())
    expect(useHomeSessionsStore.getState()).toMatchObject({ activeKey: result.current.sessionKey })
    expect(useHomeSessionsStore.getState().busy).toBe(false)

    await act(async () => { release() })
    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('ready'))
    expect(useHomeSessionsStore.getState().revision).toBeGreaterThanOrEqual(2)

    unmount()
    expect(useHomeSessionsStore.getState().activeKey).toBeNull()
  })

  it('keeps a running turn alive when switching to another conversation', async () => {
    let release: () => void = () => undefined
    mocks.agentsChatStream.mockImplementationOnce((_payload: unknown, handlers: {
      onEvent: (event: { event: string; data: Record<string, unknown> }) => void
    }) => new Promise((resolve) => {
      release = () => {
        handlers.onEvent({ event: 'result', data: { response: chatResponse('后台完成') } })
        resolve(vi.fn())
      }
    }))
    let originalKey = ''
    mocks.getHomeChatSession.mockImplementation(async (key: string) => storedSession(key))
    const { result } = renderComposer()

    act(() => result.current.setPrompt('第一句'))
    await act(async () => { await result.current.submit() })
    await waitFor(() => expect(result.current.turns[0]?.assistant.status).toBe('pending'))
    originalKey = result.current.sessionKey ?? ''

    act(() => openHomeConversation(OTHER_KEY))
    await waitFor(() => expect(result.current.sessionKey).toBe(OTHER_KEY))
    expect(result.current.turns.map((turn) => turn.assistant.content)).toEqual(['你好，我在。'])

    await act(async () => { release() })
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('小 T 已回复'), 'success', expect.anything()))

    act(() => openHomeConversation(originalKey))
    await waitFor(() => expect(result.current.turns.some((turn) => turn.assistant.content === '后台完成')).toBe(true))
  })

  it('opens a conversation chosen in the sidebar in place', async () => {
    const { result } = renderComposer()
    mocks.getHomeChatSession.mockResolvedValue(storedSession(SESSION_KEY))

    act(() => openHomeConversation(SESSION_KEY))
    await waitFor(() => expect(result.current.restoring).toBe(false))

    expect(mocks.spaNavigate).not.toHaveBeenCalled()
    expect(result.current.sessionKey).toBe(SESSION_KEY)
    expect(result.current.turns.map((turn) => turn.assistant.content)).toEqual(['你好，我在。'])
    expect(window.location.search).toBe(`?conversation=${encodeURIComponent(SESSION_KEY)}`)
  })

  it('stays on the open conversation when the chosen one cannot be opened', async () => {
    const { result } = renderComposer()
    mocks.getHomeChatSession.mockResolvedValue(storedSession(SESSION_KEY))
    act(() => openHomeConversation(SESSION_KEY))
    await waitFor(() => expect(result.current.restoring).toBe(false))

    mocks.getHomeChatSession.mockRejectedValue(Object.assign(new Error('找不到该会话'), { status: 404 }))
    act(() => openHomeConversation(OTHER_KEY))
    await waitFor(() => expect(result.current.restoring).toBe(false))

    expect(result.current.sessionKey).toBe(SESSION_KEY)
    expect(window.location.search).toBe(`?conversation=${encodeURIComponent(SESSION_KEY)}`)
    expect(mocks.toast).toHaveBeenCalledWith('这段对话已不存在', 'error')
    expect(useHomeSessionsStore.getState().revision).toBe(1)
  })

  it('returns to the empty state when the open conversation is deleted from the sidebar', async () => {
    const { result } = renderComposer()
    mocks.getHomeChatSession.mockResolvedValue(storedSession(SESSION_KEY))
    act(() => openHomeConversation(SESSION_KEY))
    await waitFor(() => expect(result.current.restoring).toBe(false))

    act(() => homeSessionDeleted(OTHER_KEY))
    expect(result.current.sessionKey).toBe(SESSION_KEY)

    act(() => homeSessionDeleted(SESSION_KEY))
    expect(result.current.turns).toEqual([])
    expect(result.current.sessionKey).toBeNull()
    expect(window.location.search).toBe('')
  })

  it('starts a new conversation in place when the home page is open', async () => {
    const { result } = renderComposer()
    mocks.getHomeChatSession.mockResolvedValue(storedSession(SESSION_KEY))
    act(() => openHomeConversation(SESSION_KEY))
    await waitFor(() => expect(result.current.restoring).toBe(false))

    act(() => startHomeConversation({ prompt: '以这张图续画', referenceUrls: [REF] }))

    expect(mocks.spaNavigate).not.toHaveBeenCalled()
    expect(result.current.turns).toEqual([])
    expect(result.current.sessionKey).toBeNull()
    expect(result.current.prompt).toBe('以这张图续画')
    expect(result.current.attachments.references.map((item) => [item.status, item.url])).toEqual([['ready', REF]])
  })

  it('names a new canvas after the first line of the given title or prompt', async () => {
    mocks.upsertProject.mockResolvedValue({ id: 'project-1' })
    const { result } = renderComposer()

    await act(async () => { await result.current.openCanvas('雨夜巷口的第一句\n第二行', [], { name: '自定义\n标题' }) })
    expect(mocks.upsertProject).toHaveBeenLastCalledWith({ name: '自定义' })

    await act(async () => { await result.current.openCanvas('雨夜巷口的第一句\n第二行') })
    expect(mocks.upsertProject).toHaveBeenLastCalledWith({ name: '雨夜巷口的第一句' })

    await act(async () => { await result.current.openCanvas('') })
    expect(mocks.upsertProject).toHaveBeenLastCalledWith({ name: '未命名画布' })
  })

  it('navigates to the home page and hands the seed over when no home page is mounted', async () => {
    startHomeConversation({ prompt: '以这张图续画', referenceUrls: [REF] })
    openHomeConversation(SESSION_KEY)

    expect(mocks.spaNavigate).toHaveBeenNthCalledWith(1, '/home')
    expect(mocks.spaNavigate).toHaveBeenNthCalledWith(2, `/home?conversation=${encodeURIComponent(SESSION_KEY)}`)

    // 首页总会传入 initialPrompt（登录后是空串），带进来的提示词仍然优先。
    const { result } = renderHook(() => useHomeComposer({ onRequestLogin: vi.fn(), initialPrompt: '' }))
    await waitFor(() => expect(result.current.attachments.references.map((item) => item.url)).toEqual([REF]))

    expect(result.current.prompt).toBe('以这张图续画')
    // 交棒内容只消费一次。
    expect(result.current.attachments.references).toHaveLength(1)
  })
})
