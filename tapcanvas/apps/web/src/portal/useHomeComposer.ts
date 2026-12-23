import React from 'react'
import {
  agentsChat,
  fetchPublicTaskResultWithAuth,
  runPublicTaskWithAuth,
  upsertProject,
  type PublicConversationMessageDto,
  type PublicConversationSessionDto,
  type TaskKind,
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
import { useActiveTeamId } from '../ui/team/activeTeam'
import { toast } from '../ui/toast'
import { buildStudioUrl } from '../utils/appRoutes'
import { writeHomePendingPrompt } from '../utils/homePendingPrompt'
import { spaNavigate } from '../utils/spaNavigate'
import { useRouteNavigationLease } from '../utils/useRouteNavigationLease'
import {
  buildCanvasPromptWithReferences,
  buildHomeGenerationTaskPayload,
  getHomeModeDefinition,
  sanitizeReferenceImageUrls,
  selectPreferredModelOption,
  type HomeCreationMode,
  type HomeQuickChip,
} from './homeComposerModel'
import { findPromptGenerationAssets, readPromptGenerationTaskFailure } from './promptGenerationTaskResult'

import { useHomeReferences } from './useHomeReferences'
const MAX_POLL_ATTEMPTS = 45
const POLL_INTERVAL_MS = 3_500

export type HomeComposerStatus = 'idle' | 'submitting' | 'polling' | 'succeeded' | 'failed'

export type HomeComposerResult =
  | Readonly<{ kind: 'image'; prompt: string; images: readonly string[] }>
  | Readonly<{ kind: 'video'; prompt: string; videoUrl: string; thumbnailUrl: string }>

export type HomeModelChoice = Readonly<{
  value: string
  label: string
  requestModelKey: string
  fromCatalog: boolean
}>

function resolveErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message.trim() : fallback
}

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

export function useHomeComposer(input: Readonly<{
  onNavigate?: (href: string) => void
  onRequestLogin: () => void
  initialPrompt?: string
  onGuestDraftChange?: (prompt: string) => void
}>) {
  const auth = useAuth()
  const authenticated = Boolean(auth.token)
  const activeTeamId = useActiveTeamId()
  const acquireRouteNavigationLease = useRouteNavigationLease()

  const textCatalog = useModelOptionsState('text', { enabled: authenticated })
  const imageCatalog = useModelOptionsState('image', { enabled: authenticated })
  const videoCatalog = useModelOptionsState('video', { enabled: authenticated })

  const [mode, setMode] = React.useState<HomeCreationMode>('chat')
  const [prompt, writePrompt] = React.useState(input.initialPrompt ?? '')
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
  const [status, setStatus] = React.useState<HomeComposerStatus>('idle')
  const [statusMessage, setStatusMessage] = React.useState('')
  const [error, setError] = React.useState('')
  const [result, setResult] = React.useState<HomeComposerResult | null>(null)
  const [creatingCanvas, setCreatingCanvas] = React.useState(false)

  const runVersionRef = React.useRef(0)
  const pollTimerRef = React.useRef<number | null>(null)
  const submittingRef = React.useRef(false)
  const chatSessionKeyRef = React.useRef<string | null>(null)
  const [sessionKey, setSessionKey] = React.useState<string | null>(null)
  const [messages, setMessages] = React.useState<PublicConversationMessageDto[]>([])
  const [historyRevision, refreshHistory] = React.useReducer((value: number) => value + 1, 0)
  const [recoverablePrompt, setRecoverablePrompt] = React.useState('')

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

  const navigate = React.useCallback((href: string): void => {
    if (input.onNavigate) {
      input.onNavigate(href)
      return
    }
    spaNavigate(href)
  }, [input.onNavigate])

  function applyQuickChip(chip: HomeQuickChip): void {
    setMode(chip.mode)
    setPrompt(chip.prompt)
    if (chip.aspectRatio) setAspectRatio(chip.aspectRatio)
    if (typeof chip.durationSeconds === 'number') setDurationSeconds(chip.durationSeconds)
    setUploadHighlight(Boolean(chip.highlightUpload && attachments.references.length === 0))
    setError('')
  }

  const applyTaskResult = React.useCallback((
    taskMode: 'image' | 'video',
    promptText: string,
    taskResult: TaskResultDto,
  ): boolean => {
    if (taskResult.status === 'failed') {
      const reason = readPromptGenerationTaskFailure(taskResult, taskMode === 'image' ? '图片' : '视频')
      setStatus('failed')
      setStatusMessage('')
      setError(reason)
      return true
    }
    if (taskResult.status === 'succeeded') {
      if (taskMode === 'image') {
        const images = findPromptGenerationAssets(taskResult.assets, 'image').map((item) => item.url)
        if (images.length === 0) {
          setStatus('failed')
          setError('任务已完成，但未返回图片地址')
          return true
        }
        setResult({ kind: 'image', prompt: promptText, images })
      } else {
        const videoAsset = findPromptGenerationAssets(taskResult.assets, 'video')[0]
        if (!videoAsset) {
          setStatus('failed')
          setError('任务已完成，但未返回视频地址')
          return true
        }
        setResult({
          kind: 'video',
          prompt: promptText,
          videoUrl: videoAsset.url,
          thumbnailUrl: videoAsset.thumbnailUrl?.trim() || '',
        })
      }
      setStatus('succeeded')
      setStatusMessage('')
      setError('')
      notifyAssetRefresh()
      return true
    }
    setStatus('polling')
    setStatusMessage(taskResult.status === 'queued' ? '任务排队中…' : taskMode === 'image' ? '正在绘制图像…' : '正在渲染视频…')
    return false
  }, [])

  const schedulePoll = React.useCallback((params: Readonly<{
    taskId: string
    vendor: string
    taskKind: TaskKind
    taskMode: 'image' | 'video'
    promptText: string
    version: number
    attempt: number
    onSettled: (status: TaskResultDto["status"]) => void
  }>): void => {
    clearPollTimer()
    pollTimerRef.current = window.setTimeout(async () => {
      if (runVersionRef.current !== params.version) return
      try {
        const fetched = await fetchPublicTaskResultWithAuth({
          taskId: params.taskId,
          vendor: params.vendor || undefined,
          taskKind: params.taskKind,
          prompt: params.promptText,
        })
        if (runVersionRef.current !== params.version) return
        const done = applyTaskResult(params.taskMode, params.promptText, fetched.result)
        if (done) {
          params.onSettled(fetched.result.status)
          return
        }
        if (params.attempt + 1 >= MAX_POLL_ATTEMPTS) {
          setStatus('failed')
          setStatusMessage('')
          setError('生成耗时较长，任务仍在后台执行，可在生成记录中查看')
          return
        }
        schedulePoll({ ...params, attempt: params.attempt + 1 })
      } catch (reason: unknown) {
        if (runVersionRef.current !== params.version) return
        setStatus('failed')
        setStatusMessage('')
        setError(resolveErrorMessage(reason, '查询任务状态失败'))
      }
    }, POLL_INTERVAL_MS)
  }, [applyTaskResult, clearPollTimer])

  const openCanvasWithPrompt = React.useCallback(async (
    promptText: string,
    referenceUrls: readonly string[] = [],
  ): Promise<boolean> => {
    if (!authenticated) {
      input.onRequestLogin()
      return false
    }
    const navigationLease = acquireRouteNavigationLease()
    setCreatingCanvas(true)
    try {
      const title = promptText.trim().slice(0, 36) || '未命名画布'
      const project = await upsertProject({
        name: title,
        ...(activeTeamId ? { teamId: activeTeamId } : {}),
      })
      if (promptText.trim()) {
        const finalPrompt = buildCanvasPromptWithReferences(promptText, referenceUrls)
        writeHomePendingPrompt(project.id, finalPrompt)
      }
      if (navigationLease.isCurrent()) {
        navigate(buildStudioUrl({ projectId: project.id, ownerType: 'project', ownerId: project.id }))
      }
      return true
    } catch (reason: unknown) {
      const msg = resolveErrorMessage(reason, '创建画布失败')
      setError(msg)
      toast(msg, 'error')
      return false
    } finally {
      setCreatingCanvas(false)
    }
  }, [acquireRouteNavigationLease, activeTeamId, authenticated, input, navigate])

  const createBlankCanvas = React.useCallback(async (): Promise<void> => {
    await openCanvasWithPrompt('', [])
  }, [openCanvasWithPrompt])

  async function submit(): Promise<void> {
    const trimmedPrompt = prompt.trim()
    const batch = attachments.getCurrent()
    if (!trimmedPrompt || submittingRef.current || status === 'polling' || creatingCanvas ||
        batch.some((file) => file.status !== 'ready')) return
    if (!authenticated) {
      input.onRequestLogin()
      return
    }

    submittingRef.current = true
    const version = ++runVersionRef.current
    const submittedDraftVersion = draftVersion.current
    const referenceIds = batch.map((item) => item.id)
    const clearSubmittedPrompt = () => {
      if (draftVersion.current === submittedDraftVersion) writePrompt('')
    }
    const finishTask = (taskStatus: TaskResultDto['status']) => {
      if (taskStatus === 'failed') {
        if (draftVersion.current === submittedDraftVersion) writePrompt(prompt)
        else setRecoverablePrompt(prompt)
      }
      if (taskStatus === 'succeeded') attachments.removeReferences(referenceIds)
      refreshHistory()
    }

    setError('')
    setRecoverablePrompt('')
    try {
      const urls = sanitizeReferenceImageUrls(batch.flatMap((item) => item.url ? [item.url] : []))
      if (mode === 'canvas') {
        if (await openCanvasWithPrompt(trimmedPrompt, urls) && runVersionRef.current === version) {
          clearSubmittedPrompt()
          attachments.removeReferences(referenceIds)
        }
        return
      }
      const matched = findModelOptionByIdentifier(activeCatalog.options, activeModelValue)
      const requestModelKey = matched
        ? getModelOptionRequestAlias(activeCatalog.options, matched.value)
        : activeModelChoice?.requestModelKey || getHomeModeDefinition(mode).fallbackModel.value

      setStatus('submitting')
      setResult(null)
      setStatusMessage(mode === 'chat' ? '等待小 T 回复…' : '正在提交生成任务…')

      if (mode === 'chat') {
        const key = chatSessionKeyRef.current ??= `home:${crypto.randomUUID()}`
        const pendingId = crypto.randomUUID()
        clearSubmittedPrompt()
        const response = await agentsChat({
          vendor: 'auto',
          prompt: trimmedPrompt,
          displayPrompt: trimmedPrompt,
          clientPendingId: pendingId,
          sessionKey: key,
          modelKey: requestModelKey,
          ...(urls.length > 0 ? { referenceImages: urls } : {}),
          mode: 'auto',
          planOnly: false,
          forceAssetGeneration: false,
        })
        if (runVersionRef.current !== version) return
        refreshHistory()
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
        const createdAt = new Date().toISOString()
        setSessionKey(key)
        setMessages((current) => [...current, {
          id: pendingId, role: 'user', content: trimmedPrompt, createdAt, assets: [],
        }, {
          id: response.id || `${pendingId}-reply`, role: 'assistant', content: replyText, createdAt,
          assets: (response.assets ?? []).map((item) => ({
            type: item.type, url: item.url, title: item.title ?? null,
            thumbnailUrl: item.thumbnailUrl ?? null, vendor: null, modelKey: null, taskId: null,
          })),
        }])
        attachments.removeReferences(referenceIds)
        setStatus('succeeded')
        setStatusMessage('')
        return
      }

      const payload = buildHomeGenerationTaskPayload({
        mode, prompt: trimmedPrompt, modelKey: requestModelKey, aspectRatio, durationSeconds,
        referenceImageUrls: urls,
      })
      const response = await runPublicTaskWithAuth(payload)
      if (runVersionRef.current !== version) return
      if (response.result.status !== 'failed') clearSubmittedPrompt()
      const done = applyTaskResult(mode, trimmedPrompt, response.result)
      if (done) {
        finishTask(response.result.status)
      } else {
        refreshHistory()
        schedulePoll({
          taskId: response.result.id, vendor: response.vendor, taskKind: payload.request.kind,
          taskMode: mode, promptText: trimmedPrompt, version, attempt: 0, onSettled: finishTask,
        })
      }
    } catch (reason: unknown) {
      if (runVersionRef.current !== version) return
      if (draftVersion.current === submittedDraftVersion) writePrompt(prompt)
      else setRecoverablePrompt(prompt)
      setStatus('failed')
      setStatusMessage('')
      setError(resolveErrorMessage(reason, '创作任务提交失败'))
    } finally {
      submittingRef.current = false
    }
  }

  function selectSession(session: PublicConversationSessionDto | null): void {
    chatSessionKeyRef.current = session?.sessionKey ?? null
    setSessionKey(session?.sessionKey ?? null)
    setMessages(session?.messages ?? [])
    setMode('chat')
    setStatus('idle')
    setStatusMessage('')
    setError('')
    setResult(null)
  }

  const resetResult = React.useCallback((): void => {
    runVersionRef.current += 1
    clearPollTimer()
    setStatus('idle')
    setStatusMessage('')
    setError('')
    setResult(null)
  }, [clearPollTimer])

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
    status,
    statusMessage,
    error,
    result,
    creatingCanvas,
    busy: status === 'submitting' || status === 'polling' || creatingCanvas,
    submit,
    messages,
    sessionKey,
    selectSession,
    historyRevision,
    recoverablePrompt,
    resetResult,
    createBlankCanvas,
    openCanvasWithPrompt,
  }
}
