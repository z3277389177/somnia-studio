import type {
  AgentsChatResponseDto,
  ProjectChatArtifactAssetDto,
  PublicConversationMessageDto,
  TaskProgressDto,
} from '../api/server'
import { isHttpAssetUrl } from './homeComposerModel'

export type HomeTurnMode = 'chat' | 'image' | 'video'
export type HomeTurnStatus = 'queued' | 'pending' | 'ready' | 'failed'

export type HomeMessageDetail = Readonly<{ label: string; value: string }>

export type HomeTurnRequest = Readonly<{
  mode: HomeTurnMode
  prompt: string
  referenceUrls: readonly string[]
  modelKey: string
  aspectRatio?: string
  durationSeconds?: number
}>

export type HomeTurn = Readonly<{
  id: string
  user: Readonly<{ id: string; content: string; referenceUrls: readonly string[] }>
  assistant: Readonly<{
    id: string
    status: HomeTurnStatus
    content: string
    statusMessage: string
    assets: readonly ProjectChatArtifactAssetDto[]
    detail: readonly HomeMessageDetail[]
    retryable: boolean
    startedAt?: number
    progress?: TaskProgressDto
    taskId?: string
    queuePosition?: number
    detached?: boolean
  }>
  request: HomeTurnRequest
}>

const HOME_CONVERSATION_QUERY_KEY = 'conversation'

export function readHomeConversationKey(search: string): string | null {
  return new URLSearchParams(search).get(HOME_CONVERSATION_QUERY_KEY)?.trim() || null
}

export function writeHomeConversationKey(key: string | null): void {
  const url = new URL(window.location.href)
  if (key) url.searchParams.set(HOME_CONVERSATION_QUERY_KEY, key)
  else url.searchParams.delete(HOME_CONVERSATION_QUERY_KEY)
  window.history.replaceState(window.history.state, '', url)
}

export function resolveErrorMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message.trim() ? reason.message.trim() : fallback
}

export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.floor(ms / 60_000)} 分 ${String(Math.round((ms % 60_000) / 1000)).padStart(2, '0')} 秒`
}

type LogicalTaskState = NonNullable<AgentsChatResponseDto['trace']>['logicalTaskState']

const TASK_STATUS_LABEL: Record<LogicalTaskState['status'], string> = {
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
  active: '进行中',
  waiting_input: '等待输入',
  waiting_external: '等待后台任务',
}

export function createPendingTurn(request: HomeTurnRequest, statusMessage: string): HomeTurn {
  const id = crypto.randomUUID()
  return {
    id,
    user: { id: `${id}-user`, content: request.prompt, referenceUrls: request.referenceUrls },
    assistant: {
      id: `${id}-assistant`,
      status: 'pending',
      content: '',
      statusMessage,
      assets: [],
      detail: [],
      retryable: true,
      startedAt: Date.now(),
    },
    request,
  }
}

export function initialGenerationStatusMessage(mode: 'image' | 'video', durationSeconds?: number): string {
  if (mode === 'image') return '收到，正在绘制画面…'
  const duration = typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
    ? Math.trunc(durationSeconds)
    : 0
  return duration > 0 ? `收到，正在生成 ${duration} 秒视频…` : '收到，正在生成视频…'
}

export const HOME_CHAT_ACCEPTED_MESSAGE = '小 T 正在思考…'
export const HOME_CHAT_DISCONNECTED_MESSAGE = '连接中断，回复仍在后台生成'
export const HOME_GENERATION_DETACHED_MESSAGE = '后台生成中…'

export function chatTurnDetail(input: {
  response: AgentsChatResponseDto
  elapsedMs: number
}): HomeMessageDetail[] {
  const { response, elapsedMs } = input
  const trace = response.trace
  const state = trace?.logicalTaskState
  return [
    { label: '模型', value: response.modelKey || '—' },
    { label: '耗时', value: formatElapsed(trace?.toolStatusSummary?.runMs ?? elapsedMs) },
    ...(state ? [{ label: '状态', value: TASK_STATUS_LABEL[state.status] ?? state.status }] : []),
    ...(state && state.status !== 'succeeded' ? [{ label: '原因', value: state.reasonCode }] : []),
    ...(trace?.requestId ? [{ label: '请求 ID', value: trace.requestId }] : []),
  ]
}

export function failureDetail(reason: unknown): HomeMessageDetail[] {
  const failure = reason as { status?: unknown; code?: unknown } | null
  const status = typeof failure?.status === 'number' ? failure.status : null
  const code = typeof failure?.code === 'string' ? failure.code.trim() : ''
  return [
    { label: '状态', value: status ? `失败（HTTP ${status}）` : '失败' },
    ...(code ? [{ label: '错误码', value: code }] : []),
  ]
}

export function generationStatusMessage(
  mode: 'image' | 'video',
  status: string,
  progress?: TaskProgressDto | null,
): string {
  if (progress?.statusText) return progress.statusText
  if (status === 'queued') return '任务排队中…'
  return mode === 'image' ? '正在绘制图像…' : '正在渲染视频…'
}

const NO_REPLY_MESSAGE = '这条消息没有收到回复。'
const GENERATION_FAILED_MESSAGE = '生成失败，未返回可用原因。'

function referenceUrlsOf(message: PublicConversationMessageDto): string[] {
  return message.assets
    .filter((asset) => asset.type === 'image' && isHttpAssetUrl(asset.url))
    .map((asset) => asset.url)
}

// 历史里的生成回合只看结果：有媒体即成功，否则把落库的原因当作失败提示。
function generationReply(message: PublicConversationMessageDto, kind: 'image' | 'video'): Pick<HomeTurn, 'assistant' | 'request'> {
  const assets = message.assets
  const modelKey = assets.find((asset) => asset.modelKey)?.modelKey ?? ''
  const taskId = assets.find((asset) => asset.taskId)?.taskId ?? message.taskId ?? ''
  const request: HomeTurnRequest = { mode: kind, prompt: '', referenceUrls: [], modelKey }
  const createdAtMs = Date.parse(message.createdAt)
  if (message.status === 'pending') {
    return {
      request,
      assistant: {
        id: message.id,
        status: 'pending',
        statusMessage: `正在生成${kind === 'image' ? '图片' : '视频'}…`,
        content: '',
        assets: [],
        detail: [],
        retryable: false,
        ...(Number.isFinite(createdAtMs) ? { startedAt: createdAtMs } : {}),
        ...(taskId ? { taskId } : {}),
      },
    }
  }
  if (!assets.length) {
    return {
      request,
      assistant: {
        id: message.id,
        status: 'failed',
        statusMessage: '',
        content: message.content.trim() || GENERATION_FAILED_MESSAGE,
        assets: [],
        detail: [],
        retryable: true,
      },
    }
  }
  return {
    request,
    assistant: {
      id: message.id,
      status: 'ready',
      statusMessage: '',
      content: '',
      assets,
      detail: [{ label: '模型', value: modelKey }, { label: '任务 ID', value: taskId }].filter((item) => item.value),
      retryable: false,
    },
  }
}

export function turnsFromSessionMessages(messages: readonly PublicConversationMessageDto[]): HomeTurn[] {
  const turns: HomeTurn[] = []
  let openTurn: HomeTurn | null = null
  const closeOpenTurn = (): void => {
    if (!openTurn) return
    const keepPending = openTurn.assistant.status === 'pending' && openTurn.request.mode !== 'chat'
    turns.push(openTurn.assistant.status === 'pending' && !keepPending
      ? { ...openTurn, assistant: { ...openTurn.assistant, status: 'failed', content: NO_REPLY_MESSAGE } }
      : openTurn)
    openTurn = null
  }
  for (const message of messages) {
    if (message.role === 'user') {
      closeOpenTurn()
      const referenceUrls = referenceUrlsOf(message)
      openTurn = {
        // 生成回合的 id 就是提交时的 clientTurnId，重试后落库才能替换掉原来的记录。
        id: message.clientTurnId ?? message.id,
        user: { id: message.id, content: message.content, referenceUrls },
        assistant: {
          id: `${message.id}-assistant`,
          status: 'pending',
          content: '',
          statusMessage: '',
          assets: [],
          detail: [],
          retryable: true,
        },
        request: { mode: message.generationKind ?? 'chat', prompt: message.content, referenceUrls, modelKey: '' },
      }
      continue
    }
    if (message.generationKind) {
      const reply = generationReply(message, message.generationKind)
      if (openTurn) {
        openTurn = { ...openTurn, assistant: reply.assistant, request: { ...openTurn.request, modelKey: reply.request.modelKey } }
        closeOpenTurn()
      } else {
        turns.push({
          id: message.clientTurnId ?? message.id,
          user: { id: `${message.id}-user`, content: '', referenceUrls: [] },
          ...reply,
        })
      }
      continue
    }
    const hasReply = Boolean(message.content.trim()) || message.assets.length > 0
    const reply = {
      id: message.id,
      status: hasReply ? 'ready' as const : 'failed' as const,
      content: hasReply ? message.content : NO_REPLY_MESSAGE,
      statusMessage: '',
      assets: message.assets,
      detail: [],
      retryable: true,
    }
    if (openTurn) {
      openTurn = { ...openTurn, assistant: reply }
      closeOpenTurn()
    } else {
      turns.push({
        id: message.id,
        user: { id: `${message.id}-user`, content: '', referenceUrls: [] },
        assistant: reply,
        request: { mode: 'chat', prompt: '', referenceUrls: [], modelKey: '' },
      })
    }
  }
  closeOpenTurn()
  return turns
}

export function homeSessionTitle(session: Readonly<{ title?: string | null; firstUserMessage?: string | null }>): string {
  return session.title?.trim() || session.firstUserMessage?.trim() || '新对话'
}

// 整段对话「转入画布」时交给画布 Agent 的请求：逐轮列出提示词、回复摘录与生成结果，参考图统一挂在末尾。
export function buildConversationCanvasPrompt(turns: readonly HomeTurn[]): string {
  const referenceUrls = Array.from(new Set(turns.flatMap((turn) => turn.user.referenceUrls)))
  const lines: string[] = ['请基于下面这段对话，在画布中继续编排制作：']
  turns.forEach((turn, index) => {
    lines.push('', `${index + 1}. 用户：${turn.request.prompt || turn.user.content || '（参考图）'}`)
    if (turn.assistant.content) {
      const excerpt = turn.assistant.content.length > 400 ? `${turn.assistant.content.slice(0, 400).trimEnd()}…` : turn.assistant.content
      lines.push(`   小 T：${excerpt.replace(/\s*\n+\s*/g, ' ')}`)
    }
    for (const asset of turn.assistant.assets) {
      if (isHttpAssetUrl(asset.url)) lines.push(`   ${asset.type === 'video' ? '生成视频' : '生成图片'}：${asset.url}`)
    }
  })
  return referenceUrls.length ? `${lines.join('\n')}\n\n参考图：\n${referenceUrls.join('\n')}` : lines.join('\n')
}
