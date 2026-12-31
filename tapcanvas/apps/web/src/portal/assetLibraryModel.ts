import type { ServerAssetDto, TaskInboxItemDto } from '../api/server'
import { isHttpAssetUrl } from './homeComposerModel'

export type AssetLibraryKind = 'image' | 'video'

export type AssetLibraryItem = Readonly<{
  id: string
  kind: AssetLibraryKind
  source: 'upload' | 'generation'
  url: string
  thumbnailUrl: string | null
  prompt: string
  title: string
  createdAt: string
  taskId: string | null
}>

export const ASSET_LIBRARY_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'image', label: '图片' },
  { key: 'video', label: '视频' },
  { key: 'upload', label: '上传参考图' },
] as const

export type AssetLibraryFilter = typeof ASSET_LIBRARY_FILTERS[number]['key']

function optionalText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function rowItems(asset: ServerAssetDto): AssetLibraryItem[] {
  const data = asset.data
  // 画布的角色卡、剧本等资源不进资产库，这里只收上传件与生成的图片 / 视频。
  if (!data || typeof data !== 'object' || (data.kind !== 'upload' && data.kind !== 'generation')) return []
  if ((data.type !== 'image' && data.type !== 'video') || !isHttpAssetUrl(data.url)) return []
  return [{
    id: `asset:${asset.id}`,
    kind: data.type,
    source: data.kind,
    url: data.url,
    thumbnailUrl: optionalText(data.thumbnailUrl) || null,
    prompt: optionalText(data.prompt),
    title: asset.name,
    createdAt: asset.createdAt,
    taskId: optionalText(data.taskId) || null,
  }]
}

function taskItems(task: TaskInboxItemDto): AssetLibraryItem[] {
  return task.assets.flatMap((asset, index) => (
    (asset.type === 'image' || asset.type === 'video') && isHttpAssetUrl(asset.url)
      ? [{
        id: `task:${task.taskId}:${index}`,
        kind: asset.type,
        source: 'generation' as const,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl || null,
        prompt: task.prompt || '',
        title: asset.assetName || '',
        createdAt: task.completedAt || task.updatedAt,
        taskId: task.taskId,
      }]
      : []
  ))
}

// 旧任务可能记录了已退出的本地托管端口。仅本机的两类自托管媒体走当前同源代理。
function localMediaUrl(value: string, origin: string): string {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return value
  try {
    const url = new URL(value)
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || !/^https?:$/.test(url.protocol)) return value
    if (!/^\/assets\/(local|muse)\//.test(url.pathname)) return value
    return origin + url.pathname + url.search + url.hash
  } catch {
    return value
  }
}

// 同一份媒体既在任务结果里、又被托管成资产行时合并成一条，来源记为生成。
export function mergeAssetLibraryItems(
  assets: readonly ServerAssetDto[],
  tasks: readonly TaskInboxItemDto[],
  origin = typeof window === 'undefined' ? '' : window.location.origin,
): AssetLibraryItem[] {
  const byUrl = new Map<string, AssetLibraryItem>()
  for (const entry of [...tasks.flatMap(taskItems), ...assets.flatMap(rowItems)]) {
    const item = {
      ...entry,
      url: localMediaUrl(entry.url, origin),
      thumbnailUrl: entry.thumbnailUrl ? localMediaUrl(entry.thumbnailUrl, origin) : null,
    }
    const existing = byUrl.get(item.url)
    if (!existing) {
      byUrl.set(item.url, item)
      continue
    }
    byUrl.set(item.url, {
      ...existing,
      source: existing.source === 'generation' || item.source === 'generation' ? 'generation' : 'upload',
      prompt: existing.prompt || item.prompt,
      title: existing.title || item.title,
      thumbnailUrl: existing.thumbnailUrl ?? item.thumbnailUrl,
      taskId: existing.taskId ?? item.taskId,
    })
  }
  return [...byUrl.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
}

export function filterAssetLibraryItems(
  items: readonly AssetLibraryItem[],
  filter: AssetLibraryFilter,
  keyword: string,
): AssetLibraryItem[] {
  const query = keyword.trim().toLowerCase()
  return items.filter((item) => {
    // 「上传参考图」只收用户主动上传的图片；生成结果归在「图片」「视频」里。
    if (filter === 'upload' ? item.source !== 'upload' || item.kind !== 'image' : filter !== 'all' && item.kind !== filter) {
      return false
    }
    return !query || `${item.title}\n${item.prompt}`.toLowerCase().includes(query)
  })
}

export function assetLibraryTag(item: Pick<AssetLibraryItem, 'kind' | 'source'>): string {
  if (item.source === 'upload') return item.kind === 'video' ? '上传视频' : '参考图'
  return item.kind === 'video' ? '视频' : '图片'
}

// 「带进新对话」：图片直接作为参考图；视频无法当参考图，把地址写进提示词。
export function buildBroughtPrompt(item: Pick<AssetLibraryItem, 'kind' | 'prompt' | 'url'>): string {
  return item.kind === 'image' ? item.prompt : [item.prompt, `参考视频：${item.url}`].filter(Boolean).join('\n\n')
}

// 「转入画布」：交给画布 Agent 的请求，图片同时作为参考图。
export function buildCanvasPrompt(item: Pick<AssetLibraryItem, 'kind' | 'prompt' | 'url' | 'title'>): string {
  if (item.kind === 'image') return item.prompt || '请以这张参考图为基础开始创作'
  return [item.prompt || '请基于这段视频继续创作', `参考视频：${item.url}`].join('\n\n')
}

// 只有图片能存为角色 / 风格；视频无法作为身份锚或风格参考图。
export function canSaveAssetAsCharacter(item: Pick<AssetLibraryItem, 'kind'>): boolean {
  return item.kind === 'image'
}

export function canSaveAssetAsStyle(item: Pick<AssetLibraryItem, 'kind'>): boolean {
  return item.kind === 'image'
}

function assetSaveName(item: Pick<AssetLibraryItem, 'title' | 'prompt'>): string {
  const title = item.title.trim()
  if (title) return title
  const prompt = item.prompt.trim()
  if (!prompt) return '未命名素材'
  return Array.from(prompt).slice(0, 24).join('')
}

export type AssetCharacterSavePayload = {
  name: string
  identity_hint: string
  full_body_image_url: string
  source_full_body_image_url: string
}

export function buildAssetCharacterSavePayload(item: AssetLibraryItem): AssetCharacterSavePayload {
  const name = assetSaveName(item)
  const prompt = item.prompt.trim()
  return {
    name,
    identity_hint: prompt || name,
    full_body_image_url: item.url,
    source_full_body_image_url: item.url,
  }
}

export type AssetStyleSavePayload = {
  kind: 'style'
  name: string
  initialData: { imageUrl: string }
}

export function buildAssetStyleSavePayload(item: AssetLibraryItem): AssetStyleSavePayload {
  return {
    kind: 'style',
    name: assetSaveName(item),
    initialData: { imageUrl: item.url },
  }
}
