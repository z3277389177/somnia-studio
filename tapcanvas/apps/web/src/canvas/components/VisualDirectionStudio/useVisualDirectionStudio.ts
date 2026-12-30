import React from 'react'
import type { Node } from '@xyflow/react'
import {
  getActiveProjectLookBible,
  listMaterialAssets,
  listProjectChapters,
  updateChapter,
  type ActiveProjectLookBibleSummary,
  type MaterialAssetDto,
} from '../../../api/server'
import { useModelOptionsState } from '../../../config/useModelOptions'
import { runNodeDagToTarget } from '../../../runner/dag'
import { useRFStore } from '../../store'
import { useChatCommandStore } from '../../../ui/chat/chatCommandStore'
import { useStylePresets } from '../../../hooks/useStylePresets'
import { buildMaterialAssetCanvasNodeData } from '../../../ui/materialAssetCanvasNode'
import { buildProjectLookBibleChatCommand } from '../../../ui/projectLookBible/projectLookBibleChatCommand'
import { toast } from '../../../ui/toast'
import { useUIStore } from '../../../ui/uiStore'
import { useProjectImageSettings, useProjectImageSettingsStore } from '../../projectImageSettingsStore'
import { buildChapterOverrideWithStyle, parseChapterCreativeOverride } from '../../../projects/chapterCreative'
import { saveCurrentCanvasSnapshot } from '../../persistence/saveCurrentCanvasSnapshot'
import {
  buildCharacterCastingBoards,
  buildVisualDirectionCompareNodeDraft,
  buildVisualDirectionLockedStyle,
  buildVisualDirectionLookBibleDocument,
  collectVisualDirectionCandidates,
  readVisualDirectionCompareMarker,
  type CastingBoardGroupId,
  type CharacterCastingBoard,
  type VisualDirectionCandidate,
  type VisualDirectionLockTarget,
} from './visualDirectionModel'

export type VisualDirectionView = 'casting' | 'direction'

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function readNodeImage(data: Record<string, unknown> | null): string {
  if (!data) return ''
  if (typeof data.imageUrl === 'string' && data.imageUrl.trim()) return data.imageUrl.trim()
  const results = Array.isArray(data.imageResults) ? data.imageResults : []
  for (const item of results) {
    const url = readRecord(item)?.url
    if (typeof url === 'string' && url.trim()) return url.trim()
  }
  return ''
}

function resolveErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

const NO_NODES: Node[] = []

/** 身份保持类编辑优先用 gpt-image 系模型，与角色裂变的选择口径一致。 */
function pickImageEditModel(options: ReadonlyArray<{ value: string }>): string {
  return (options.find((option) => option.value.includes('gpt-image')) ?? options[0])?.value ?? ''
}

export function useVisualDirectionStudio(mounted: boolean) {
  const projectId = useUIStore((state) => String(state.currentProject?.id || '').trim())
  const projectName = useUIStore((state) => state.currentProject?.name || '')
  const viewOnly = useUIStore((state) => state.viewOnly)
  const currentChapter = useUIStore((state) => state.currentChapter)
  const setActivePanel = useUIStore((state) => state.setActivePanel)
  const setAiChatOpen = useUIStore((state) => state.setAiChatOpen)
  const addNode = useRFStore((state) => state.addNode)
  // 关闭时不订阅画布节点，避免节点变化触发整个工作室重渲染。
  const nodes = useRFStore((state) => (mounted ? state.nodes as Node[] : NO_NODES))
  const projectSettings = useProjectImageSettings(projectId)
  const setLockedStyle = useProjectImageSettingsStore((state) => state.setLockedStyle)
  const ensureHydrated = useProjectImageSettingsStore((state) => state.ensureHydratedStyleImages)

  const [assets, setAssets] = React.useState<MaterialAssetDto[]>([])
  const [loadingAssets, setLoadingAssets] = React.useState(false)
  const [assetsError, setAssetsError] = React.useState('')
  const [lookBible, setLookBible] = React.useState<ActiveProjectLookBibleSummary | null>(null)
  const [chapterOverride, setChapterOverride] = React.useState<ReturnType<typeof parseChapterCreativeOverride>>(null)
  const [view, setView] = React.useState<VisualDirectionView>('casting')
  const [selectedCharacterKey, setSelectedCharacterKey] = React.useState('')
  const [activeGroupId, setActiveGroupId] = React.useState<CastingBoardGroupId>('default')
  const [candidateSource, setCandidateSource] = React.useState<'all' | VisualDirectionCandidate['source']>('all')
  const [selectedCandidateIds, setSelectedCandidateIds] = React.useState<string[]>([])
  const [focusCandidateId, setFocusCandidateId] = React.useState('')
  const [lockTarget, setLockTarget] = React.useState<VisualDirectionLockTarget>('project')
  const [generating, setGenerating] = React.useState(false)
  const [locking, setLocking] = React.useState(false)

  const { basePresets, userPresets } = useStylePresets(mounted && Boolean(projectId))
  const imageEditCatalog = useModelOptionsState('imageEdit', { enabled: mounted && Boolean(projectId) && !viewOnly })

  const loadAssets = React.useCallback(async () => {
    if (!projectId) return
    setLoadingAssets(true)
    setAssetsError('')
    try {
      setAssets(await listMaterialAssets({ projectId }))
    } catch (error: unknown) {
      setAssets([])
      setAssetsError(resolveErrorMessage(error, '项目素材加载失败'))
    } finally {
      setLoadingAssets(false)
    }
  }, [projectId])

  React.useEffect(() => {
    if (!mounted || !projectId) return
    void loadAssets()
    void getActiveProjectLookBible(projectId).then(setLookBible).catch(() => setLookBible(null))
    ensureHydrated(projectId)
  }, [ensureHydrated, loadAssets, mounted, projectId])

  React.useEffect(() => {
    if (!mounted || !projectId) return
    const chapter = currentChapter
    setChapterOverride(null)
    if (!chapter?.chapterId || chapter.projectId !== projectId) return
    const chapterId = chapter.chapterId
    let cancelled = false
    void listProjectChapters(projectId)
      .then((chapters) => {
        if (cancelled) return
        const nextChapter = chapters.find((item) => item.id === chapterId)
        setChapterOverride(parseChapterCreativeOverride(nextChapter?.styleProfileOverride))
      })
      .catch(() => { if (!cancelled) setChapterOverride(null) })
    return () => { cancelled = true }
  }, [currentChapter, mounted, projectId])

  const boards = React.useMemo(() => buildCharacterCastingBoards(assets), [assets])
  const selectedBoard: CharacterCastingBoard | null = React.useMemo(
    () => boards.find((board) => board.key === selectedCharacterKey) ?? boards[0] ?? null,
    [boards, selectedCharacterKey],
  )
  React.useEffect(() => {
    if (boards.length && !boards.some((board) => board.key === selectedCharacterKey)) {
      setSelectedCharacterKey(boards[0].key)
    }
  }, [boards, selectedCharacterKey])

  const candidates = React.useMemo(() => {
    const styleAssets = assets.filter((asset) => asset.kind === 'style')
    const presets = [...basePresets, ...userPresets].filter((preset) => Boolean(preset.referenceImageUrl))
    return collectVisualDirectionCandidates({ nodes, styleAssets, presets })
  }, [assets, basePresets, nodes, userPresets])
  const candidatesById = React.useMemo(() => new Map(candidates.map((candidate) => [candidate.id, candidate])), [candidates])
  const selectedCandidates = React.useMemo(
    () => selectedCandidateIds.flatMap((id) => candidatesById.get(id) ?? []),
    [candidatesById, selectedCandidateIds],
  )
  const focusCandidate = candidatesById.get(focusCandidateId) ?? selectedCandidates[0] ?? null
  React.useEffect(() => {
    if (focusCandidateId && candidatesById.has(focusCandidateId)) return
    setFocusCandidateId(selectedCandidates[0]?.id ?? '')
  }, [candidatesById, focusCandidateId, selectedCandidates])

  const anchorCharacterKey = selectedBoard?.key ?? ''
  const compareResults = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const node of nodes) {
      const data = readRecord(node.data)
      const marker = readVisualDirectionCompareMarker(data?.visualDirectionCompare)
      if (!marker || data?.status !== 'success') continue
      const url = readNodeImage(data)
      if (!url) continue
      const key = `${marker.characterKey}::${marker.candidateId}`
      if (!map.has(key)) map.set(key, url)
    }
    return map
  }, [nodes])

  const toggleCandidate = React.useCallback((candidateId: string) => {
    setSelectedCandidateIds((current) => {
      if (current.includes(candidateId)) return current.filter((id) => id !== candidateId)
      if (current.length >= 4) return [...current.slice(1), candidateId]
      return [...current, candidateId]
    })
  }, [])

  const selectCharacter = React.useCallback((key: string) => {
    setSelectedCharacterKey(key)
    setActiveGroupId('default')
  }, [])

  const compareWithCharacter = React.useCallback((key: string) => {
    setSelectedCharacterKey(key)
    setView('direction')
  }, [])

  const applyAssetToCanvas = React.useCallback((asset: MaterialAssetDto) => {
    if (!projectId) return
    try {
      const nodeData = buildMaterialAssetCanvasNodeData({ asset, targetProjectId: projectId })
      addNode('taskNode', nodeData.label, nodeData)
      toast(`已将「${asset.name}」应用到画布`, 'success')
    } catch (error: unknown) {
      toast(resolveErrorMessage(error, '素材无法应用到当前项目'), 'error')
    }
  }, [addNode, projectId])

  /** 复用画布上已有的同源身份锚节点；没有时按素材节点合同新建一张。 */
  const ensureAnchorNode = React.useCallback((anchorAssetId: string): Node | null => {
    const graph = useRFStore.getState()
    const existing = (graph.nodes as Node[]).find((node) => {
      const data = readRecord(node.data)
      return data?.sourceMaterialAssetId === anchorAssetId && Boolean(readNodeImage(data))
    })
    if (existing) return existing
    const anchorAsset = assets.find((asset) => asset.id === anchorAssetId)
    if (!anchorAsset || !projectId) return null
    const beforeIds = new Set((graph.nodes as Node[]).map((node) => node.id))
    const nodeData = buildMaterialAssetCanvasNodeData({ asset: anchorAsset, targetProjectId: projectId })
    graph.addNode('taskNode', nodeData.label, nodeData)
    return (useRFStore.getState().nodes as Node[]).find((node) => !beforeIds.has(node.id)) ?? null
  }, [assets, projectId])

  const generateComparisons = React.useCallback(async () => {
    if (!selectedBoard?.anchor || generating) return
    const imageModel = pickImageEditModel(imageEditCatalog.options)
    if (imageEditCatalog.loading) {
      toast('图片模型目录仍在加载，请稍后重试', 'error')
      return
    }
    if (imageEditCatalog.error) {
      toast(`图片模型目录加载失败：${imageEditCatalog.error.message}`, 'error')
      return
    }
    if (!imageModel) {
      toast('没有可用的图片编辑模型，请先在系统模型管理中配置', 'error')
      return
    }
    const anchorNode = ensureAnchorNode(selectedBoard.anchor.asset.id)
    if (!anchorNode) {
      toast('身份锚缺少可用参考图，无法发起对比生成', 'error')
      return
    }
    const anchorUrl = readNodeImage(readRecord(anchorNode.data))
    const pending = selectedCandidates.filter(
      (candidate) => !compareResults.has(`${selectedBoard.key}::${candidate.id}`),
    )
    if (!pending.length) {
      toast('所选方案都已有对比图', 'info')
      return
    }
    setGenerating(true)
    try {
      const created: string[] = []
      for (const [index, candidate] of pending.entries()) {
        const draft = buildVisualDirectionCompareNodeDraft({
          sourceNodeId: anchorNode.id,
          anchorImageUrl: anchorUrl,
          characterName: selectedBoard.name,
          characterKey: selectedBoard.key,
          candidate,
          imageModel,
        })
        const beforeIds = new Set((useRFStore.getState().nodes as Node[]).map((node) => node.id))
        addNode('taskNode', draft.label, draft.data)
        const graph = useRFStore.getState()
        const createdNode = (graph.nodes as Node[]).find((node) => !beforeIds.has(node.id))
        if (!createdNode) throw new Error('对比节点创建失败')
        const anchorPosition = (graph.nodes as Node[]).find((node) => node.id === anchorNode.id)?.position
        graph.onNodesChange([{
          id: createdNode.id,
          type: 'position',
          position: { x: (anchorPosition?.x ?? 0) + 380 * (index + 1), y: anchorPosition?.y ?? 0 },
          dragging: false,
        }])
        graph.onConnect({
          source: anchorNode.id,
          sourceHandle: 'out-image',
          target: createdNode.id,
          targetHandle: 'in-image',
        })
        created.push(createdNode.id)
      }
      toast(`已创建 ${created.length} 个对比节点，结果会出现在画布与本工作室`, 'info')
      void Promise.all(created.map((nodeId) => runNodeDagToTarget(nodeId, useRFStore.getState, useRFStore.setState, { concurrency: 1 })))
        .catch((error: unknown) => {
          toast(resolveErrorMessage(error, '对比生成启动失败'), 'error')
        })
    } catch (error: unknown) {
      toast(resolveErrorMessage(error, '对比生成配置无效'), 'error')
    } finally {
      setGenerating(false)
    }
  }, [addNode, compareResults, ensureAnchorNode, generating, imageEditCatalog, selectedBoard, selectedCandidates])

  const lockFocusCandidate = React.useCallback(async () => {
    if (!focusCandidate || locking) return
    setLocking(true)
    try {
      if (lockTarget === 'lookBible') {
        if (!projectId) throw new Error('当前项目上下文已失效')
        const sourceNodeId = globalThis.crypto.randomUUID()
        const document = buildVisualDirectionLookBibleDocument({ candidate: focusCandidate })
        const label = `项目视觉方向｜${focusCandidate.title}`
        addNode('taskNode', label, {
          nodeId: sourceNodeId,
          autoLabel: false,
          kind: 'text',
          productionLayer: 'anchors',
          semanticKind: 'projectLookBible',
          content: document,
          sourceKind: 'pasted_text',
          projectLookBibleStatus: 'pending_confirmation',
        })
        if (!(await saveCurrentCanvasSnapshot())) {
          throw new Error('当前画布没有可用的持久化能力')
        }
        useChatCommandStore.getState().dispatchSend({
          text: buildProjectLookBibleChatCommand({
            fileName: null,
            sourceKind: 'pasted_text',
            sourceNodeId,
            sourceText: document,
          }),
          displayText: `应用视觉方向：${focusCandidate.title}`,
          requiredSkills: ['tapcanvas-style-pack'],
          executionToolPolicy: {
            mode: 'restricted',
            allowedTools: ['tapcanvas_project_look_bible_get', 'tapcanvas_project_look_bible_confirm'],
          },
          attachCanvasContext: true,
          freshConversation: true,
        })
        setAiChatOpen(true)
        setActivePanel(null)
        toast('视觉方向已交给小T 编译为项目视觉圣经；结果见右侧对话', 'info')
        return
      }
      const lock = buildVisualDirectionLockedStyle(focusCandidate)
      if (lockTarget === 'chapter') {
        const chapterId = currentChapter?.chapterId
        if (!chapterId || currentChapter?.projectId !== projectId) {
          throw new Error('当前不在章节画布内，无法锁定本章风格')
        }
        const updated = await updateChapter(chapterId, {
          styleProfileOverride: buildChapterOverrideWithStyle(chapterOverride, lock),
        })
        setChapterOverride(parseChapterCreativeOverride(updated.styleProfileOverride))
        toast(`已将「${lock.styleName}」锁定为本章风格`, 'success')
        return
      }
      if (!projectId) throw new Error('当前项目上下文已失效')
      setLockedStyle(projectId, lock)
      toast(`已将「${lock.styleName}」锁定为项目风格`, 'success')
    } catch (error: unknown) {
      toast(resolveErrorMessage(error, '锁定视觉方向失败'), 'error')
    } finally {
      setLocking(false)
    }
  }, [addNode, chapterOverride, currentChapter, focusCandidate, locking, lockTarget, projectId, setActivePanel, setAiChatOpen, setLockedStyle])

  return {
    projectId,
    projectName,
    viewOnly,
    view,
    setView,
    boards,
    selectedBoard,
    selectCharacter,
    activeGroupId,
    setActiveGroupId,
    loadingAssets,
    assetsError,
    loadAssets,
    candidates,
    candidateSource,
    setCandidateSource,
    selectedCandidates,
    toggleCandidate,
    focusCandidateId,
    setFocusCandidateId,
    focusCandidate,
    anchorCharacterKey,
    compareResults,
    imageEditCatalog,
    generating,
    generateComparisons,
    applyAssetToCanvas,
    compareWithCharacter,
    lookBible,
    projectLockedStyle: projectSettings.lockedStyle,
    chapterStyleName: chapterOverride?.styleName ?? '',
    hasChapterScope: Boolean(currentChapter?.chapterId && currentChapter.projectId === projectId),
    lockTarget,
    setLockTarget,
    locking,
    lockFocusCandidate,
  }
}

export type VisualDirectionStudioModel = ReturnType<typeof useVisualDirectionStudio>
