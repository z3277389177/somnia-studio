import { describe, expect, it } from 'vitest'
import type { ProjectChatArtifactAssetDto, PublicConversationMessageDto } from '../api/server'
import {
  buildConversationCanvasPrompt,
  chatTurnDetail,
  failureDetail,
  formatElapsed,
  generationStatusMessage,
  homeSessionTitle,
  initialGenerationStatusMessage,
  readHomeConversationKey,
  turnsFromSessionMessages,
  writeHomeConversationKey,
} from './homeConversation'

const REF = 'https://cdn.example.com/ref.png'
const IMAGE = 'https://cdn.example.com/a.png'
const reference: ProjectChatArtifactAssetDto = { type: 'image', title: null, url: REF, thumbnailUrl: null, vendor: null, modelKey: null, taskId: null }
const generatedImage: ProjectChatArtifactAssetDto = { type: 'image', title: null, url: IMAGE, thumbnailUrl: null, vendor: null, modelKey: 'muse-image-2.0', taskId: 'task-1' }

function message(
  id: string,
  role: 'user' | 'assistant',
  content: string,
  extra: Partial<Pick<PublicConversationMessageDto, 'assets' | 'generationKind' | 'clientTurnId' | 'status' | 'taskId'>> = {},
): PublicConversationMessageDto {
  return { id, role, content, assets: [], createdAt: '2026-12-24T02:00:00.000Z', ...extra }
}

describe('home conversation url state', () => {
  it('reads and writes the conversation key without touching other query parameters', () => {
    window.history.replaceState({}, '', '/home?foo=1')
    expect(readHomeConversationKey(window.location.search)).toBeNull()

    writeHomeConversationKey('home:11111111-1111-4111-8111-111111111111')
    expect(window.location.search).toBe(
      '?foo=1&conversation=home%3A11111111-1111-4111-8111-111111111111',
    )
    expect(readHomeConversationKey(window.location.search)).toBe('home:11111111-1111-4111-8111-111111111111')

    writeHomeConversationKey(null)
    expect(window.location.search).toBe('?foo=1')
  })
})

describe('turnsFromSessionMessages', () => {
  it('pairs each user message with the assistant reply that follows it', () => {
    const turns = turnsFromSessionMessages([
      message('u1', 'user', '你好'),
      message('a1', 'assistant', '你好，我在。', { assets: [{ ...generatedImage, modelKey: null, taskId: null }] }),
      message('u2', 'user', '再来一张'),
      message('a2', 'assistant', '好的。'),
    ])

    expect(turns.map((turn) => [turn.id, turn.user.content, turn.assistant.status, turn.assistant.content])).toEqual([
      ['u1', '你好', 'ready', '你好，我在。'],
      ['u2', '再来一张', 'ready', '好的。'],
    ])
    expect(turns[0].assistant.assets).toHaveLength(1)
    // 对话回合的历史不带技术详情与参考图，界面据此隐藏对应入口。
    expect(turns[0].assistant.detail).toEqual([])
    expect(turns[0].user.referenceUrls).toEqual([])
    expect(turns[0].request).toEqual({ mode: 'chat', prompt: '你好', referenceUrls: [], modelKey: '' })
  })

  it('puts the reference images of a user message back on its bubble and request', () => {
    const turns = turnsFromSessionMessages([
      message('u1', 'user', '参考这张图写一句提示词', { assets: [reference, { ...generatedImage, type: 'audio' }] }),
      message('a1', 'assistant', '一只猫，午后窗边。'),
    ])

    expect(turns[0].user.referenceUrls).toEqual([REF])
    expect(turns[0].request).toMatchObject({ mode: 'chat', referenceUrls: [REF], prompt: '参考这张图写一句提示词' })
  })

  it('restores a finished generation with its media card, model and task id', () => {
    const turns = turnsFromSessionMessages([
      message('home-turn:image:digest:turn-1:user', 'user', '一只在窗边打盹的猫', { assets: [reference], generationKind: 'image', clientTurnId: 'turn-1' }),
      message('home-turn:image:digest:turn-1:assistant', 'assistant', '已生成 1 张图片', { assets: [generatedImage], generationKind: 'image', clientTurnId: 'turn-1' }),
    ])

    expect(turns).toHaveLength(1)
    // 回合 id 就是提交时的 clientTurnId，重试后落库才能替换同一条记录。
    expect(turns[0].id).toBe('turn-1')
    expect(turns[0].user).toMatchObject({ id: 'home-turn:image:digest:turn-1:user', referenceUrls: [REF] })
    expect(turns[0].assistant).toMatchObject({ status: 'ready', content: '', retryable: false })
    expect(turns[0].assistant.assets).toEqual([generatedImage])
    expect(turns[0].assistant.detail).toEqual([{ label: '模型', value: 'muse-image-2.0' }, { label: '任务 ID', value: 'task-1' }])
    expect(turns[0].request).toEqual({ mode: 'image', prompt: '一只在窗边打盹的猫', referenceUrls: [REF], modelKey: 'muse-image-2.0' })
  })

  it('restores a failed generation as a retryable notice that stays in its own mode', () => {
    const turns = turnsFromSessionMessages([
      message('home-turn:video:digest:turn-2:user', 'user', '让画面动起来', { generationKind: 'video', clientTurnId: 'turn-2' }),
      message('home-turn:video:digest:turn-2:assistant', 'assistant', '号池繁忙', { generationKind: 'video', clientTurnId: 'turn-2' }),
    ])

    expect(turns[0].id).toBe('turn-2')
    expect(turns[0].assistant).toMatchObject({ status: 'failed', content: '号池繁忙', retryable: true, assets: [] })
    expect(turns[0].request).toMatchObject({ mode: 'video', prompt: '让画面动起来', modelKey: '' })
  })

  it('keeps a pending generation placeholder with its task id instead of folding it into a failure', () => {
    const turns = turnsFromSessionMessages([
      message('home-turn:video:digest:turn-3:user', 'user', '让画面动起来', { generationKind: 'video', clientTurnId: 'turn-3' }),
      message('home-turn:video:digest:turn-3:assistant', 'assistant', '正在生成视频…', {
        generationKind: 'video', clientTurnId: 'turn-3', status: 'pending', taskId: 'task-9',
      }),
    ])

    expect(turns[0].id).toBe('turn-3')
    expect(turns[0].assistant).toMatchObject({
      status: 'pending',
      statusMessage: '正在生成视频…',
      taskId: 'task-9',
      retryable: false,
    })
    expect(turns[0].request).toMatchObject({ mode: 'video', prompt: '让画面动起来' })
  })

  it('marks a user message that never got a reply as retryable', () => {
    const turns = turnsFromSessionMessages([
      message('u1', 'user', '会被回复'),
      message('a1', 'assistant', '收到'),
      message('u2', 'user', '没有回复'),
    ])

    expect(turns).toHaveLength(2)
    expect(turns[1].assistant).toMatchObject({ status: 'failed', content: '这条消息没有收到回复。', retryable: true })
    expect(turns[1].request.prompt).toBe('没有回复')
  })

  it('keeps an assistant message without a preceding question as its own turn', () => {
    const turns = turnsFromSessionMessages([message('a1', 'assistant', '主动播报')])

    expect(turns).toHaveLength(1)
    expect(turns[0].user.content).toBe('')
    expect(turns[0].assistant.content).toBe('主动播报')
  })
})

describe('conversation title and canvas hand-off', () => {
  it('prefers a custom title, then the first user message, then a placeholder', () => {
    expect(homeSessionTitle({ title: ' 窗边的猫 ', firstUserMessage: '一只猫' })).toBe('窗边的猫')
    expect(homeSessionTitle({ title: '  ', firstUserMessage: '一只猫' })).toBe('一只猫')
    expect(homeSessionTitle({ title: null, firstUserMessage: null })).toBe('新对话')
  })

  it('hands the whole conversation to the canvas with references collected at the end', () => {
    const [turn] = turnsFromSessionMessages([
      message('u1', 'user', '画一只猫', { assets: [reference] }),
      message('a1', 'assistant', `第一段。\n\n第二段。`),
    ])
    const [videoTurn] = turnsFromSessionMessages([
      message('home-turn:video:d:turn-2:user', 'user', '让画面动起来', { generationKind: 'video', clientTurnId: 'turn-2' }),
      message('home-turn:video:d:turn-2:assistant', 'assistant', '', {
        generationKind: 'video',
        clientTurnId: 'turn-2',
        assets: [{ ...generatedImage, type: 'video', url: 'https://cdn.example.com/clip.mp4', modelKey: null, taskId: 'task-2' }],
      }),
    ])

    const prompt = buildConversationCanvasPrompt([turn, videoTurn])

    expect(prompt).toBe([
      '请基于下面这段对话，在画布中继续编排制作：',
      '',
      '1. 用户：画一只猫',
      '   小 T：第一段。 第二段。',
      '',
      '2. 用户：让画面动起来',
      '   生成视频：https://cdn.example.com/clip.mp4',
      '',
      '参考图：',
      REF,
    ].join('\n'))
    expect(buildConversationCanvasPrompt([])).toBe('请基于下面这段对话，在画布中继续编排制作：')
  })
})

describe('turn details', () => {
  it('formats elapsed time in ms, seconds and minutes', () => {
    expect(formatElapsed(820)).toBe('820 ms')
    expect(formatElapsed(1830)).toBe('1.8 s')
    expect(formatElapsed(65000)).toBe('1 分 05 秒')
    expect(formatElapsed(Number.NaN)).toBe('—')
  })

  it('lists model, duration and status from the chat response', () => {
    const base = {
      id: 'chat-1',
      vendor: 'muse',
      text: '收到',
      trace: {
        requestId: 'req_1',
        toolStatusSummary: {
          totalToolCalls: 0, succeededToolCalls: 0, failedToolCalls: 0, deniedToolCalls: 0, blockedToolCalls: 0, runMs: 1830,
        },
        logicalTaskState: {
          version: 1 as const,
          logicalTaskId: 'lt-1',
          status: 'succeeded' as const,
          reasonCode: 'delivered',
          physicalRunStatus: 'completed' as const,
          deliveryStatus: 'satisfied' as const,
          taskNodeId: '',
          taskRevision: 1,
          updatedAt: '',
          continuationTicket: null,
        },
      },
    }

    expect(chatTurnDetail({ response: { ...base, modelKey: 'muse-spark' }, elapsedMs: 5000 })).toEqual([
      { label: '模型', value: 'muse-spark' },
      { label: '耗时', value: '1.8 s' },
      { label: '状态', value: '已完成' },
      { label: '请求 ID', value: 'req_1' },
    ])
    expect(chatTurnDetail({
      response: {
        ...base,
        text: '',
        // 号池未回报 runMs 时回退到前端实测耗时。
        trace: {
          ...base.trace,
          toolStatusSummary: { ...base.trace.toolStatusSummary, runMs: null },
          logicalTaskState: { ...base.trace.logicalTaskState, status: 'failed', reasonCode: 'upstream_error' },
        },
      },
      elapsedMs: 420,
    })).toEqual([
      { label: '模型', value: '—' },
      { label: '耗时', value: '420 ms' },
      { label: '状态', value: '失败' },
      { label: '原因', value: 'upstream_error' },
      { label: '请求 ID', value: 'req_1' },
    ])
  })

  it('describes request failures by http status and error code', () => {
    expect(failureDetail(Object.assign(new Error('积分不足'), { status: 402, code: 'team_insufficient_credits' }))).toEqual([
      { label: '状态', value: '失败（HTTP 402）' },
      { label: '错误码', value: 'team_insufficient_credits' },
    ])
    expect(failureDetail(new Error('网络中断'))).toEqual([{ label: '状态', value: '失败' }])
  })

  it('names the generation status', () => {
    expect(generationStatusMessage('image', 'queued')).toBe('任务排队中…')
    expect(generationStatusMessage('image', 'running')).toBe('正在绘制图像…')
    expect(generationStatusMessage('video', 'running')).toBe('正在渲染视频…')
    expect(generationStatusMessage('video', 'running', {
      stage: 'generating', progress: 40, elapsedSeconds: 3, queueElapsedSeconds: 1, statusText: '正在渲染 15 秒视频',
    })).toBe('正在渲染 15 秒视频')
    expect(initialGenerationStatusMessage('image')).toBe('收到，正在绘制画面…')
    expect(initialGenerationStatusMessage('video', 15)).toBe('收到，正在生成 15 秒视频…')
  })
})
