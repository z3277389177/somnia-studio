import { create } from 'zustand'
import {
  agentsChat,
  agentsChatStream,
  appendHomeChatSessionTurn,
  fetchPublicTaskResultWithAuth,
  getHomeChatSession,
  interruptAgentsChatTurn,
  runPublicTaskWithAuth,
  type AgentsChatRequestDto,
  type AgentsChatResponseDto,
  type HomeChatTurnAssetDto,
  type ProjectChatArtifactAssetDto,
  type PublicConversationMessageDto,
  type TaskProgressDto,
  type TaskResultDto,
} from '../api/server'
import { useAuth } from '../auth/store'
import { notifyAssetRefresh } from '../ui/assetEvents'
import { toast } from '../ui/toast'
import {
  HOME_CHAT_ACCEPTED_MESSAGE,
  HOME_CHAT_DISCONNECTED_MESSAGE,
  HOME_GENERATION_DETACHED_MESSAGE,
  chatTurnDetail,
  failureDetail,
  formatElapsed,
  generationStatusMessage,
  homeSessionTitle,
  initialGenerationStatusMessage,
  resolveErrorMessage,
  type HomeMessageDetail,
  type HomeTurn,
  type HomeTurnRequest,
} from './homeConversation'
import {
  buildHomeGenerationTaskPayload,
  sanitizeReferenceImageUrls,
} from './homeComposerModel'
import {
  cancelQueuedTurn,
  enqueueQueueTurn,
  hasInFlightQueueTurns,
  pickNextQueuedTurn,
  pollIntervalMs,
  removeQueueTurn,
  shouldDetachPolling,
  type HomeQueueTurnStatus,
} from './homeGenerationQueue'
import { openHomeConversation, touchHomeSessions, useHomeSessionsStore } from './homeSessionsStore'
import { findPromptGenerationAssets, readPromptGenerationTaskFailure } from './promptGenerationTaskResult'
import { traceIdFromError } from '../utils/traceCode'
import { isTerminalChatStreamResult } from '../ui/chat/replyDisposition'

export type TrackedTurnKind = 'chat' | 'image' | 'video'
export type TrackedTurnStatus = HomeQueueTurnStatus

export type TrackedTurn = Readonly<{
  turnId: string
  sessionKey: string
  kind: TrackedTurnKind
  request: HomeTurnRequest
  status: TrackedTurnStatus
  taskId?: string
  publicTurnId?: string
  traceRequestId?: string
  createdAt: number
  content: string
  statusMessage: string
  progress?: TaskProgressDto
  assets?: ProjectChatArtifactAssetDto[]
  detail?: HomeMessageDetail[]
  errorMessage?: string
  retryable?: boolean
  version: number
}>

type HomeGenerationState = {
  turnsBySession: Record<string, TrackedTurn[]>
}

const INFLIGHT_STORAGE_KEY = 'somnia.home.inflight'
const CHAT_ALIGNMENT_INTERVAL_MS = 3_500
const CHAT_ALIGNMENT_TIMEOUT_MS = 5 * 60_000
const TOAST_THROTTLE_MS = 2_000

export function isHomeChatStreamEnabled(): boolean {
  const flag = import.meta.env.VITE_HOME_CHAT_STREAM
  return !['0', 'false', 'off'].includes(String(flag ?? '').trim().toLowerCase())
}

export const useHomeGenerationStore = create<HomeGenerationState>(() => ({
  turnsBySession: {},
}))

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const streamReleases = new Map<string, () => void>()
const lastToastAt = new Map<string, number>()

function readTurns(sessionKey: string): TrackedTurn[] {
  return useHomeGenerationStore.getState().turnsBySession[sessionKey] ?? []
}

function writeTurns(sessionKey: string, turns: TrackedTurn[]): void {
  useHomeGenerationStore.setState((state) => ({
    turnsBySession: { ...state.turnsBySession, [sessionKey]: turns },
  }))
  persistInflightTurns()
}

export function getTrackedTurn(sessionKey: string, turnId: string): TrackedTurn | null {
  return readTurns(sessionKey).find((turn) => turn.turnId === turnId) ?? null
}

function patchTurn(
  sessionKey: string,
  turnId: string,
  patch: Partial<TrackedTurn>,
  expectedVersion?: number,
): TrackedTurn | null {
  const turns = readTurns(sessionKey)
  const index = turns.findIndex((turn) => turn.turnId === turnId)
  if (index < 0) return null
  const current = turns[index]
  if (typeof expectedVersion === 'number' && current.version !== expectedVersion) return null
  const next: TrackedTurn = { ...current, ...patch }
  const copy = [...turns]
  copy[index] = next
  writeTurns(sessionKey, copy)
  return next
}

function clearTurnTimer(turnId: string): void {
  const timer = timers.get(turnId)
  if (timer !== undefined) {
    clearTimeout(timer)
    timers.delete(turnId)
  }
}

function releaseStream(turnId: string): void {
  const release = streamReleases.get(turnId)
  if (release) {
    streamReleases.delete(turnId)
    try {
      release()
    } catch {
      // 本地流已断开
    }
  }
}

function persistInflightTurns(): void {
  if (typeof window === 'undefined') return
  try {
    const all = useHomeGenerationStore.getState().turnsBySession
    const inflight: Record<string, TrackedTurn[]> = {}
    for (const [sessionKey, turns] of Object.entries(all)) {
      const kept = turns.filter((turn) => hasInFlightQueueTurns([turn]))
      if (kept.length) inflight[sessionKey] = kept
    }
    if (Object.keys(inflight).length) window.sessionStorage.setItem(INFLIGHT_STORAGE_KEY, JSON.stringify(inflight))
    else window.sessionStorage.removeItem(INFLIGHT_STORAGE_KEY)
  } catch {
    // 受限环境忽略存储异常
  }
}

function toTurnAsset(asset: ProjectChatArtifactAssetDto): HomeChatTurnAssetDto {
  return {
    type: asset.type as 'image' | 'video',
    url: asset.url,
    ...(asset.thumbnailUrl ? { thumbnailUrl: asset.thumbnailUrl } : {}),
    ...(asset.title ? { title: asset.title } : {}),
  }
}

function toArtifactAsset(asset: { type: string; url: string; thumbnailUrl?: string | null; assetName?: string | null }, taskId: string): ProjectChatArtifactAssetDto {
  return {
    type: asset.type as ProjectChatArtifactAssetDto['type'],
    url: asset.url,
    title: asset.assetName ?? null,
    thumbnailUrl: asset.thumbnailUrl ?? null,
    vendor: null,
    modelKey: null,
    taskId,
  }
}

function chatPayload(turn: TrackedTurn): AgentsChatRequestDto {
  const urls = sanitizeReferenceImageUrls(turn.request.referenceUrls)
  return {
    vendor: 'auto',
    prompt: turn.request.prompt,
    displayPrompt: turn.request.prompt,
    clientPendingId: turn.turnId,
    sessionKey: turn.sessionKey,
    modelKey: turn.request.modelKey,
    ...(urls.length > 0 ? { referenceImages: urls } : {}),
    mode: 'auto',
    planOnly: false,
    forceAssetGeneration: false,
  }
}

function isNonActiveSession(sessionKey: string): boolean {
  return useHomeSessionsStore.getState().activeKey !== sessionKey
}

function sessionTitleFor(sessionKey: string, turn: TrackedTurn): string {
  const listed = useHomeSessionsStore.getState().items.find((item) => item.sessionKey === sessionKey)
  const title = listed ? homeSessionTitle(listed) : (turn.request.prompt || '新对话')
  return title.length > 16 ? `${title.slice(0, 16)}…` : title
}

function notifyCompletion(sessionKey: string, turn: TrackedTurn): void {
  if (!isNonActiveSession(sessionKey)) return
  const now = Date.now()
  if (now - (lastToastAt.get(sessionKey) ?? 0) < TOAST_THROTTLE_MS) return
  lastToastAt.set(sessionKey, now)
  const label = turn.kind === 'chat' ? '小 T 已回复' : turn.kind === 'image' ? '图片已生成' : '视频已生成'
  toast(`${sessionTitleFor(sessionKey, turn)} · ${label}`, 'success', {
    label: '查看',
    onClick: () => openHomeConversation(sessionKey),
  })
}

function finishTurn(sessionKey: string): void {
  scheduleSession(sessionKey)
}

function scheduleSession(sessionKey: string): void {
  const turns = readTurns(sessionKey)
  const next = pickNextQueuedTurn(turns)
  if (!next) return
  queueMicrotask(() => {
    const current = getTrackedTurn(sessionKey, next.turnId)
    if (!current || current.status !== 'queued') return
    const head = pickNextQueuedTurn(readTurns(sessionKey))
    if (!head || head.turnId !== current.turnId) return
    void dispatchTurn(current)
  })
}

export function enqueueHomeTurn(input: {
  sessionKey: string
  request: HomeTurnRequest
  turnId?: string
  createdAt?: number
}): string {
  const turnId = input.turnId ?? crypto.randomUUID()
  const existing = getTrackedTurn(input.sessionKey, turnId)
  if (existing) {
    patchTurn(input.sessionKey, turnId, {
      status: 'queued',
      request: input.request,
      createdAt: input.createdAt ?? Date.now(),
      content: '',
      statusMessage: '',
      progress: undefined,
      assets: undefined,
      detail: undefined,
      errorMessage: undefined,
      taskId: undefined,
      version: existing.version + 1,
    })
  } else {
    const turn: TrackedTurn = {
      turnId,
      sessionKey: input.sessionKey,
      kind: input.request.mode,
      request: input.request,
      status: 'queued',
      createdAt: input.createdAt ?? Date.now(),
      content: '',
      statusMessage: '',
      version: 1,
    }
    writeTurns(input.sessionKey, enqueueQueueTurn(readTurns(input.sessionKey), turn))
  }
  scheduleSession(input.sessionKey)
  return turnId
}

export function retryHomeTurn(sessionKey: string, turnId: string, request: HomeTurnRequest): void {
  const existing = getTrackedTurn(sessionKey, turnId)
  if (existing) {
    enqueueHomeTurn({ sessionKey, turnId, request })
    return
  }
  // 历史回合不在内存里：按原 clientTurnId 重新入队，落库时替换同一条记录。
  const turn: TrackedTurn = {
    turnId,
    sessionKey,
    kind: request.mode,
    request,
    status: 'queued',
    createdAt: Date.now(),
    content: '',
    statusMessage: '',
    version: 1,
  }
  writeTurns(sessionKey, enqueueQueueTurn(readTurns(sessionKey), turn))
  scheduleSession(sessionKey)
}

export function removeQueuedHomeTurn(sessionKey: string, turnId: string): void {
  writeTurns(sessionKey, removeQueueTurn(readTurns(sessionKey), turnId))
  scheduleSession(sessionKey)
}

export function cancelHomeTurn(sessionKey: string, turnId: string): void {
  const turn = getTrackedTurn(sessionKey, turnId)
  if (!turn) return
  if (turn.status === 'queued') {
    writeTurns(sessionKey, cancelQueuedTurn(readTurns(sessionKey), turnId))
    scheduleSession(sessionKey)
    return
  }
  if (turn.status !== 'dispatching' && turn.status !== 'running') return
  clearTurnTimer(turnId)
  releaseStream(turnId)
  const version = turn.version + 1
  if (turn.kind === 'chat') {
    void interruptAgentsChatTurn({
      sessionKey,
      turnId: turn.publicTurnId ?? turn.turnId,
      // 用户主动点击「停止」：标记为逻辑任务中断，服务端据此按「已出首 token 正常结算 / 未出首 token 全额退」结算。
      cancellationScope: 'logical_task',
    }).catch(() => undefined)
    patchTurn(sessionKey, turnId, {
      version,
      status: 'cancelled',
      statusMessage: '',
      errorMessage: '已停止本轮回复',
    })
    touchHomeSessions()
  } else {
    patchTurn(sessionKey, turnId, {
      version,
      status: 'detached',
      statusMessage: HOME_GENERATION_DETACHED_MESSAGE,
    })
  }
  finishTurn(sessionKey)
}

export function deleteHomeSessionTurns(sessionKey: string): void {
  const turns = readTurns(sessionKey)
  for (const turn of turns) {
    clearTurnTimer(turn.turnId)
    releaseStream(turn.turnId)
    if (turn.kind === 'chat' && (turn.status === 'running' || turn.status === 'dispatching')) {
      void interruptAgentsChatTurn({
        sessionKey,
        turnId: turn.publicTurnId ?? turn.turnId,
        cancellationScope: 'logical_task',
      }).catch(() => undefined)
    }
  }
  const nextState = { ...useHomeGenerationStore.getState().turnsBySession }
  delete nextState[sessionKey]
  useHomeGenerationStore.setState({ turnsBySession: nextState })
  persistInflightTurns()
}

export function resetHomeGeneration(): void {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  for (const release of streamReleases.values()) {
    try {
      release()
    } catch {
      // ignore
    }
  }
  streamReleases.clear()
  lastToastAt.clear()
  useHomeGenerationStore.setState({ turnsBySession: {} })
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(INFLIGHT_STORAGE_KEY)
    } catch {
      // ignore
    }
  }
}

export function adoptPendingHomeTurns(sessionKey: string, historyTurns: readonly HomeTurn[]): void {
  const pending = historyTurns.filter((turn) => (
    turn.assistant.status === 'pending'
    && (turn.request.mode === 'image' || turn.request.mode === 'video')
    && Boolean(turn.assistant.taskId)
  ))
  if (!pending.length) return
  let changed = false
  for (const historyTurn of pending) {
    if (getTrackedTurn(sessionKey, historyTurn.id)) continue
    const request: HomeTurnRequest = {
      ...historyTurn.request,
      prompt: historyTurn.request.prompt || historyTurn.user.content,
      referenceUrls: historyTurn.user.referenceUrls,
    }
    const turn: TrackedTurn = {
      turnId: historyTurn.id,
      sessionKey,
      kind: request.mode as 'image' | 'video',
      request,
      status: 'running',
      taskId: historyTurn.assistant.taskId,
      createdAt: historyTurn.assistant.startedAt ?? Date.now(),
      content: '',
      statusMessage: historyTurn.assistant.statusMessage || initialGenerationStatusMessage(request.mode as 'image' | 'video', request.durationSeconds),
      version: 1,
    }
    writeTurns(sessionKey, enqueueQueueTurn(readTurns(sessionKey), turn))
    changed = true
    resumeGenerationPolling(turn)
  }
  if (changed) persistInflightTurns()
}

// 历史加载后移除已在服务端落定的内存回合，避免与历史重复显示。
export function pruneSettledHomeTurns(sessionKey: string, historyTurns: readonly HomeTurn[]): void {
  const turns = readTurns(sessionKey)
  if (!turns.length) return
  const historyIds = new Set(historyTurns.map((turn) => turn.id))
  const kept = turns.filter((turn) => {
    const terminal = turn.status === 'succeeded' || turn.status === 'failed' || turn.status === 'cancelled'
    if (!terminal) return true
    if (historyIds.has(turn.turnId)) return false
    if (turn.kind === 'chat') {
      return !historyTurns.some((item) => (
        item.user.content === turn.request.prompt
        && item.assistant.status !== 'pending'
        && item.assistant.status !== 'queued'
      ))
    }
    return true
  })
  if (kept.length !== turns.length) writeTurns(sessionKey, kept)
}

export function trackedTurnToHomeTurn(turn: TrackedTurn, queuePosition = 0): HomeTurn {
  const status = (() => {
    if (turn.status === 'queued') return 'queued' as const
    if (turn.status === 'succeeded') return 'ready' as const
    if (turn.status === 'failed' || turn.status === 'cancelled') return 'failed' as const
    return 'pending' as const
  })()
  const content = turn.status === 'failed' || turn.status === 'cancelled'
    ? (turn.errorMessage ?? turn.content)
    : turn.content
  return {
    id: turn.turnId,
    user: { id: `${turn.turnId}-user`, content: turn.request.prompt, referenceUrls: turn.request.referenceUrls },
    assistant: {
      id: `${turn.turnId}-assistant`,
      status,
      content,
      statusMessage: turn.status === 'detached' ? HOME_GENERATION_DETACHED_MESSAGE : turn.statusMessage,
      assets: turn.assets ?? [],
      detail: turn.detail ?? [],
      retryable: turn.retryable ?? true,
      startedAt: turn.createdAt,
      ...(turn.progress ? { progress: turn.progress } : {}),
      ...(turn.taskId ? { taskId: turn.taskId } : {}),
      ...(turn.traceRequestId ? { traceCode: turn.traceRequestId } : {}),
      ...(turn.publicTurnId ? { turnId: turn.publicTurnId } : {}),
      ...(status === 'queued' && queuePosition > 0 ? { queuePosition } : {}),
      ...(turn.status === 'detached' ? { detached: true } : {}),
    },
    request: turn.request,
  }
}

export function trackedTurnsForSession(sessionKey: string | null): TrackedTurn[] {
  return sessionKey ? readTurns(sessionKey) : []
}

// ---- 执行 ----

async function dispatchTurn(turn: TrackedTurn): Promise<void> {
  const version = turn.version
  patchTurn(turn.sessionKey, turn.turnId, { status: 'dispatching' }, version)
  if (turn.kind === 'chat') {
    await runChatTurn(turn, version)
  } else {
    await runGenerationTurn(turn, version)
  }
}

function settleChatFailure(
  turn: TrackedTurn,
  version: number,
  reason: unknown,
  fallback: string,
  detail: HomeMessageDetail[],
  trace?: { requestId?: string; turnId?: string },
): void {
  const message = resolveErrorMessage(reason, fallback)
  const traceRequestId = trace?.requestId || traceIdFromError(reason)
  const publicTurnId = trace?.turnId || turn.publicTurnId
  patchTurn(turn.sessionKey, turn.turnId, {
    status: 'failed',
    statusMessage: '',
    content: message,
    errorMessage: message,
    detail: [...detail, ...failureDetail(reason)],
    retryable: true,
    ...(traceRequestId ? { traceRequestId } : null),
    ...(publicTurnId ? { publicTurnId } : null),
  }, version)
  releaseStream(turn.turnId)
  touchHomeSessions()
  notifyCompletion(turn.sessionKey, turn)
  finishTurn(turn.sessionKey)
}

function settleChatResponse(turn: TrackedTurn, version: number, response: AgentsChatResponseDto, startedAt: number): void {
  const detail: HomeMessageDetail[] = [{ label: '模型', value: turn.request.modelKey || '—' }]
  const logicalTask = response.trace?.logicalTaskState
  const verdict = response.trace?.turnVerdict
  const replyText = response.text?.trim() || ''
  const deliveryVerificationOnly =
    Boolean(replyText)
    && logicalTask?.physicalRunStatus === 'completed'
    && logicalTask?.reasonCode === 'delivery_verification_missing'
    && (!verdict?.reasons?.length || verdict.reasons.every((reason) => reason === 'delivery_verification_missing'))
  if (
    !deliveryVerificationOnly
    && (logicalTask?.status === 'failed' || logicalTask?.status === 'cancelled' || verdict?.status === 'failed')
  ) {
    settleChatFailure(turn, version, new Error(replyText || '对话未完成，请重试'), '对话未完成，请重试', detail, {
      requestId: response.trace?.requestId,
      turnId: turn.publicTurnId || response.trace?.requestId,
    })
    return
  }
  patchTurn(turn.sessionKey, turn.turnId, {
    status: 'succeeded',
    statusMessage: '',
    content: replyText,
    assets: (response.assets ?? []).map((item) => ({
      type: item.type,
      url: item.url,
      title: item.title ?? null,
      thumbnailUrl: item.thumbnailUrl ?? null,
      vendor: null,
      modelKey: null,
      taskId: null,
    })),
    detail: chatTurnDetail({ response, elapsedMs: Date.now() - startedAt }),
    ...(response.trace?.requestId ? { traceRequestId: response.trace.requestId } : null),
    retryable: true,
  }, version)
  releaseStream(turn.turnId)
  touchHomeSessions()
  notifyCompletion(turn.sessionKey, turn)
  finishTurn(turn.sessionKey)
}

// 断线或刷新后的对话对齐：按 3.5s 拉一次会话，直到出现回复或满 5 分钟；不自动重发。
function startChatSessionAlignment(turn: TrackedTurn, version: number, startedAt: number): void {
  clearTurnTimer(turn.turnId)
  const deadline = Date.now() + CHAT_ALIGNMENT_TIMEOUT_MS
  const tick = (): void => {
    const current = getTrackedTurn(turn.sessionKey, turn.turnId)
    if (!current || current.version !== version) return
    if (current.status !== 'running' && current.status !== 'dispatching' && current.status !== 'detached') return
    if (Date.now() >= deadline) {
      settleChatFailure(current, version, new Error('回复超时，请稍后重试'), '回复超时，请稍后重试', [
        { label: '模型', value: current.request.modelKey || '—' },
      ])
      return
    }
    getHomeChatSession(current.sessionKey)
      .then((session) => {
        const latest = getTrackedTurn(current.sessionKey, current.turnId)
        if (!latest || latest.version !== version) return
        const reply = findAlignedChatReply(session.messages, latest.createdAt)
        if (reply) {
          patchTurn(current.sessionKey, current.turnId, {
            status: 'succeeded',
            statusMessage: '',
            content: reply.content,
            assets: reply.assets,
            detail: [{ label: '模型', value: latest.request.modelKey || '—' }, { label: '耗时', value: formatElapsed(Date.now() - startedAt) }],
            retryable: true,
          }, version)
          touchHomeSessions()
          notifyCompletion(current.sessionKey, latest)
          finishTurn(current.sessionKey)
          return
        }
        timers.set(current.turnId, setTimeout(tick, CHAT_ALIGNMENT_INTERVAL_MS))
      })
      .catch(() => {
        const latest = getTrackedTurn(current.sessionKey, current.turnId)
        if (!latest || latest.version !== version) return
        timers.set(current.turnId, setTimeout(tick, CHAT_ALIGNMENT_INTERVAL_MS))
      })
  }
  timers.set(turn.turnId, setTimeout(tick, CHAT_ALIGNMENT_INTERVAL_MS))
}

function findAlignedChatReply(
  messages: readonly PublicConversationMessageDto[],
  createdAt: number,
): { content: string; assets: ProjectChatArtifactAssetDto[] } | null {
  const threshold = createdAt - 5_000
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role !== 'assistant' || message.generationKind) continue
    const created = Date.parse(message.createdAt)
    if (!Number.isFinite(created) || created < threshold) continue
    if (!message.content.trim() && !message.assets.length) continue
    return { content: message.content, assets: message.assets }
  }
  return null
}

async function runChatTurn(turn: TrackedTurn, version: number): Promise<void> {
  const startedAt = Date.now()
  patchTurn(turn.sessionKey, turn.turnId, {
    status: 'running',
    statusMessage: HOME_CHAT_ACCEPTED_MESSAGE,
    content: '',
    detail: [],
    retryable: true,
  }, version)

  if (!isHomeChatStreamEnabled()) {
    try {
      const response = await agentsChat(chatPayload(turn))
      const current = getTrackedTurn(turn.sessionKey, turn.turnId)
      if (!current || current.version !== version) return
      settleChatResponse(current, version, response, startedAt)
    } catch (reason: unknown) {
      const current = getTrackedTurn(turn.sessionKey, turn.turnId)
      if (!current || current.version !== version) return
      settleChatFailure(current, version, reason, '对话未完成，请重试', [{ label: '模型', value: current.request.modelKey || '—' }])
    }
    return
  }

  try {
    let settled = false
    const release = await agentsChatStream(chatPayload(turn), {
      onOpen: (context) => {
        patchTurn(turn.sessionKey, turn.turnId, { publicTurnId: context.turnId }, version)
      },
      onEvent: (event) => {
        const current = getTrackedTurn(turn.sessionKey, turn.turnId)
        if (!current || current.version !== version || settled) return
        if (event.event === 'initial') {
          patchTurn(turn.sessionKey, turn.turnId, { publicTurnId: event.data.requestId }, version)
          return
        }
        if (event.event === 'content') {
          const nextContent = current.content + event.data.delta
          patchTurn(turn.sessionKey, turn.turnId, {
            status: 'running',
            content: nextContent,
            ...(nextContent ? { statusMessage: '' } : {}),
          }, version)
          return
        }
        if (event.event === 'result') {
          // 物理窗口挂起等非终态 result 不结算本轮，继续等同一事件流的终态帧。
          if (!isTerminalChatStreamResult(event.data.response)) return
          settled = true
          settleChatResponse(current, version, event.data.response, startedAt)
          return
        }
        if (event.event === 'error') {
          if (event.data.terminal) {
            settled = true
            const terminalError = Object.assign(new Error(event.data.message), {
              details: event.data.details,
            }) as Error & { details?: unknown }
            settleChatFailure(current, version, terminalError, '对话未完成，请重试', [
              { label: '模型', value: current.request.modelKey || '—' },
            ], {
              requestId: traceIdFromError(terminalError),
              turnId: current.publicTurnId,
            })
          } else {
            patchTurn(turn.sessionKey, turn.turnId, { statusMessage: HOME_CHAT_DISCONNECTED_MESSAGE }, version)
            startChatSessionAlignment(current, version, startedAt)
          }
          return
        }
        if (event.event === 'done') {
          if (String(event.data.reason || '').trim() === 'physical_suspended') return
          const latest = getTrackedTurn(turn.sessionKey, turn.turnId)
          if (latest && latest.version === version && !settled && latest.status === 'running') {
            patchTurn(turn.sessionKey, turn.turnId, { statusMessage: HOME_CHAT_DISCONNECTED_MESSAGE }, version)
            startChatSessionAlignment(latest, version, startedAt)
          }
        }
      },
      onError: () => {
        const current = getTrackedTurn(turn.sessionKey, turn.turnId)
        if (!current || current.version !== version || settled) return
        patchTurn(turn.sessionKey, turn.turnId, { statusMessage: HOME_CHAT_DISCONNECTED_MESSAGE }, version)
        startChatSessionAlignment(current, version, startedAt)
      },
    })
    const current = getTrackedTurn(turn.sessionKey, turn.turnId)
    if (!current || current.version !== version || current.status === 'succeeded' || current.status === 'failed' || current.status === 'cancelled') {
      release()
      return
    }
    streamReleases.set(turn.turnId, release)
  } catch (reason: unknown) {
    const current = getTrackedTurn(turn.sessionKey, turn.turnId)
    if (!current || current.version !== version) return
    const status = (reason as { status?: number } | null)?.status
    const code = (reason as { code?: string } | null)?.code
    if (status === 409 && code === 'chat_turn_inflight') {
      // 同会话已有回合在飞：放回队首，1s 后重试。
      patchTurn(turn.sessionKey, turn.turnId, { status: 'queued', statusMessage: '' }, version)
      timers.set(turn.turnId, setTimeout(() => {
        timers.delete(turn.turnId)
        scheduleSession(turn.sessionKey)
      }, 1_000))
      return
    }
    settleChatFailure(current, version, reason, '对话未完成，请重试', [{ label: '模型', value: current.request.modelKey || '—' }])
  }
}

function generationPayload(turn: TrackedTurn) {
  return buildHomeGenerationTaskPayload({
    mode: turn.kind as 'image' | 'video',
    prompt: turn.request.prompt,
    modelKey: turn.request.modelKey,
    aspectRatio: turn.request.aspectRatio ?? '16:9',
    durationSeconds: turn.request.durationSeconds,
    referenceImageUrls: turn.request.referenceUrls,
  })
}

function persistGenerationTurn(
  turn: TrackedTurn,
  outcome: { taskId: string } & (
    | { status: 'pending' }
    | { status: 'succeeded'; assets: ProjectChatArtifactAssetDto[] }
    | { status: 'failed'; message: string }
  ),
): void {
  if (!getTrackedTurn(turn.sessionKey, turn.turnId)) return
  void appendHomeChatSessionTurn(turn.sessionKey, {
    clientTurnId: turn.turnId,
    kind: turn.kind as 'image' | 'video',
    prompt: turn.request.prompt,
    referenceImages: [...turn.request.referenceUrls],
    modelKey: turn.request.modelKey,
    taskId: outcome.taskId,
    ...(outcome.status === 'pending'
      ? { status: 'pending' as const }
      : outcome.status === 'succeeded'
        ? { status: 'succeeded' as const, assets: outcome.assets.map(toTurnAsset) }
        : { status: 'failed' as const, message: outcome.message }),
  })
    .then(() => { if (getTrackedTurn(turn.sessionKey, turn.turnId)) touchHomeSessions() })
    .catch(() => {
      if (getTrackedTurn(turn.sessionKey, turn.turnId)) toast('这次生成结果没能写进对话记录', 'error')
    })
}

function settleGenerationResult(turn: TrackedTurn, version: number, result: TaskResultDto): boolean {
  const mediaLabel = turn.kind === 'image' ? '图片' : '视频'
  const taskDetail: HomeMessageDetail[] = [
    ...(turn.detail ?? []),
    { label: '模型', value: turn.request.modelKey || '—' },
    { label: '任务 ID', value: result.id },
  ]
  if (result.status === 'failed') {
    const message = readPromptGenerationTaskFailure(result, mediaLabel)
    patchTurn(turn.sessionKey, turn.turnId, {
      status: 'failed',
      statusMessage: '',
      content: message,
      errorMessage: message,
      taskId: result.id,
      progress: undefined,
      detail: [...taskDetail, { label: '状态', value: '失败' }],
      retryable: true,
    }, version)
    persistGenerationTurn(turn, { status: 'failed', message, taskId: result.id })
    notifyCompletion(turn.sessionKey, turn)
    finishTurn(turn.sessionKey)
    return true
  }
  if (result.status === 'succeeded') {
    const found = findPromptGenerationAssets(result.assets, turn.kind === 'image' ? 'image' : 'video')
    const content = found.length ? '' : `任务已完成，但未返回${mediaLabel}地址。`
    const assets = found.map((item) => toArtifactAsset(item, result.id))
    patchTurn(turn.sessionKey, turn.turnId, {
      status: found.length ? 'succeeded' : 'failed',
      statusMessage: '',
      content,
      errorMessage: found.length ? undefined : content,
      assets,
      taskId: result.id,
      progress: undefined,
      retryable: false,
      detail: [...taskDetail, { label: '耗时', value: formatElapsed(Date.now() - turn.createdAt) }],
    }, version)
    persistGenerationTurn(turn, found.length
      ? { status: 'succeeded', assets, taskId: result.id }
      : { status: 'failed', message: content, taskId: result.id })
    notifyAssetRefresh()
    notifyCompletion(turn.sessionKey, turn)
    finishTurn(turn.sessionKey)
    return true
  }
  return false
}

function scheduleGenerationPoll(turn: TrackedTurn, version: number, startedAt: number): void {
  clearTurnTimer(turn.turnId)
  const elapsed = Date.now() - turn.createdAt
  if (shouldDetachPolling({ createdAt: turn.createdAt, now: Date.now(), durationSeconds: turn.request.durationSeconds })) {
    patchTurn(turn.sessionKey, turn.turnId, {
      status: 'detached',
      statusMessage: HOME_GENERATION_DETACHED_MESSAGE,
    }, version)
    return
  }
  const delay = pollIntervalMs(elapsed)
  timers.set(turn.turnId, setTimeout(() => {
    timers.delete(turn.turnId)
    void pollGenerationOnce(turn, version, startedAt)
  }, delay))
}

async function pollGenerationOnce(turn: TrackedTurn, version: number, startedAt: number): Promise<void> {
  const current = getTrackedTurn(turn.sessionKey, turn.turnId)
  if (!current || current.version !== version || !current.taskId) return
  if (current.status !== 'running' && current.status !== 'detached') return
  const wasDetached = current.status === 'detached'
  if (current.status === 'running' && shouldDetachPolling({
    createdAt: current.createdAt,
    now: Date.now(),
    durationSeconds: current.request.durationSeconds,
  })) {
    patchTurn(current.sessionKey, current.turnId, {
      status: 'detached',
      statusMessage: HOME_GENERATION_DETACHED_MESSAGE,
    }, version)
    return
  }
  try {
    const payload = generationPayload(current)
    const fetched = await fetchPublicTaskResultWithAuth({
      taskId: current.taskId,
      taskKind: payload.request.kind,
      prompt: current.request.prompt,
    })
    const latest = getTrackedTurn(current.sessionKey, current.turnId)
    if (!latest || latest.version !== version) return
    if (settleGenerationResult(latest, version, fetched.result)) return
    const progress = fetched.result.progress
    patchTurn(current.sessionKey, current.turnId, {
      progress,
      statusMessage: generationStatusMessage(current.kind as 'image' | 'video', fetched.result.status, progress),
    }, version)
    // 失焦后的 detached 回合只补查一次，仍在跑就保持后台状态，等下次聚焦再对齐。
    if (!wasDetached) scheduleGenerationPoll(latest, version, startedAt)
  } catch (reason: unknown) {
    const latest = getTrackedTurn(current.sessionKey, current.turnId)
    if (!latest || latest.version !== version) return
    const status = (reason as { status?: number } | null)?.status
    const code = (reason as { code?: string } | null)?.code
    // finalizer 与前端抢轮询锁是正常现象，下一轮重试即可。
    if (status === 409 && code === 'task_poll_in_progress') {
      scheduleGenerationPoll(latest, version, startedAt)
      return
    }
    const message = resolveErrorMessage(reason, '查询任务状态失败')
    patchTurn(current.sessionKey, current.turnId, {
      status: 'failed',
      statusMessage: '',
      content: message,
      errorMessage: message,
      retryable: true,
    }, version)
    finishTurn(current.sessionKey)
  }
}

function resumeGenerationPolling(turn: TrackedTurn): void {
  if (!turn.taskId) return
  const version = turn.version
  scheduleGenerationPoll(turn, version, Date.now())
}

async function runGenerationTurn(turn: TrackedTurn, version: number): Promise<void> {
  const startedAt = Date.now()
  patchTurn(turn.sessionKey, turn.turnId, {
    status: 'running',
    statusMessage: initialGenerationStatusMessage(turn.kind as 'image' | 'video', turn.request.durationSeconds),
    content: '',
    detail: [],
    assets: undefined,
    progress: undefined,
    retryable: true,
  }, version)

  let response: Awaited<ReturnType<typeof runPublicTaskWithAuth>>
  try {
    const payload = generationPayload(turn)
    response = await runPublicTaskWithAuth(payload)
  } catch (reason: unknown) {
    const current = getTrackedTurn(turn.sessionKey, turn.turnId)
    if (!current || current.version !== version) return
    const message = resolveErrorMessage(reason, '生成任务提交失败')
    patchTurn(current.sessionKey, current.turnId, {
      status: 'failed',
      statusMessage: '',
      content: message,
      errorMessage: message,
      detail: [{ label: '模型', value: current.request.modelKey || '—' }, ...failureDetail(reason)],
      retryable: true,
    }, version)
    finishTurn(current.sessionKey)
    return
  }

  const taskId = response.result.id
  const current = patchTurn(turn.sessionKey, turn.turnId, {
    taskId,
    detail: [{ label: '模型', value: turn.request.modelKey || '—' }, { label: '任务 ID', value: taskId }],
  }, version)
  if (!current) return

  // 拿到任务号先落 pending 占位，再开始轮询与终态判定，避免终态先落、占位后到覆盖结果。
  await appendHomeChatSessionTurn(current.sessionKey, {
    clientTurnId: current.turnId,
    kind: current.kind as 'image' | 'video',
    prompt: current.request.prompt,
    referenceImages: [...current.request.referenceUrls],
    modelKey: current.request.modelKey,
    taskId,
    status: 'pending',
  }).catch(() => undefined)

  const latest = getTrackedTurn(current.sessionKey, current.turnId)
  if (!latest || latest.version !== version) return
  if (settleGenerationResult(latest, version, response.result)) return
  const progress = response.result.progress
  patchTurn(current.sessionKey, current.turnId, {
    progress,
    statusMessage: generationStatusMessage(current.kind as 'image' | 'video', response.result.status, progress),
  }, version)
  scheduleGenerationPoll(latest, version, startedAt)
}

export async function reconcileDetachedHomeTurns(): Promise<void> {
  const all = useHomeGenerationStore.getState().turnsBySession
  for (const [sessionKey, turns] of Object.entries(all)) {
    for (const turn of turns) {
      if (turn.status !== 'detached' || !turn.taskId) continue
      await pollGenerationOnce(turn, turn.version, turn.createdAt)
    }
  }
}

// ---- 刷新恢复与账号切换 ----

let hydrationDone = false
function hydrateInflightTurns(): void {
  if (hydrationDone || typeof window === 'undefined') return
  hydrationDone = true
  let parsed: Record<string, TrackedTurn[]>
  try {
    const raw = window.sessionStorage.getItem(INFLIGHT_STORAGE_KEY)
    if (!raw) return
    parsed = JSON.parse(raw) as Record<string, TrackedTurn[]>
  } catch {
    return
  }
  if (!parsed || typeof parsed !== 'object') return
  for (const [sessionKey, turns] of Object.entries(parsed)) {
    if (!Array.isArray(turns) || !turns.length) continue
    const restored = turns.filter((turn) => turn && typeof turn.turnId === 'string' && turn.sessionKey === sessionKey)
    if (!restored.length) continue
    writeTurns(sessionKey, restored)
    for (const turn of restored) {
      if (turn.status === 'queued') {
        scheduleSession(sessionKey)
        continue
      }
      if (turn.kind === 'chat') {
        if (turn.status === 'running' || turn.status === 'dispatching') {
          patchTurn(sessionKey, turn.turnId, {
            status: 'running',
            statusMessage: HOME_CHAT_DISCONNECTED_MESSAGE,
          }, turn.version)
          startChatSessionAlignment(turn, turn.version, turn.createdAt)
        }
        continue
      }
      if ((turn.status === 'running' || turn.status === 'dispatching') && turn.taskId) {
        patchTurn(sessionKey, turn.turnId, { status: 'running' }, turn.version)
        resumeGenerationPolling(turn)
      }
    }
  }
}

hydrateInflightTurns()

if (typeof window !== 'undefined') {
  window.addEventListener('focus', () => { void reconcileDetachedHomeTurns() })
}

const authStore = useAuth as unknown as {
  subscribe?: (listener: (state: { token?: string | null; user?: { sub?: string | null } | null }, prev: { token?: string | null; user?: { sub?: string | null } | null }) => void) => () => void
}
if (typeof authStore.subscribe === 'function') {
  authStore.subscribe((state, prev) => {
    const nextIdentity = `${state.token ?? ''}:${state.user?.sub ?? ''}`
    const prevIdentity = `${prev.token ?? ''}:${prev.user?.sub ?? ''}`
    if (nextIdentity !== prevIdentity) resetHomeGeneration()
  })
}

export type { PublicConversationMessageDto }
