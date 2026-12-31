// @vitest-environment jsdom

import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerAssetDto, TaskInboxItemDto } from '../api/server'

const mocks = vi.hoisted(() => ({
  token: null as string | null,
  listServerAssets: vi.fn(),
  listTaskInbox: vi.fn(),
  apiFetch: vi.fn(),
  createMaterialAsset: vi.fn(),
  spaNavigate: vi.fn(),
  downloadUrl: vi.fn(),
  openCanvas: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('../api/server', () => ({
  API_BASE: 'http://api.test',
  apiFetch: mocks.apiFetch,
  withAuth: (init?: RequestInit) => init ?? {},
  throwApiError: async (response: Response, fallback: string): Promise<never> => {
    let message = fallback
    try {
      const body = await response.json() as { error?: string }
      if (body?.error) message = body.error
    } catch {
      // ignore
    }
    throw new Error(message)
  },
  createMaterialAsset: mocks.createMaterialAsset,
  listServerAssets: mocks.listServerAssets,
  listTaskInbox: mocks.listTaskInbox,
}))

vi.mock('../auth/store', () => ({
  useAuth: (selector?: (state: { token: string | null }) => unknown) => {
    const state = { token: mocks.token }
    return selector ? selector(state) : state
  },
}))

vi.mock('../utils/spaNavigate', () => ({ spaNavigate: mocks.spaNavigate }))
vi.mock('../utils/download', () => ({ downloadUrl: mocks.downloadUrl }))
vi.mock('../ui/toast', () => ({ toast: mocks.toast }))
vi.mock('./useOpenCanvas', () => ({ useOpenCanvas: () => ({ creating: false, openCanvas: mocks.openCanvas }) }))
vi.mock('./PortalHeader', () => ({ PortalHeader: () => <header data-testid="portal-header" /> }))
vi.mock('../auth/LoginModal', () => ({ LoginModal: ({ opened }: { opened: boolean }) => (opened ? <div role="dialog">登录层</div> : null) }))

import { clearHomeComposerSeed, peekHomeComposerSeed } from './homeSessionsStore'
import AssetLibraryPage from './AssetLibraryPage'

const CDN = 'https://cdn.example.com'
const uploads: ServerAssetDto[] = [{
  id: 'a-ref',
  name: '首页参考图-clipboard.png',
  data: { kind: 'upload', type: 'image', url: `${CDN}/ref.png` },
  createdAt: '2026-12-24T04:00:00.000Z',
  updatedAt: '2026-12-24T04:00:00.000Z',
  userId: 'user-1',
}]
const generations: TaskInboxItemDto[] = [{
  taskId: 'task-1',
  vendor: 'muse',
  kind: 'text_to_video',
  status: 'succeeded',
  assetCount: 1,
  assets: [{ type: 'video', url: `${CDN}/clip.mp4`, thumbnailUrl: `${CDN}/clip.jpg`, assetName: 'Video | rain' }],
  prompt: '雨夜赛博朋克巷口',
  errorMessage: null,
  nodeId: null,
  chapterId: null,
  createdAt: '2026-12-24T02:00:00.000Z',
  updatedAt: '2026-12-24T02:05:00.000Z',
  completedAt: '2026-12-24T02:05:00.000Z',
  notificationId: null,
  readAt: null,
}]

function renderPage() {
  return render(<AssetLibraryPage />)
}

beforeEach(() => {
  mocks.token = 'session'
  mocks.listServerAssets.mockResolvedValue({ items: uploads, cursor: null })
  mocks.listTaskInbox.mockResolvedValue({ items: generations, nextCursor: null, unreadCount: 0 })
  mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ character: { id: 'c-1' } }) })
  mocks.createMaterialAsset.mockResolvedValue({ asset: { id: 'm-1' }, version: { id: 'v-1' } })
  mocks.downloadUrl.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  clearHomeComposerSeed()
})

describe('AssetLibraryPage', () => {
  it('asks guests to sign in instead of loading anything', () => {
    mocks.token = null
    renderPage()

    expect(screen.getByText('登录后查看你的图片与视频')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('登录层')
    expect(mocks.listServerAssets).not.toHaveBeenCalled()
    expect(mocks.listTaskInbox).not.toHaveBeenCalled()
  })

  it('shows uploads and generated media as cards with filters and search', async () => {
    renderPage()

    const reference = await screen.findByRole('img', { name: '首页参考图-clipboard.png' })
    expect(reference).toHaveAttribute('src', `${CDN}/ref.png`)
    expect(screen.getByText('参考图')).toBeInTheDocument()
    expect(document.querySelector('.asset-card--video video')).toHaveAttribute('src', `${CDN}/clip.mp4`)
    expect(screen.getByText('视频', { selector: '.asset-card__tag' })).toBeInTheDocument()
    expect(screen.getByText('雨夜赛博朋克巷口')).toBeInTheDocument()
    expect(mocks.listServerAssets).toHaveBeenCalledWith({ limit: 60, cursor: undefined })
    expect(mocks.listTaskInbox).toHaveBeenCalledWith(expect.objectContaining({ limit: 100 }))
    // 资产接口只要返回了行就会带游标；一页没取满就说明已经到底，不再显示「加载更多」。
    expect(screen.queryByRole('button', { name: '加载更多' })).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: '视频' }))
    expect(screen.queryByRole('img', { name: '首页参考图-clipboard.png' })).toBeNull()
    expect(screen.getByText('雨夜赛博朋克巷口', { selector: '.asset-card__prompt' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: '上传参考图' }))
    expect(screen.getByRole('img', { name: '首页参考图-clipboard.png' })).toBeInTheDocument()
    expect(screen.queryByText('雨夜赛博朋克巷口', { selector: '.asset-card__prompt' })).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: '全部' }))
    fireEvent.change(screen.getByRole('textbox', { name: '搜索资产' }), { target: { value: '雨夜' } })
    expect(screen.queryByRole('img', { name: '首页参考图-clipboard.png' })).toBeNull()
    expect(screen.getByRole('button', { name: '播放雨夜赛博朋克巷口' })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox', { name: '搜索资产' }), { target: { value: '不存在的词' } })
    expect(screen.getByText('没有匹配的素材')).toBeInTheDocument()
  })

  it('offers an empty state that leads back to the conversation', async () => {
    mocks.listServerAssets.mockResolvedValue({ items: [], cursor: null })
    mocks.listTaskInbox.mockResolvedValue({ items: [], nextCursor: null, unreadCount: 0 })
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '去创作对话' }))
    expect(mocks.spaNavigate).toHaveBeenCalledWith('/home')
  })

  it('brings an asset into a new conversation and sends it to a new canvas', async () => {
    renderPage()
    await screen.findByRole('img', { name: '首页参考图-clipboard.png' })

    fireEvent.click(screen.getByRole('button', { name: '带进新对话：首页参考图-clipboard.png' }))
    expect(peekHomeComposerSeed()).toEqual({ prompt: '', referenceUrls: [`${CDN}/ref.png`] })
    expect(mocks.spaNavigate).toHaveBeenLastCalledWith('/home')

    fireEvent.click(screen.getByRole('button', { name: '转入画布：雨夜赛博朋克巷口' }))
    expect(mocks.openCanvas).toHaveBeenCalledWith(`雨夜赛博朋克巷口\n\n参考视频：${CDN}/clip.mp4`, [], { name: '雨夜赛博朋克巷口' })
  })

  it('saves an image asset as a character or a style and hides both actions for videos', async () => {
    renderPage()
    await screen.findByRole('img', { name: '首页参考图-clipboard.png' })

    fireEvent.click(screen.getByRole('button', { name: '存为角色：首页参考图-clipboard.png' }))
    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledWith(
      'http://api.test/assets/character-library/characters',
      expect.objectContaining({ method: 'POST' }),
    ))
    const [, requestInit] = mocks.apiFetch.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(String(requestInit.body))).toEqual({
      name: '首页参考图-clipboard.png',
      identity_hint: '首页参考图-clipboard.png',
      full_body_image_url: `${CDN}/ref.png`,
      source_full_body_image_url: `${CDN}/ref.png`,
    })
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('已存为角色「首页参考图-clipboard.png」', 'success'))

    fireEvent.click(screen.getByRole('button', { name: '存为风格：首页参考图-clipboard.png' }))
    await waitFor(() => expect(mocks.createMaterialAsset).toHaveBeenCalledWith({
      kind: 'style',
      name: '首页参考图-clipboard.png',
      initialData: { imageUrl: `${CDN}/ref.png` },
    }))
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('已存为风格「首页参考图-clipboard.png」', 'success'))

    expect(screen.queryByRole('button', { name: /存为角色：雨夜/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /存为风格：雨夜/ })).toBeNull()
  })

  it('reports save failures without breaking the asset list', async () => {
    mocks.createMaterialAsset.mockRejectedValue(new Error('风格库暂时不可用'))
    renderPage()
    await screen.findByRole('img', { name: '首页参考图-clipboard.png' })

    fireEvent.click(screen.getByRole('button', { name: '存为风格：首页参考图-clipboard.png' }))
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('风格库暂时不可用', 'error'))
    expect(screen.getByRole('img', { name: '首页参考图-clipboard.png' })).toBeInTheDocument()
  })

  it('previews media in a lightbox with the same actions and closes on Escape', async () => {
    renderPage()
    await screen.findByRole('img', { name: '首页参考图-clipboard.png' })

    fireEvent.click(screen.getByRole('button', { name: '预览首页参考图-clipboard.png' }))
    const dialog = screen.getByRole('dialog', { name: '素材预览' })
    expect(dialog.querySelector('img')).toHaveAttribute('src', `${CDN}/ref.png`)

    fireEvent.click(screen.getByRole('button', { name: '下载' }))
    expect(mocks.downloadUrl).toHaveBeenCalledWith({ url: `${CDN}/ref.png` })

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '素材预览' })).toBeNull())
  })

  it('reloads on request and keeps showing the assets when a reload fails', async () => {
    renderPage()
    await screen.findByRole('img', { name: '首页参考图-clipboard.png' })

    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    await waitFor(() => expect(mocks.listServerAssets).toHaveBeenCalledTimes(2))

    mocks.listServerAssets.mockRejectedValue(new Error('资产库暂时不可用'))
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('资产库暂时不可用')
    expect(screen.getByRole('img', { name: '首页参考图-clipboard.png' })).toBeInTheDocument()
  })

  it('pages further only while a source returned a full page', async () => {
    const fullPage = Array.from({ length: 60 }, (_, index): ServerAssetDto => ({
      ...uploads[0],
      id: `a-${index}`,
      name: `ref-${index}.png`,
      data: { kind: 'upload', type: 'image', url: `${CDN}/ref-${index}.png` },
    }))
    mocks.listServerAssets.mockResolvedValueOnce({ items: fullPage, cursor: '2026-12-23T00:00:00.000Z' })
    renderPage()
    await screen.findByRole('img', { name: 'ref-0.png' })

    fireEvent.click(screen.getByRole('button', { name: '加载更多' }))
    await waitFor(() => expect(mocks.listServerAssets).toHaveBeenLastCalledWith({ limit: 60, cursor: '2026-12-23T00:00:00.000Z' }))
    // 第二页没取满，说明已经到底。
    expect(await screen.findByRole('img', { name: '首页参考图-clipboard.png' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '加载更多' })).toBeNull()
  })

  it('shows a retry when the library cannot be read at all', async () => {
    mocks.listServerAssets.mockRejectedValue(new Error('资产库暂时不可用'))
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('资产库暂时不可用')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(mocks.listServerAssets).toHaveBeenCalledTimes(2))
  })

  it('falls back from a broken thumbnail to the original and finally to a placeholder', async () => {
    mocks.listServerAssets.mockResolvedValue({
      items: [{
        ...uploads[0],
        id: 'a-gen',
        name: '失效缩略图.png',
        data: { kind: 'generation', type: 'image', url: `${CDN}/gen.png`, thumbnailUrl: `${CDN}/gen-thumb.jpg` },
      }],
      cursor: null,
    })
    renderPage()

    const image = await screen.findByRole('img', { name: '失效缩略图.png' })
    expect(image).toHaveAttribute('src', `${CDN}/gen-thumb.jpg`)

    fireEvent.error(image)
    expect(image).toHaveAttribute('src', `${CDN}/gen.png`)

    fireEvent.error(image)
    expect(image).toHaveAttribute('src', expect.stringMatching(/^data:image\/svg\+xml/))
    expect(image).toHaveAttribute('alt', '失效缩略图.png')
  })

  it('lets the video render its own first frame when the poster is missing', async () => {
    // jsdom 不会真的请求图片：换成由测试触发 onerror 的替身，模拟封面 404。
    const realImage = globalThis.Image
    const probes: Array<{ onerror: null | (() => void); src: string }> = []
    globalThis.Image = class {
      onerror: null | (() => void) = null
      src = ''
      constructor() { probes.push(this) }
    } as unknown as typeof Image
    try {
      renderPage()
      expect(await screen.findByText('视频', { selector: '.asset-card__tag' })).toBeInTheDocument()
      const video = document.querySelector('.asset-card--video video')
      expect(video).toHaveAttribute('poster', `${CDN}/clip.jpg`)
      expect(video).toHaveAttribute('preload', 'none')
      expect(probes).toHaveLength(1)

      act(() => { probes[0].onerror?.() })
      expect(document.querySelector('.asset-card--video video')).not.toHaveAttribute('poster')
      expect(document.querySelector('.asset-card--video video')).toHaveAttribute('preload', 'metadata')
    } finally {
      globalThis.Image = realImage
    }
  })
})
