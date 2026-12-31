import { describe, expect, it } from 'vitest'
import type { ServerAssetDto, TaskInboxItemDto } from '../api/server'
import {
  assetLibraryTag,
  buildAssetCharacterSavePayload,
  buildAssetStyleSavePayload,
  buildBroughtPrompt,
  buildCanvasPrompt,
  canSaveAssetAsCharacter,
  canSaveAssetAsStyle,
  filterAssetLibraryItems,
  mergeAssetLibraryItems,
} from './assetLibraryModel'

const CDN = 'https://cdn.example.com'

function assetRow(input: {
  id: string
  name?: string
  createdAt?: string
  data: Record<string, unknown>
}): ServerAssetDto {
  return {
    id: input.id,
    name: input.name ?? input.id,
    data: input.data,
    createdAt: input.createdAt ?? '2026-12-24T03:00:00.000Z',
    updatedAt: input.createdAt ?? '2026-12-24T03:00:00.000Z',
    userId: 'user-1',
  }
}

function task(input: {
  taskId: string
  updatedAt?: string
  completedAt?: string | null
  prompt?: string | null
  assets?: TaskInboxItemDto['assets']
}): TaskInboxItemDto {
  return {
    taskId: input.taskId,
    vendor: 'muse',
    kind: 'text_to_image',
    status: 'succeeded',
    assetCount: input.assets?.length ?? 0,
    assets: input.assets ?? [],
    prompt: input.prompt ?? null,
    errorMessage: null,
    nodeId: null,
    chapterId: null,
    createdAt: '2026-12-24T02:00:00.000Z',
    updatedAt: input.updatedAt ?? '2026-12-24T02:05:00.000Z',
    completedAt: input.completedAt === undefined ? '2026-12-24T02:05:00.000Z' : input.completedAt,
    notificationId: null,
    readAt: null,
  }
}

describe('mergeAssetLibraryItems', () => {
  it('merges historical loopback media across ports and restores local thumbnails', () => {
    const current = 'http://localhost:41010'
    const url = current + '/assets/muse/clip.mp4'
    const saved = assetRow({ id: 'clip', data: { kind: 'generation', type: 'video', url } })
    const historical = task({ taskId: 'prior', assets: [{
      type: 'video', url: 'http://localhost:41000/assets/muse/clip.mp4',
      thumbnailUrl: 'http://127.0.0.1:8788/assets/local/gen/thumb.jpg?w=320',
    }] })
    expect(mergeAssetLibraryItems([saved], [historical], current)).toMatchObject([
      { url, thumbnailUrl: current + '/assets/local/gen/thumb.jpg?w=320', taskId: 'prior' },
    ])
    expect(mergeAssetLibraryItems([saved], [historical], CDN)).toHaveLength(2)
  })

  it('preserves remote media and unrelated loopback URLs', () => {
    for (const url of [CDN + '/assets/muse/clip.mp4', 'http://localhost:41000/sample.png']) {
      const item = task({ taskId: 'prior', assets: [{ type: 'image', url }] })
      expect(mergeAssetLibraryItems([], [item], 'http://localhost:41010')[0].url).toBe(url)
    }
  })

  it('collects uploads and generated media, newest first', () => {
    const items = mergeAssetLibraryItems(
      [
        assetRow({ id: 'a-ref', name: '首页参考图-clipboard.png', createdAt: '2026-12-24T04:00:00.000Z', data: { kind: 'upload', type: 'image', url: `${CDN}/ref.png` } }),
        assetRow({ id: 'a-video', createdAt: '2026-12-24T01:00:00.000Z', data: { kind: 'upload', type: 'video', url: `${CDN}/clip.mp4`, thumbnailUrl: `${CDN}/clip.jpg` } }),
      ],
      [task({ taskId: 'task-1', prompt: '一只在窗边打盹的猫', assets: [{ type: 'image', url: `${CDN}/cat.png`, assetName: 'Image | cat' }] })],
    )

    expect(items.map((item) => [item.id, item.kind, item.source, item.url, item.title, item.prompt, item.taskId])).toEqual([
      ['asset:a-ref', 'image', 'upload', `${CDN}/ref.png`, '首页参考图-clipboard.png', '', null],
      ['task:task-1:0', 'image', 'generation', `${CDN}/cat.png`, 'Image | cat', '一只在窗边打盹的猫', 'task-1'],
      ['asset:a-video', 'video', 'upload', `${CDN}/clip.mp4`, 'a-video', '', null],
    ])
    expect(items[2]?.thumbnailUrl).toBe(`${CDN}/clip.jpg`)
  })

  it('merges the same media when it is both a task result and a hosted asset', () => {
    const items = mergeAssetLibraryItems(
      [assetRow({ id: 'a-gen', name: 'Image | cat', createdAt: '2026-12-24T03:00:00.000Z', data: { kind: 'generation', type: 'image', url: `${CDN}/cat.png`, prompt: '一只在窗边打盹的猫', taskId: 'task-1' } })],
      [task({ taskId: 'task-1', prompt: '一只在窗边打盹的猫', assets: [{ type: 'image', url: `${CDN}/cat.png` }] })],
    )

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ source: 'generation', title: 'Image | cat', taskId: 'task-1' })
  })

  it('leaves out canvas resources, audio and unusable addresses', () => {
    const items = mergeAssetLibraryItems(
      [
        assetRow({ id: 'a-character', data: { kind: 'character', type: 'image', url: `${CDN}/face.png` } }),
        assetRow({ id: 'a-audio', data: { kind: 'upload', type: 'audio', url: `${CDN}/voice.mp3` } }),
        assetRow({ id: 'a-blob', data: { kind: 'upload', type: 'image', url: 'blob:https://example.com/1' } }),
        assetRow({ id: 'a-text', data: { kind: 'text' } }),
      ],
      [task({ taskId: 'task-2', assets: [{ type: 'audio', url: `${CDN}/voice.mp3` }, { type: 'video', url: 'javascript:alert(1)' }] })],
    )

    expect(items).toEqual([])
  })
})

describe('filterAssetLibraryItems', () => {
  const items = mergeAssetLibraryItems(
    [
      assetRow({ id: 'a-ref', name: '剪贴板图片', data: { kind: 'upload', type: 'image', url: `${CDN}/ref.png` } }),
      assetRow({ id: 'a-clip', name: '上传的视频', data: { kind: 'upload', type: 'video', url: `${CDN}/clip.mp4` } }),
    ],
    [
      task({ taskId: 'task-1', prompt: 'Cyberpunk 巷口', assets: [{ type: 'image', url: `${CDN}/a.png` }, { type: 'video', url: `${CDN}/b.mp4` }] }),
    ],
  )
  const urls = (filter: Parameters<typeof filterAssetLibraryItems>[1], keyword = '') =>
    filterAssetLibraryItems(items, filter, keyword).map((item) => item.url)

  it('switches between every asset class', () => {
    expect(urls('all')).toEqual([`${CDN}/ref.png`, `${CDN}/clip.mp4`, `${CDN}/a.png`, `${CDN}/b.mp4`])
    expect(urls('image')).toEqual([`${CDN}/ref.png`, `${CDN}/a.png`])
    expect(urls('video')).toEqual([`${CDN}/clip.mp4`, `${CDN}/b.mp4`])
    // 「上传参考图」只收用户上传的图片，不含上传的视频。
    expect(urls('upload')).toEqual([`${CDN}/ref.png`])
  })

  it('matches keywords against the prompt and the name, ignoring case and spacing', () => {
    expect(urls('all', '  cyberPUNK ')).toEqual([`${CDN}/a.png`, `${CDN}/b.mp4`])
    expect(urls('all', '剪贴板')).toEqual([`${CDN}/ref.png`])
    expect(urls('image', '没有这个词')).toEqual([])
  })
})

describe('asset hand-off prompts', () => {
  it('labels uploads and generated media', () => {
    expect(assetLibraryTag({ kind: 'image', source: 'upload' })).toBe('参考图')
    expect(assetLibraryTag({ kind: 'video', source: 'upload' })).toBe('上传视频')
    expect(assetLibraryTag({ kind: 'image', source: 'generation' })).toBe('图片')
    expect(assetLibraryTag({ kind: 'video', source: 'generation' })).toBe('视频')
  })

  it('brings an image as a reference and a video as a link inside the prompt', () => {
    expect(buildBroughtPrompt({ kind: 'image', prompt: '赛博朋克巷口', url: `${CDN}/a.png` })).toBe('赛博朋克巷口')
    expect(buildBroughtPrompt({ kind: 'video', prompt: '', url: `${CDN}/b.mp4` })).toBe(`参考视频：${CDN}/b.mp4`)
    expect(buildBroughtPrompt({ kind: 'video', prompt: '雨夜推镜', url: `${CDN}/b.mp4` })).toBe(`雨夜推镜\n\n参考视频：${CDN}/b.mp4`)
  })

  it('gives the canvas agent a prompt even when the asset has none', () => {
    expect(buildCanvasPrompt({ kind: 'image', prompt: '', title: '剪贴板图片', url: `${CDN}/ref.png` })).toBe('请以这张参考图为基础开始创作')
    expect(buildCanvasPrompt({ kind: 'image', prompt: '赛博朋克巷口', title: '', url: `${CDN}/a.png` })).toBe('赛博朋克巷口')
    expect(buildCanvasPrompt({ kind: 'video', prompt: '', title: '', url: `${CDN}/b.mp4` })).toBe(`请基于这段视频继续创作\n\n参考视频：${CDN}/b.mp4`)
  })
})

describe('asset library save actions', () => {
  const imageItem = {
    id: 'task:t1:0',
    kind: 'image' as const,
    source: 'generation' as const,
    url: `${CDN}/face.png`,
    thumbnailUrl: null,
    prompt: '雨夜街头的女侦探',
    title: '',
    createdAt: '2026-12-24T02:05:00.000Z',
    taskId: 't1',
  }
  const videoItem = { ...imageItem, id: 'task:t1:1', kind: 'video' as const, url: `${CDN}/clip.mp4` }

  it('only allows images to be saved as characters or styles', () => {
    expect(canSaveAssetAsCharacter(imageItem)).toBe(true)
    expect(canSaveAssetAsStyle(imageItem)).toBe(true)
    expect(canSaveAssetAsCharacter(videoItem)).toBe(false)
    expect(canSaveAssetAsStyle(videoItem)).toBe(false)
  })

  it('builds character and style payloads with readable fallback names', () => {
    expect(buildAssetCharacterSavePayload(imageItem)).toEqual({
      name: '雨夜街头的女侦探',
      identity_hint: '雨夜街头的女侦探',
      full_body_image_url: `${CDN}/face.png`,
      source_full_body_image_url: `${CDN}/face.png`,
    })
    expect(buildAssetStyleSavePayload({ ...imageItem, title: '冷色胶片' })).toEqual({
      kind: 'style',
      name: '冷色胶片',
      initialData: { imageUrl: `${CDN}/face.png` },
    })
  })
})
