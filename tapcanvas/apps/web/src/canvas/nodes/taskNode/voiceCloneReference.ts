import { uploadServerAssetFile, type ServerAssetDto } from '../../../api/server'
import { useUIStore } from '../../../ui/uiStore'
import { useRFStore } from '../../store'

export const VOICE_CLONE_REFERENCE_PREFIX = '克隆参考·'

function readHostedUrl(asset: ServerAssetDto): string {
  const rawData = asset.data
  const data = rawData && typeof rawData === 'object' && !Array.isArray(rawData)
    ? rawData as Record<string, unknown>
    : {}
  const url = typeof data.url === 'string' ? data.url.trim() : ''
  return /^https?:\/\//i.test(url) ? url : ''
}

/**
 * 把参考音频接到音频节点的 in-audio：上传为资产后，在目标节点左侧落一个音频节点并连线，
 * 运行时由 resolveAudioNodeReferences 收集成 referenceAudioUrls，走豆包声音复刻。
 */
export async function attachVoiceCloneReference(input: {
  nodeId: string
  file: File
}): Promise<{ referenceNodeId: string; url: string }> {
  const target = useRFStore.getState().nodes.find((node) => node.id === input.nodeId)
  if (!target) throw new Error('目标音频节点不存在')
  const projectId = useUIStore.getState().currentProject?.id ?? ''
  const label = `${VOICE_CLONE_REFERENCE_PREFIX}${input.file.name}`
  const uploaded = await uploadServerAssetFile(input.file, label, {
    taskKind: 'audio',
    ownerNodeId: input.nodeId,
    ...(projectId ? { projectId } : {}),
  })
  const url = readHostedUrl(uploaded)
  if (!url) throw new Error(`${label}上传结果缺少可用 URL`)
  const assetId = typeof uploaded.id === 'string' ? uploaded.id.trim() : ''

  const before = new Set(useRFStore.getState().nodes.map((node) => node.id))
  const origin = target.position ?? { x: 0, y: 0 }
  useRFStore.getState().addNode('taskNode', label, {
    kind: 'audio',
    audioUrl: url,
    assetId,
    status: 'success',
    position: { x: origin.x - 520, y: origin.y },
  })
  const created = useRFStore.getState().nodes.find((node) => !before.has(node.id))
  if (!created) throw new Error('参考音频节点创建失败')
  const latest = useRFStore.getState()
  latest.onConnect({
    source: created.id,
    sourceHandle: 'out-audio',
    target: input.nodeId,
    targetHandle: 'in-audio',
  })
  // addNode 默认会聚焦新节点；这里只是补一条克隆参考，不应把视口拉走。
  latest.clearPendingFocusNodeId()
  return { referenceNodeId: created.id, url }
}
