import React from 'react'
import {
  getHomeChatSession,
  type PublicConversationSessionDto,
} from '../api/server'
import { useAuth } from '../auth/store'
import type { ModelOption } from '../config/models'
import {
  findModelOptionByIdentifier,
  getModelOptionRequestAlias,
  useModelOptionsState,
} from '../config/useModelOptions'
import { toast } from '../ui/toast'
import {
  getHomeModeDefinition,
  resolveHomeVideoDurations,
  selectPreferredModelOption,
  type HomeCreationMode,
  type HomeQuickChip,
} from './homeComposerModel'
import {
  readHomeConversationKey,
  resolveErrorMessage,
  turnsFromSessionMessages,
  writeHomeConversationKey,
  type HomeTurn,
  type HomeTurnRequest,
} from './homeConversation'
import {
  adoptPendingHomeTurns,
  cancelHomeTurn,
  deleteHomeSessionTurns,
  enqueueHomeTurn,
  getTrackedTurn,
  pruneSettledHomeTurns,
  removeQueuedHomeTurn,
  retryHomeTurn,
  trackedTurnToHomeTurn,
  trackedTurnsForSession,
  useHomeGenerationStore,
} from './homeGenerationStore'
import { queuePositionOf } from './homeGenerationQueue'
import {
  clearHomeComposerSeed,
  peekHomeComposerSeed,
  registerHomeComposer,
  touchHomeSessions,
  useHomeSessionsStore,
  type HomeComposerSeed,
} from './homeSessionsStore'
import { useHomeReferences } from './useHomeReferences'
import { useOpenCanvas } from './useOpenCanvas'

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

// 历史回合 + 当前会话内存回合合并：同 id 以内存回合为准，内存新增回合按提交顺序追加。
function mergeSessionTurns(
  history: readonly HomeTurn[],
  tracked: ReturnType<typeof trackedTurnsForSession>,
): HomeTurn[] {
  if (!tracked.length) return [...history]
  const byId = new Map(tracked.map((turn) => [turn.turnId, turn]))
  const seen = new Set<string>()
  const merged: HomeTurn[] = []
  for (const turn of history) {
    const live = byId.get(turn.id)
    if (live) {
      merged.push(trackedTurnToHomeTurn(live, queuePositionOf(tracked, live.turnId)))
      seen.add(live.turnId)
    } else {
      merged.push(turn)
    }
  }
  for (const turn of tracked) {
    if (seen.has(turn.turnId)) continue
    merged.push(trackedTurnToHomeTurn(turn, queuePositionOf(tracked, turn.turnId)))
  }
  return merged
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

  const submittingRef = React.useRef(false)
  const sessionKeyRef = React.useRef<string | null>(null)
  const [sessionKey, setSessionKey] = React.useState<string | null>(null)
  const [historyTurns, setHistoryTurns] = React.useState<HomeTurn[]>([])
  const [initialSessionKey] = React.useState(() => (typeof window === 'undefined' ? null : readHomeConversationKey(window.location.search)))
  // 带 ?conversation= 进入时直接按对话态布局，避免先闪一下空态。
  const [restoring, setRestoring] = React.useState(() => Boolean(initialSessionKey) && authenticated)

  const trackedTurns = useHomeGenerationStore((state) => (
    sessionKey ? state.turnsBySession[sessionKey] ?? EMPTY_TRACKED : EMPTY_TRACKED
  ))
  const turns = React.useMemo(() => mergeSessionTurns(historyTurns, trackedTurns), [historyTurns, trackedTurns])

  const busy = creatingCanvas

  React.useEffect(() => {
    if (!composerSeed) return
    attachments.restoreReferences(composerSeed.referenceUrls)
    clearHomeComposerSeed()
  }, [composerSeed])

  React.useEffect(() => {
    useHomeSessionsStore.setState({ activeKey: sessionKey })
    return () => useHomeSessionsStore.setState({ activeKey: null })
  }, [sessionKey])

  // 切换会话只切换视图；在途任务由全局 store 持有，不中断。
  const selectSession = React.useCallback((session: PublicConversationSessionDto | null): void => {
    sessionKeyRef.current = session?.sessionKey ?? null
    setSessionKey(session?.sessionKey ?? null)
    const nextHistory = session ? turnsFromSessionMessages(session.messages) : []
    setHistoryTurns(nextHistory)
    if (session) {
      pruneSettledHomeTurns(session.sessionKey, nextHistory)
      adoptPendingHomeTurns(session.sessionKey, nextHistory)
    }
    writeHomeConversationKey(session?.sessionKey ?? null)
    setMode('chat')
  }, [])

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
    deleteHomeSessionTurns(key)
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

  const videoDurationOptions = React.useMemo(
    () => resolveHomeVideoDurations(videoCatalog.options, activeModelValue),
    [videoCatalog.options, activeModelValue],
  )

  // 切换模型或目录刷新后，当前时长不在新列表里时落到第一项。
  React.useEffect(() => {
    if (mode !== 'video') return
    if (!videoDurationOptions.includes(durationSeconds)) {
      setDurationSeconds(videoDurationOptions[0] ?? 6)
    }
  }, [mode, durationSeconds, videoDurationOptions])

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

  // 第一条消息发出时就绑定会话键，并同步到地址栏。
  function ensureSessionKey(): string {
    const key = sessionKeyRef.current ??= `home:${crypto.randomUUID()}`
    setSessionKey(key)
    writeHomeConversationKey(key)
    return key
  }

  async function submit(): Promise<void> {
    const promptText = prompt.trim()
    const batch = attachments.getCurrent()
    if (!promptText || submittingRef.current || batch.some((file) => file.status !== 'ready')) return
    if (!authenticated) {
      input.onRequestLogin()
      return
    }

    submittingRef.current = true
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
        if (await openCanvas(promptText, referenceUrls)) clearSubmitted()
        return
      }
      clearSubmitted()
      const key = ensureSessionKey()
      const request: HomeTurnRequest = {
        mode,
        prompt: promptText,
        referenceUrls,
        modelKey: resolveRequestModelKey(activeCatalog.options, mode, selectedModelByMode[mode]),
        aspectRatio,
        durationSeconds,
      }
      enqueueHomeTurn({ sessionKey: key, request })
      touchHomeSessions()
    } finally {
      submittingRef.current = false
    }
  }

  async function retryTurn(turnId: string): Promise<void> {
    const turn = turns.find((item) => item.id === turnId)
    if (!turn || submittingRef.current) return
    if (!authenticated) {
      input.onRequestLogin()
      return
    }
    const { mode: turnMode } = turn.request
    const request: HomeTurnRequest = {
      ...turn.request,
      prompt: turn.request.prompt || turn.user.content,
      referenceUrls: turn.request.referenceUrls.length ? turn.request.referenceUrls : turn.user.referenceUrls,
      modelKey: turn.request.modelKey || resolveRequestModelKey(
        turnMode === 'image' ? imageCatalog.options : turnMode === 'video' ? videoCatalog.options : textCatalog.options,
        turnMode,
        selectedModelByMode[turnMode],
      ),
    }
    const key = sessionKeyRef.current ?? ensureSessionKey()
    retryHomeTurn(key, turnId, request)
    touchHomeSessions()
  }

  function editTurn(turnId: string): void {
    const turn = turns.find((item) => item.id === turnId)
    if (!turn?.request.prompt) return
    const key = sessionKeyRef.current
    const tracked = key ? getTrackedTurn(key, turnId) : null
    if (tracked && (tracked.status === 'running' || tracked.status === 'dispatching')) return
    if (key && tracked?.status === 'queued') removeQueuedHomeTurn(key, turnId)
    setPrompt(turn.request.prompt || turn.user.content)
    attachments.restoreReferences(turn.request.referenceUrls.length ? turn.request.referenceUrls : turn.user.referenceUrls)
  }

  function cancelTurn(turnId: string): void {
    const key = sessionKeyRef.current
    if (!key) return
    cancelHomeTurn(key, turnId)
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
    videoDurationOptions,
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
    cancelTurn,
    openCanvas,
  }
}

const EMPTY_TRACKED: ReturnType<typeof trackedTurnsForSession> = []
