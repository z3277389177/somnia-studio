import {
  getTaskNodeCoreType,
  normalizeTaskNodeKind,
  type TaskNodeCoreType,
  type TaskNodeKind,
} from '../nodes/taskNodeSchema'

type EdgeRuleMap = Record<string, string[]>

export type EdgeValidationOptions = Readonly<{
  sourceHandle?: string | null
  targetHandle?: string | null
}>

export const VIDEO_FRAME_INPUT_HANDLES = ['in-first-frame', 'in-last-frame'] as const
export type VideoFrameInputHandle = (typeof VIDEO_FRAME_INPUT_HANDLES)[number]
export type VideoFrameInputRole = 'first' | 'last'

const VIDEO_FRAME_HANDLE_ROLES: Readonly<Record<VideoFrameInputHandle, VideoFrameInputRole>> = {
  'in-first-frame': 'first',
  'in-last-frame': 'last',
}

export const isVideoFrameInputHandle = (
  handleId?: string | null,
): handleId is VideoFrameInputHandle => {
  const normalized = typeof handleId === 'string' ? handleId.trim() : ''
  return normalized in VIDEO_FRAME_HANDLE_ROLES
}

export const getVideoFrameInputRole = (handleId?: string | null): VideoFrameInputRole | null => {
  if (!isVideoFrameInputHandle(handleId)) return null
  return VIDEO_FRAME_HANDLE_ROLES[handleId.trim() as VideoFrameInputHandle]
}

const defaultEdgeRules: EdgeRuleMap = {
  text: ['image', 'video', 'audio'],
  image: ['image', 'storyboard', 'video'],
  storyboard: ['image', 'video'],
  video: ['video'],
  // 音频 → 视频/视频合成：作为配音轨输入（生成后服务端 ffmpeg 混音）
  audio: ['video'],
}

const exactTargetRules: Partial<Record<TaskNodeCoreType, readonly TaskNodeKind[]>> = {
  video: ['videoAnalysis'],
}

const isExactTargetAllowed = (sourceKind: string, targetKind: string): boolean => {
  const source = normalizeTaskNodeKind(sourceKind)
  const target = normalizeTaskNodeKind(targetKind)
  if (!source || !target) return false
  if (source === 'workflowTrigger' || target === 'workflowTrigger' || source === 'workflowStage' || target === 'workflowStage') {
    return (source === 'workflowTrigger' && target === 'workflowStage')
      || (source === 'workflowStage' && target === 'workflowStage')
  }
  return exactTargetRules[getTaskNodeCoreType(sourceKind)]?.includes(target) ?? false
}

const isVideoFrameHandleConnectionAllowed = (
  sourceKind: string,
  targetKind: string,
): boolean => {
  return getTaskNodeCoreType(sourceKind) === 'image'
    && normalizeTaskNodeKind(targetKind) === 'video'
}

export const buildEdgeValidator =
  (rules: EdgeRuleMap = defaultEdgeRules) =>
  (sourceKind?: string | null, targetKind?: string | null, options?: EdgeValidationOptions) => {
    if (!sourceKind || !targetKind) return true
    if (isVideoFrameInputHandle(options?.targetHandle)) {
      return isVideoFrameHandleConnectionAllowed(sourceKind, targetKind)
    }
    const normalizedSource = normalizeTaskNodeKind(sourceKind)
    const normalizedTarget = normalizeTaskNodeKind(targetKind)
    if (normalizedSource === 'workflowTrigger' || normalizedTarget === 'workflowTrigger' || normalizedSource === 'workflowStage' || normalizedTarget === 'workflowStage') {
      return (normalizedSource === 'workflowTrigger' && normalizedTarget === 'workflowStage')
        || (normalizedSource === 'workflowStage' && normalizedTarget === 'workflowStage')
    }
    if (isExactTargetAllowed(sourceKind, targetKind)) return true
    const normalizedSourceKind = getTaskNodeCoreType(sourceKind)
    const normalizedTargetKind = getTaskNodeCoreType(targetKind)
    const targets = rules[normalizedSourceKind]
    if (!targets) return true
    return targets.includes(normalizedTargetKind)
  }

export const isImageKind = (kind?: string | null) => getTaskNodeCoreType(kind) === 'image'
