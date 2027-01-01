import React, { useMemo, useState } from 'react'
import { Button } from '@mantine/core'
import type { ChapterCanvasIntent } from '@tapcanvas/chapter-canvas-intents'
import { IconBookUpload, IconLayoutGrid, IconPhoto, IconVideo } from '@tabler/icons-react'
import { toast } from '../../ui/toast'
import { useUIStore } from '../../ui/uiStore'
import { useRFStore } from '../store'
import { dispatchIntent } from '../dispatchIntent'
import { IntentConfigModal } from '../nodes/taskNode/IntentConfigModal'
import { resolveIntentChapterContext, type IntentChapterContext } from '../nodes/taskNode/intentChapterContext'
import { VIDEO_FIRST_FRAME_HANDLE_ID } from '../nodes/taskNodeSchema'
import { keyframePrompt, type ShotDesignItem } from './shotDesign'
import type { PipelineStageId } from './pipelineStages'
import type { WorkbenchItem } from './workbenchModel'

type IntentKey = 'scene' | 'storyboard' | 'video'
type GoKey = 'clips-first' | 'storyboard-first' | 'script-first'
type GoAction = { key: GoKey; label: string }
type EmptyAction =
  | { key: 'import'; label: string }
  | GoAction
  | { key: IntentKey; label: string; sourceId: string }
type IntentConfig = { intent: ChapterCanvasIntent; sourceId: string; chapterContext: IntentChapterContext }

const INTENTS: Record<IntentKey, { intent: ChapterCanvasIntent; label: string; icon: React.ReactNode; configured: boolean }> = {
  scene: { intent: 'generate_scene_references', label: '生成角色卡', icon: <IconPhoto size={15} />, configured: true },
  storyboard: { intent: 'generate_shot_placeholders', label: '生成分镜', icon: <IconLayoutGrid size={15} />, configured: true },
  video: { intent: 'generate_video_nodes', label: '生成视频', icon: <IconVideo size={15} />, configured: false },
}

/** The text the next step is made from: the chapter's own script, else the first script on the canvas. */
function scriptSource(items: readonly WorkbenchItem[], chapterId: string | null): WorkbenchItem | null {
  const scripts = items.filter((item) => item.category === 'script' && item.kind === 'text')
  return scripts.find((item) => item.id === `chapter-seed-${chapterId}`) ?? scripts[0] ?? null
}

/** An empty step names the one action that fills it; when its own input is missing, the path leads back to the step that makes it. */
export function emptyStageAction(stage: PipelineStageId, items: readonly WorkbenchItem[], chapterId: string | null): EmptyAction {
  if (stage === 'script') return { key: 'import', label: '导入小说' }
  if (stage === 'delivery') return { key: 'clips-first', label: '先生成视频片段' }
  const source = scriptSource(items, chapterId)
  if (stage === 'assets' || stage === 'storyboard') {
    const key = stage === 'assets' ? 'scene' : 'storyboard'
    return source
      ? { key, label: INTENTS[key].label, sourceId: source.id }
      : { key: 'import', label: '导入小说' }
  }
  const board = [...items].reverse().find((item) => item.category === 'storyboard' && item.imageUrl)
  if (board) return { key: 'video', label: INTENTS.video.label, sourceId: board.id }
  return source ? { key: 'storyboard-first', label: '先生成分镜' } : { key: 'script-first', label: '先导入小说' }
}

const GO_TARGET: Record<GoKey, PipelineStageId> = { 'clips-first': 'clips', 'storyboard-first': 'storyboard', 'script-first': 'script' }
const isGoAction = (action: EmptyAction): action is GoAction => action.key in GO_TARGET

/** A clip without any keyframe gets one: an image node wired into the clip's first-frame port, fed by the same references. */
export function buildKeyframeNode(design: ShotDesignItem): { label: string; data: Record<string, unknown>; referenceIds: string[]; videoId: string } {
  return {
    label: `${design.label} · 关键帧`,
    data: {
      kind: 'image',
      autoLabel: false,
      prompt: keyframePrompt(design.text),
      productionLayer: 'keyframe',
      clipIds: design.clipIds,
      clipIndex: design.clipIndex,
    },
    referenceIds: design.shotDesign.references.map((reference) => reference.id),
    videoId: design.shotDesign.videoId,
  }
}

export function addClipKeyframe(design: ShotDesignItem): string {
  const draft = buildKeyframeNode(design)
  const store = useRFStore.getState()
  const nodeId = crypto.randomUUID()
  store.addNode('taskNode', draft.label, { nodeId, ...draft.data })
  for (const referenceId of draft.referenceIds) {
    store.onConnect({ source: referenceId, target: nodeId, sourceHandle: null, targetHandle: null })
  }
  store.onConnect({ source: nodeId, target: draft.videoId, sourceHandle: null, targetHandle: VIDEO_FIRST_FRAME_HANDLE_ID })
  return nodeId
}

const ICONS: Record<EmptyAction['key'], React.ReactNode> = { import: <IconBookUpload size={15} />, video: INTENTS.video.icon, scene: INTENTS.scene.icon,
  storyboard: INTENTS.storyboard.icon, 'clips-first': <IconVideo size={15} />, 'storyboard-first': <IconLayoutGrid size={15} />, 'script-first': <IconBookUpload size={15} /> }

export function StageEmptyAction({ stage, items, chapterId, onGoStage }: {
  stage: PipelineStageId
  items: readonly WorkbenchItem[]
  chapterId: string | null
  onGoStage: (stage: PipelineStageId) => void
}): JSX.Element | null {
  const [config, setConfig] = useState<IntentConfig | null>(null)
  const action = useMemo(() => emptyStageAction(stage, items, chapterId), [stage, items, chapterId])
  const start = () => {
    if (action.key === 'import') { useUIStore.getState().openAssetManager('catalog'); return }
    if (isGoAction(action)) { onGoStage(GO_TARGET[action.key]); return }
    const state = useRFStore.getState()
    const chapterContext = resolveIntentChapterContext({ sourceNodeId: action.sourceId, nodes: state.nodes, edges: state.edges })
    if (!chapterContext) { toast('当前画布上下文未就绪，请稍后重试', 'error'); return }
    if (INTENTS[action.key].configured) setConfig({ intent: INTENTS[action.key].intent, sourceId: action.sourceId, chapterContext })
    else dispatchIntent(INTENTS[action.key].intent, action.sourceId, { chapterContext })
  }
  return <>
    <Button className="tc-pipeline-stage__primary" size="sm" leftSection={ICONS[action.key]} onClick={start}>
      {action.label}
    </Button>
    <IntentConfigModal opened={config !== null} intent={config?.intent} onCancel={() => setConfig(null)}
      onConfirm={({ imageModel, imageSize, imageAspect, rebuildSceneReferences, userHints, lineArtMode, shotDuration }) => {
        if (!config) return
        const variantParams = config.intent === 'generate_scene_references' && rebuildSceneReferences ? { rebuildSceneReferences: true } : undefined
        const shotParams = config.intent === 'generate_shot_placeholders'
          ? { ...(lineArtMode ? { lineArt: true } : {}), ...(shotDuration ? { shotDuration } : {}) } : undefined
        dispatchIntent(config.intent, config.sourceId, { chapterContext: config.chapterContext,
          variantParams: { ...variantParams, ...shotParams }, generationConfig: { imageModel, imageSize, imageAspect }, userHints })
        setConfig(null)
      }} />
  </>
}
