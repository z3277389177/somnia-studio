import { collectPublicFlowAnchorBindingImageUrls } from '@tapcanvas/flow-anchor-bindings'
import type { Edge, Node } from '@xyflow/react'
import {
  getTaskNodeCoreType,
  VIDEO_FIRST_FRAME_HANDLE_ID,
  VIDEO_LAST_FRAME_HANDLE_ID,
} from '../canvas/nodes/taskNodeSchema'
import { pickPrimaryImageFromNode } from '../canvas/nodes/taskNode/upstreamReferences'
import { isReferenceOnlyCanvasEdge } from '@tapcanvas/canvas-edge-semantics'
import { isVideoFrameInputHandle } from '../canvas/utils/edgeRules'

type AssetInputLike = {
  url?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readRemoteUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return /^https?:\/\//i.test(trimmed) ? trimmed : ''
}

function uniqueUrls(items: string[], limit: number): string[] {
  const maxItems = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 0
  if (maxItems === 0) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const normalized = readRemoteUrl(item)
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    out.push(normalized)
    if (out.length >= maxItems) break
  }
  return out
}

function normalizeReferenceImageUrls(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return []
  return uniqueUrls(
    value
      .map((item) => (typeof item === 'string' ? item : ''))
      .filter(Boolean),
    limit,
  )
}

function normalizeAssetInputUrls(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return []
  const candidates: string[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    const url = readRemoteUrl((item as AssetInputLike).url)
    if (!url) continue
    candidates.push(url)
    if (candidates.length >= limit) break
  }
  return uniqueUrls(candidates, limit)
}

export function collectNodeReferenceImageUrls(nodeData: unknown, limit = 8): string[] {
  if (!isRecord(nodeData)) return []
  return uniqueUrls(
    [
      ...normalizeReferenceImageUrls(nodeData.styleImages, limit),
      ...normalizeReferenceImageUrls(nodeData.referenceImages, limit),
      ...collectPublicFlowAnchorBindingImageUrls(nodeData.anchorBindings, limit),
      ...normalizeReferenceImageUrls(nodeData.roleCardReferenceImages, limit),
      ...normalizeAssetInputUrls(nodeData.assetInputs, limit),
    ],
    limit,
  )
}

export function readNodeFirstFrameUrl(nodeData: unknown): string {
  if (!isRecord(nodeData)) return ''
  return readRemoteUrl(nodeData.firstFrameUrl) || readRemoteUrl(nodeData.veoFirstFrameUrl)
}

export function readNodeLastFrameUrl(nodeData: unknown): string {
  if (!isRecord(nodeData)) return ''
  return readRemoteUrl(nodeData.lastFrameUrl) || readRemoteUrl(nodeData.veoLastFrameUrl)
}

export type VideoFramePortUrls = Readonly<{
  firstFrameUrl: string
  lastFrameUrl: string
}>

/**
 * 解析连接到视频节点首帧/尾帧端口的图像 URL。
 * 端口连线是显式帧输入，运行期优先于节点 data 上可能残留的旧帧 URL。
 */
export function resolveVideoFramePortUrls(
  nodeId: string,
  nodes: readonly Node[],
  edges: readonly Edge[],
): VideoFramePortUrls {
  let firstFrameUrl = ''
  let lastFrameUrl = ''
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const))
  for (const edge of edges) {
    if (!edge || edge.target !== nodeId || isReferenceOnlyCanvasEdge(edge)) continue
    if (!isVideoFrameInputHandle(edge.targetHandle)) continue
    const sourceNode = nodeById.get(edge.source)
    if (!sourceNode) continue
    const sourceData = isRecord(sourceNode.data) ? sourceNode.data : {}
    const sourceKind = typeof sourceData.kind === 'string' ? sourceData.kind : ''
    if (getTaskNodeCoreType(sourceKind) !== 'image') continue
    const url = readRemoteUrl(pickPrimaryImageFromNode(sourceNode))
    if (!url) continue
    if (edge.targetHandle === VIDEO_FIRST_FRAME_HANDLE_ID) firstFrameUrl = url
    else if (edge.targetHandle === VIDEO_LAST_FRAME_HANDLE_ID) lastFrameUrl = url
  }
  return { firstFrameUrl, lastFrameUrl }
}
