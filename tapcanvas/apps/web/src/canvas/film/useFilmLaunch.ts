import { useEffect, useRef, useState } from 'react'
import { VIDEO_PRODUCTION_WORKFLOW_KEY } from '@tapcanvas/video-orchestrator-protocol'
import { setChapterFilmSpec } from '../../api/server'
import { loadGenerationPrefs } from '../../config/generationPrefs'
import { useChatCommandStore } from '../../ui/chat/chatCommandStore'
import { toast } from '../../ui/toast'
import { useUIStore } from '../../ui/uiStore'
import {
  buildChapterFilmChatText,
  buildChapterFilmExecutionToolPolicy,
  buildChapterFilmSpecDirective,
  buildPlainTextFilmChatText,
  CHAPTER_FILM_CHAT_DISPLAY_TEXT,
  TEXT_NODE_FILM_CHAT_DISPLAY_TEXT,
} from '../filmChatCommand'
import type { ChapterFilmLaunchOptions, ChapterFilmSpec } from '../nodes/taskNode/ChapterFilmSpecModal'
import { resolveIntentChapterContext } from '../nodes/taskNode/intentChapterContext'
import { resolveTextNodePlainText, type TextNodeDisplaySource } from '../nodes/taskNode/textNodeContent'
import { useRFStore } from '../store'
import {
  buildSegmentDirective,
  filmModeLabel,
  normalizeChapterFilmSpec,
  shotDurationStrategyLabel,
} from './chapterFilmSpec'

function stripHtmlToText(html: string): string {
  if (typeof document === 'undefined') return html.replace(/<[^>]+>/g, ' ').trim()
  const el = document.createElement('div')
  el.innerHTML = html
  return (el.textContent || el.innerText || '').trim()
}

export function readPlainTextNodeContent(nodeData: Record<string, unknown> | undefined): string {
  if (!nodeData) return ''
  const textResults = Array.isArray(nodeData.textResults) ? nodeData.textResults : []
  const last = textResults.length ? (textResults[textResults.length - 1] as Record<string, unknown>) : null
  const latestTextResult = last && typeof last.text === 'string' ? last.text : ''
  const resolved = resolveTextNodePlainText({
    data: nodeData as TextNodeDisplaySource,
    latestTextResult,
  }).trim()
  if (resolved) return resolved
  const html = typeof nodeData.textHtml === 'string' ? nodeData.textHtml : ''
  return html ? stripHtmlToText(html) : ''
}

function readScopeKey(): string {
  const ui = useUIStore.getState()
  return JSON.stringify([
    useRFStore.getState().graphProvenanceKey,
    ui.currentProject?.id,
    ui.currentFlow?.id,
    ui.currentChapter?.chapterId,
  ])
}

function requireEditableFilmScope(): void {
  const ui = useUIStore.getState()
  if (ui.viewOnly) throw new Error('当前项目为只读，无法提交成片任务')
  const chapter = ui.currentChapter
  if (
    chapter
    && (useRFStore.getState().graphProvenanceKey !== `chapter:${chapter.chapterId}`
      || (ui.currentProject?.id && ui.currentProject.id !== chapter.projectId))
  ) {
    throw new Error('当前章节与项目作用域不一致，未提交成片任务')
  }
}

/**
 * 统一的画布一键成片启动 hook：底部 Dock、中心面板、节点工具栏与流水线共用同一套校验与派发链路。
 */
export function useFilmLaunch(nodeId: string | null) {
  const pending = useRef(false)
  const mounted = useRef(true)
  const currentNodeId = useRef(nodeId)
  currentNodeId.current = nodeId
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const reportError = (failure: unknown) => {
    const message = failure instanceof Error ? failure.message : String(failure)
    if (mounted.current) setError(message)
    toast(message, 'error')
  }

  const launchTextFilm = (fallbackNodeData?: Record<string, unknown>): boolean => {
    setError('')
    try {
      requireEditableFilmScope()
      if (!nodeId) throw new Error('请先选择要成片的文本节点')
      const liveNode = useRFStore.getState().nodes.find((candidate) => candidate.id === nodeId)
      const liveData =
        (liveNode?.data && typeof liveNode.data === 'object'
          ? (liveNode.data as Record<string, unknown>)
          : undefined) ?? fallbackNodeData
      const text = readPlainTextNodeContent(liveData)
      if (!text) throw new Error('文本节点内容为空，请先在节点里输入要成片的正文')
      useUIStore.getState().setAiChatOpen(true)
      useChatCommandStore.getState().dispatchSend({
        text: buildPlainTextFilmChatText(nodeId, text),
        displayText: TEXT_NODE_FILM_CHAT_DISPLAY_TEXT,
        requiredSkills: ['tapcanvas-video-workflow'],
        workflowKey: VIDEO_PRODUCTION_WORKFLOW_KEY,
      })
      toast('已派发给小T：文本节点成片，真实进度与终态见右侧对话面板', 'success')
      return true
    } catch (failure: unknown) {
      reportError(failure)
      return false
    }
  }

  const launchChapterFilm = async (spec: ChapterFilmSpec, options: ChapterFilmLaunchOptions = {}): Promise<boolean> => {
    if (pending.current) return false
    pending.current = true
    setPreparing(true)
    setError('')
    const scopeKey = readScopeKey()
    try {
      requireEditableFilmScope()
      if (!nodeId) throw new Error('当前章节正文节点尚未就绪，请稍后重试')
      const graph = useRFStore.getState()
      const specChapter = resolveIntentChapterContext({
        sourceNodeId: nodeId,
        nodes: graph.nodes,
        edges: graph.edges,
      })
      if (!specChapter?.chapterId) {
        throw new Error('无法确认当前章节作用域，未派发成片任务')
      }
      // 写入章级规格（含成片模式 / 镜头时长策略 / 技能装配 / 已确认的分段计划）。
      // 超限未确认时服务端返回 409，这里只透传中文原因，不会派发。
      await setChapterFilmSpec(specChapter.chapterId, {
        ...normalizeChapterFilmSpec(spec),
        segmentPlan: options.segmentPlan ?? null,
      })
      // Complete pending preference writes before the server snapshots a new execution.
      await loadGenerationPrefs(true)
      if (!mounted.current || currentNodeId.current !== nodeId) return false
      requireEditableFilmScope()
      const currentGraph = useRFStore.getState()
      const currentChapter = resolveIntentChapterContext({
        sourceNodeId: nodeId,
        nodes: currentGraph.nodes,
        edges: currentGraph.edges,
      })
      if (
        readScopeKey() !== scopeKey
        || currentChapter?.chapterId !== specChapter.chapterId
        || !currentGraph.nodes.some((node) => node.id === nodeId)
      ) {
        toast('章节或来源节点已变化，未派发原章节的成片任务', 'info')
        return false
      }
      useUIStore.getState().setAiChatOpen(true)
      useChatCommandStore.getState().dispatchSend({
        text: buildChapterFilmChatText(spec) + buildChapterFilmSpecDirective(spec) + buildSegmentDirective(spec, options.segmentPlan),
        displayText: spec.onlyVideoNodes ? '生成本章视频节点（不自动生成视频）' : CHAPTER_FILM_CHAT_DISPLAY_TEXT,
        requiredSkills: ['tapcanvas-video-workflow', ...(spec.skillKeys ?? [])],
        executionToolPolicy: buildChapterFilmExecutionToolPolicy({
          bookId: currentChapter.bookId,
          chapterId: currentChapter.chapterId,
        }),
        canvasNodeId: nodeId,
        freshConversation: true,
        workflowKey: VIDEO_PRODUCTION_WORKFLOW_KEY,
        requestedWorkflowExecutionVariant: 'full_video',
      })
      const segmentLabel = options.segmentPlan ? ` · 分段 ${(options.segmentPlan.nextSegmentIndex ?? 0) + 1}/${options.segmentPlan.segments.length}` : ''
      toast(
        `正在准备本章成片请求 · ${filmModeLabel(spec.filmMode)} · ${spec.adaptationMode === 'creative' ? '创意改编' : '忠实原文'}${spec.shotDurationStrategy ? ` · ${shotDurationStrategyLabel(spec.shotDurationStrategy)}` : ''}${segmentLabel}${spec.notes ? ' · 含备注' : ''}（进度看右侧对话面板）`,
        'info',
      )
      return true
    } catch (failure: unknown) {
      const detail = failure instanceof Error ? failure.message : String(failure)
      reportError(new Error(`成片参数准备失败，未派发成片任务：${detail}`))
      return false
    } finally {
      pending.current = false
      if (mounted.current) setPreparing(false)
    }
  }

  return { preparing, error, clearError: () => setError(''), launchTextFilm, launchChapterFilm }
}
