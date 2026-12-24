import React from 'react'
import {
  agentsChat,
  appendHomeChatSessionTurn,
  fetchPublicTaskResultWithAuth,
  getHomeChatSession,
  runPublicTaskWithAuth,
  type HomeChatTurnAssetDto,
  type ProjectChatArtifactAssetDto,
  type PublicConversationSessionDto,
  type TaskAssetDto,
  type TaskResultDto,
} from '../api/server'
import { useAuth } from '../auth/store'
import type { ModelOption } from '../config/models'
import {
  findModelOptionByIdentifier,
  getModelOptionRequestAlias,
  useModelOptionsState,
} from '../config/useModelOptions'
import { notifyAssetRefresh } from '../ui/assetEvents'
import { toast } from '../ui/toast'
import { spaNavigate } from '../utils/spaNavigate'
import {
  buildHomeGenerationTaskPayload,
  getHomeModeDefinition,
  sanitizeReferenceImageUrls,
  selectPreferredModelOption,
  type HomeCreationMode,
  type HomeQuickChip,
} from './homeComposerModel'
import {
  chatTurnDetail,
  createPendingTurn,
  failureDetail,
  formatElapsed,
  generationStatusMessage,
  readHomeConversationKey,
  resolveErrorMessage,
  turnsFromSessionMessages,
  writeHomeConversationKey,
  type HomeMessageDetail,
  type HomeTurn,
  type HomeTurnRequest,
} from './homeConversation'
import {
  clearHomeComposerSeed,
  peekHomeComposerSeed,
  registerHomeComposer,
  touchHomeSessions,
  useHomeSessionsStore,
  type HomeComposerSeed,
} from './homeSessionsStore'
import { findPromptGenerationAssets, readPromptGenerationTaskFailure } from './promptGenerationTaskResult'
import { useHomeReferences } from './useHomeReferences'
import { useOpenCanvas } from './useOpenCanvas'
const MAX_POLL_ATTEMPTS = 45
const POLL_INTERVAL_MS = 3_500

export type HomeModelChoice = Readonly<{
  value: string
  label: string
  requestModelKey: string
  fromCatalog: boolean
}>

function toHomeModelChoices(options: readonly ModelOption[], mode: HomeCreationMode): HomeModelChoice[] {
  if (options.length > 0) {
    return options.map((option) => ({
      value: option.value,
      label: option.label || option.value,
      requestModelKey: getModelOptionRequestAlias(options, option.value),
      fromCatalog: true,
    }))
  }
  const fallback = getHomeModeDefinition(mode).fallbackModel
  return [{
    value: fallback.value,
    label: fallback.label,
    requestModelKey: fallback.value,
    fromCatalog: false,
  }]
}

function resolveRequestModelKey(
  options: readonly ModelOption[],
  mode: HomeCreationMode,
  selected: string | undefined,
): string {
  const matched = findModelOptionByIdentifier(options, selected)
  const preferred = matched ?? selectPreferredModelOption(options, mode)
  return preferred ? getModelOptionRequestAlias(options, preferred.value) : getHomeModeDefinition(mode).fallbackModel.value
}

function toArtifactAsset(item: TaskAssetDto, taskId: string): ProjectChatArtifactAssetDto {
  return {
    type: item.type,
    url: item.url,
    title: item.assetName ?? null,
    thumbnailUrl: item.thumbnailUrl ?? null,
    vendor: null,
    modelKey: null,
    taskId,
  }
}

function toTurnAsset(item: TaskAssetDto): HomeChatTurnAssetDto {
  return {
    type: item.type as 'image' | 'video',
    url: item.url,
    ...(item.thumbnailUrl ? { thumbnailUrl: item.thumbnailUrl } : {}),
    ...(item.assetName ? { title: item.assetName } : {}),
  }
}

export function useHomeComposer(input: Readonly<{
  onNavigate?: (href: string) => void
  onRequestLogin: () => void
  initialPrompt?: string
  onGuestDraftChange?: (prompt: string) => void
}>) {
  const auth = useAuth()
  const authenticated = Boolean(auth.token)

  const textCatalog = useModelOptionsState('text', { enabled: authenticated })
  const imageCatalog = useModelOptionsState('image', { enabled: authenticated })
  const videoCatalog = useModelOptionsState('video', { enabled: authenticated })
  const { creating: creatingCanvas, openCanvas } = useOpenCanvas({ onNavigate: input.onNavigate, onRequestLogin: input.onRequestLogin })

  const [mode, setMode] = React.useState<HomeCreationMode>('chat')
  // 从资产库「带进新对话」跳转过来时带上的参考图与提示词。
  const [composerSeed] = React.useState(() => (typeof window === 'undefined' ? null : peekHomeComposerSeed()))
  // 带进来的素材属于一段新对话，优先于游客草稿（登录后 initialPrompt 是空串而不是 undefined）。
  const [prompt, writePrompt] = React.useState(composerSeed?.prompt ?? input.initialPrompt ?? '')
  const draftVersion = React.useRef(0)
  const setPrompt = (value: string) => {
    draftVersion.current += 1
    writePrompt(value)
    if (!authenticated) input.onGuestDraftChange?.(value)
  }
  const [selectedModelByMode, setSelectedModelByMode] = React.useState<Partial<Record<HomeCreationMode, string>>>({})
  const [aspectRatio, setAspectRatio] = React.useState('16:9')
  const [durationSeconds, setDurationSeconds] = React.useState<number>(6)
  const attachments = useHomeReferences(authenticated, input.onRequestLogin)
  const [uploadHighlight, setUploadHighlight] = React.useState(false)

  const runVersionRef = React.useRef(0)
  const pollTimerRef = React.useRef<number | null>(null)
  const submittingRef = React.useRef(false)
  const sessionKeyRef = React.useRef<string | null>(null)
  const [sessionKey, setSessionKey] = React.useState<string | null>(null)
  const [turns, setTurns] = React.useState<HomeTurn[]>([])
  const [initialSessionKey] = React.useState(() => (typeof window === 'undefined' ? null : readHomeConversationKey(window.location.search)))
  // 带 ?conversation= 进入时直接按对话态布局，避免先闪一下空态。
  const [restoring, setRestoring] = React.useState(() => Boolean(initialSessionKey) && authenticated)

  const pending = turns.some((turn) => turn.assistant.status === 'pending')
  const busy = pending || creatingCanvas
  // 回合进行中或正在打开会话时，左侧栏不允许切换或新建对话，避免轮询中的结果丢失。
  const locked = pending || restoring

  const clearPollTimer = React.useCallback((): void => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current)
      pollTimerRef.current = null
    }
  }, [])

  React.useEffect(() => () => {
    runVersionRef.current += 1
    clearPollTimer()
  }, [clearPollTimer])

  React.useEffect(() => {
    if (!composerSeed) return
    attachments.restoreReferences(composerSeed.referenceUrls)
    clearHomeComposerSeed()
  }, [composerSeed])

  React.useEffect(() => {
    useHomeSessionsStore.setState({ activeKey: sessionKey, busy: locked })
    return () => useHomeSessionsStore.setState({ activeKey: null, busy: false })
  }, [sessionKey, locked])

  // 切换会话；传 null 回到空态。version 用来丢弃切换后才返回的回合结果。
  const selectSession = React.useCallback((session: PublicConversationSessionDto | null): void => {
    runVersionRef.current += 1
    clearPollTimer()
    sessionKeyRef.current = session?.sessionKey ?? null
    setSessionKey(session?.sessionKey ?? null)
    setTurns(session ? turnsFromSessionMessages(session.messages) : [])
    writeHomeConversationKey(session?.sessionKey ?? null)
    setMode('chat')
  }, [clearPollTimer])

  // 带 ?conversation=<sessionKey> 进入时恢复该会话；会话不存在则回到空态。
  React.useEffect(() => {
    if (!initialSessionKey || !authenticated) return
    let active = true
    setRestoring(true)
    getHomeChatSession(initialSessionKey)
      .then((session) => {
        if (!active) return
        if (session.messages.length) selectSession(session)
        else writeHomeConversationKey(null)
      })
      .catch((reason: unknown) => {
        if (active && (reason as { status?: number } | null)?.status === 404) writeHomeConversationKey(null)
      })
      .finally(() => {
        if (active) setRestoring(false)
      })
    return () => { active = false }
  }, [authenticated, initialSessionKey, selectSession])

  // 从左侧栏打开会话：失败时留在当前会话。
  const openSession = React.useCallback(async (key: string): Promise<void> => {
    setRestoring(true)
    try {
      const session = await getHomeChatSession(key)
      if (!session.messages.length) throw Object.assign(new Error('找不到该会话'), { status: 404 })
      selectSession(session)
    } catch (reason: unknown) {
      const missing = (reason as { status?: number } | null)?.status === 404
      toast(missing ? '这段对话已不存在' : resolveErrorMessage(reason, '打开对话失败'), 'error')
      if (missing) touchHomeSessions()
    } finally {
      setRestoring(false)
    }
  }, [selectSession])

  const resetConversation = React.useCallback((seed?: HomeComposerSeed): void => {
    selectSession(null)
    if (!seed) return
    writePrompt(seed.prompt)
    attachments.restoreReferences(seed.referenceUrls)
  }, [selectSession])

  const handleSessionDeleted = React.useCallback((key: string): void => {
    if (sessionKeyRef.current === key) selectSession(null)
  }, [selectSession])

  React.useEffect(() => {
    registerHomeComposer({ open: (key) => void openSession(key), reset: resetConversation, onDeleted: handleSessionDeleted })
    return () => registerHomeComposer(null)
  }, [openSession, resetConversation, handleSessionDeleted])

  const activeCatalog = mode === 'image'
    ? imageCatalog
    : mode === 'video'
      ? videoCatalog
      : textCatalog

  const modelChoices = React.useMemo(
    () => toHomeModelChoices(activeCatalog.options, mode),
    [activeCatalog.options, mode],
  )

  const preferredOption = React.useMemo(
    () => selectPreferredModelOption(activeCatalog.options, mode),
    [activeCatalog.options, mode],
  )

  const activeModelValue = React.useMemo(() => {
    const manual = selectedModelByMode[mode]
    if (manual && modelChoices.some((choice) => choice.value === manual)) {
      return manual
    }
    if (preferredOption) return preferredOption.value
    return modelChoices[0]?.value ?? getHomeModeDefinition(mode).fallbackModel.value
  }, [mode, modelChoices, preferredOption, selectedModelByMode])

  const activeModelChoice = React.useMemo(
    () => modelChoices.find((choice) => choice.value === activeModelValue) ?? modelChoices[0],
    [activeModelValue, modelChoices],
  )

  const selectModel = React.useCallback((value: string): void => {
    setSelectedModelByMode((current) => ({ ...current, [mode]: value }))
  }, [mode])

  function applyQuickChip(chip: HomeQuickChip): void {
    setMode(chip.mode)
    setPrompt(chip.prompt)
    if (chip.aspectRatio) setAspectRatio(chip.aspectRatio)
    if (typeof chip.durationSeconds === 'number') setDurationSeconds(chip.durationSeconds)
    setUploadHighlight(Boolean(chip.highlightUpload && attachments.references.length === 0))
  }

  const patchTurn = React.useCallback((turnId: string, changes: Partial<HomeTurn['assistant']>): void => {
    setTurns((current) => current.map((turn) => (
      turn.id === turnId ? { ...turn, assistant: { ...turn.assistant, ...changes } } : turn
    )))
  }, [])

  const failTurn = React.useCallback(((
    turnId: string,
    reason: unknown,
    fallback: string,
    detail: readonly HomeMessageDetail[],
  ): void => {
    patchTurn(turnId, {
      status: 'failed',
      statusMessage: '',
      content: resolveErrorMessage(reason, fallback),
      detail: [...detail, ...failureDetail(reason)],
    })
  }), [patchTurn])

  // 第一条消息（对话或生成）发出时就绑定会话键，并同步到地址栏。
  function ensureSessionKey(): string {
    const key = sessionKeyRef.current ??= `home:${crypto.randomUUID()}`
    setSessionKey(key)
    writeHomeConversationKey(key)
    return key
  }

  // 执行一轮请求并就地更新对应的消息；version 用来丢弃会话切换或新建对话后才返回的结果。
  async function runTurn(request: HomeTurnRequest, turnId: string): Promise<void> {
    const version = ++runVersionRef.current
    const startedAt = Date.now()
    const { mode: turnMode } = request
    const detail: HomeMessageDetail[] = [{ label: '模型', value: request.modelKey || '—' }]
    patchTurn(turnId, {
      status: 'pending',
      content: '',
      statusMessage: turnMode === 'chat' ? '小 T 正在回复…' : '正在提交生成任务…',
      assets: [],
      detail: [],
      retryable: true,
    })

    if (turnMode === 'chat') {
      const key = ensureSessionKey()
      try {
        const urls = sanitizeReferenceImageUrls(request.referenceUrls)
        const response = await agentsChat({
          vendor: 'auto',
          prompt: request.prompt,
          displayPrompt: request.prompt,
          clientPendingId: turnId,
          sessionKey: key,
          modelKey: request.modelKey,
          ...(urls.length > 0 ? { referenceImages: urls } : {}),
          mode: 'auto',
          planOnly: false,
          forceAssetGeneration: false,
        })
        if (runVersionRef.current !== version) return
        touchHomeSessions()
        const logicalTask = response.trace?.logicalTaskState
        const verdict = response.trace?.turnVerdict
        const replyText = response.text?.trim() || ''
        // Muse 号池纯文本模型不输出 harness deliveryReport，physicalRunStatus 已完成且有正文时按正常回复渲染
        const deliveryVerificationOnly =
          Boolean(replyText)
          && logicalTask?.physicalRunStatus === 'completed'
          && logicalTask?.reasonCode === 'delivery_verification_missing'
          && (!verdict?.reasons?.length || verdict.reasons.every((reason) => reason === 'delivery_verification_missing'))
        if (
          !deliveryVerificationOnly
          && (logicalTask?.status === 'failed' || logicalTask?.status === 'cancelled' || verdict?.status === 'failed')
        ) {
          throw new Error(replyText || '对话未完成，请重试')
        }
        patchTurn(turnId, {
          status: 'ready',
          statusMessage: '',
          content: replyText,
          assets: (response.assets ?? []).map((item) => ({
            type: item.type, url: item.url, title: item.title ?? null,
            thumbnailUrl: item.thumbnailUrl ?? null, vendor: null, modelKey: null, taskId: null,
          })),
          detail: chatTurnDetail({ response, elapsedMs: Date.now() - startedAt }),
        })
      } catch (reason: unknown) {
        if (runVersionRef.current !== version) return
        failTurn(turnId, reason, '对话未完成，请重试', detail)
      }
      return
    }

    // 生成任务到达终态后写进当前会话；同一回合重试时沿用同一个 clientTurnId，替换上一次的结果。
    const key = ensureSessionKey()
    const persistTurn = (outcome: { taskId: string } & (
      { status: 'succeeded'; assets: HomeChatTurnAssetDto[] }
      | { status: 'failed'; message: string }
    )): void => {
      void appendHomeChatSessionTurn(key, {
        clientTurnId: turnId,
        kind: turnMode,
        prompt: request.prompt,
        referenceImages: [...request.referenceUrls],
        modelKey: request.modelKey,
        ...outcome,
      })
        .then(touchHomeSessions)
        .catch(() => toast('这次生成结果没能写进对话记录', 'error'))
    }
    const settle = (result: TaskResultDto): boolean => {
      const taskDetail = [...detail, { label: '任务 ID', value: result.id }]
      if (result.status === 'failed') {
        const message = readPromptGenerationTaskFailure(result, turnMode === 'image' ? '图片' : '视频')
        patchTurn(turnId, {
          status: 'failed',
          statusMessage: '',
          content: message,
          detail: [...taskDetail, { label: '状态', value: '失败' }],
        })
        persistTurn({ status: 'failed', message, taskId: result.id })
        return true
      }
      if (result.status === 'succeeded') {
        const found = findPromptGenerationAssets(result.assets, turnMode)
        const content = found.length ? '' : `任务已完成，但未返回${turnMode === 'image' ? '图片' : '视频'}地址。`
        patchTurn(turnId, {
          status: found.length ? 'ready' : 'failed',
          statusMessage: '',
          content,
          assets: found.map((item) => toArtifactAsset(item, result.id)),
          retryable: false,
          detail: [...taskDetail, { label: '耗时', value: formatElapsed(Date.now() - startedAt) }],
        })
        persistTurn(found.length
          ? { status: 'succeeded', assets: found.map(toTurnAsset), taskId: result.id }
          : { status: 'failed', message: content, taskId: result.id })
        notifyAssetRefresh()
        return true
      }
      return false
    }

    try {
      const payload = buildHomeGenerationTaskPayload({
        mode: turnMode,
        prompt: request.prompt,
        modelKey: request.modelKey,
        aspectRatio: request.aspectRatio ?? aspectRatio,
        durationSeconds: request.durationSeconds,
        referenceImageUrls: request.referenceUrls,
      })
      const response = await runPublicTaskWithAuth(payload)
      if (runVersionRef.current !== version) return
      if (settle(response.result)) return
      patchTurn(turnId, { statusMessage: generationStatusMessage(turnMode, response.result.status) })
      const poll = (attempt: number): void => {
        clearPollTimer()
        pollTimerRef.current = window.setTimeout(async () => {
          if (runVersionRef.current !== version) return
          try {
            const fetched = await fetchPublicTaskResultWithAuth({
              taskId: response.result.id,
              vendor: response.vendor || undefined,
              taskKind: payload.request.kind,
              prompt: request.prompt,
            })
            if (runVersionRef.current !== version) return
            if (settle(fetched.result)) return
            if (attempt + 1 >= MAX_POLL_ATTEMPTS) {
              patchTurn(turnId, {
                status: 'failed',
                retryable: false,
                statusMessage: '',
                content: '生成耗时较长，任务仍在后台执行，可稍后在「我的资产库」查看。',
                detail: [...detail, { label: '任务 ID', value: response.result.id }, { label: '状态', value: '仍在执行' }],
              })
              return
            }
            patchTurn(turnId, { statusMessage: generationStatusMessage(turnMode, fetched.result.status) })
            poll(attempt + 1)
          } catch (reason: unknown) {
            if (runVersionRef.current !== version) return
            failTurn(turnId, reason, '查询任务状态失败', [...detail, { label: '任务 ID', value: response.result.id }])
          }
        }, POLL_INTERVAL_MS)
      }
      poll(0)
    } catch (reason: unknown) {
      if (runVersionRef.current !== version) return
      failTurn(turnId, reason, '生成任务提交失败', detail)
    }
  }

  async function submit(): Promise<void> {
    const promptText = prompt.trim()
    const batch = attachments.getCurrent()
    if (!promptText || submittingRef.current || busy || batch.some((file) => file.status !== 'ready')) return
    if (!authenticated) {
      input.onRequestLogin()
      return
    }

    submittingRef.current = true
    const version = ++runVersionRef.current
    const submittedDraftVersion = draftVersion.current
    const referenceIds = batch.map((item) => item.id)
    const referenceUrls = batch.flatMap((item) => item.url ? [item.url] : [])
    const clearSubmitted = () => {
      if (draftVersion.current !== submittedDraftVersion) return
      writePrompt('')
      attachments.removeReferences(referenceIds)
    }

    try {
      if (mode === 'canvas') {
        if (await openCanvas(promptText, referenceUrls) && runVersionRef.current === version) clearSubmitted()
        return
      }
      clearSubmitted()
      const turn = createPendingTurn({
        mode,
        prompt: promptText,
        referenceUrls,
        modelKey: resolveRequestModelKey(activeCatalog.options, mode, selectedModelByMode[mode]),
        aspectRatio,
        durationSeconds,
      }, mode === 'chat' ? '小 T 正在回复…' : '正在提交生成任务…')
      setTurns((current) => [...current, turn])
      await runTurn(turn.request, turn.id)
    } finally {
      submittingRef.current = false
    }
  }

  async function retryTurn(turnId: string): Promise<void> {
    const turn = turns.find((item) => item.id === turnId)
    if (!turn || submittingRef.current || busy) return
    if (!authenticated) {
      input.onRequestLogin()
      return
    }
    submittingRef.current = true
    try {
      // 历史里的回合没有记录当时的模型，回退到当前偏好的模型。
      const { mode: turnMode } = turn.request
      await runTurn({
        ...turn.request,
        modelKey: turn.request.modelKey || resolveRequestModelKey(
          turnMode === 'image' ? imageCatalog.options : turnMode === 'video' ? videoCatalog.options : textCatalog.options,
          turnMode,
          selectedModelByMode[turnMode],
        ),
      }, turnId)
    } finally {
      submittingRef.current = false
    }
  }

  function editTurn(turnId: string): void {
    const turn = turns.find((item) => item.id === turnId)
    if (!turn?.request.prompt || pending) return
    setPrompt(turn.request.prompt)
    attachments.restoreReferences(turn.request.referenceUrls)
  }

  return {
    authenticated,
    mode,
    setMode,
    prompt,
    setPrompt,
    modelChoices,
    activeModelValue,
    activeModelChoice,
    catalogLoading: activeCatalog.loading,
    selectModel,
    aspectRatio,
    setAspectRatio,
    durationSeconds,
    setDurationSeconds,
    attachments,
    uploadHighlight,
    setUploadHighlight,
    applyQuickChip,
    turns,
    sessionKey,
    restoring,
    busy,
    submit,
    selectSession,
    openSession,
    retryTurn,
    editTurn,
    openCanvas,
  }
}
