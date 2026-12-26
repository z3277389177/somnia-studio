// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HomeTurn } from './homeConversation'
import { HomeThread } from './HomeThread'

const REF = 'http://127.0.0.1:8788/assets/local/uploads/user/u/20261223/ref.png'
const IMAGE = 'http://127.0.0.1:8788/assets/local/gen/images/u/20261223/out.png'
const VIDEO = 'http://127.0.0.1:8788/assets/local/gen/videos/u/20261224/clip.mp4'

function buildTurn(overrides: Partial<HomeTurn['assistant']> = {}, request: Partial<HomeTurn['request']> = {}): HomeTurn {
  return {
    id: 'turn-1',
    user: { id: 'turn-1-user', content: '参考这张图写一句提示词', referenceUrls: request.referenceUrls ?? [REF] },
    assistant: {
      id: 'turn-1-assistant',
      status: 'ready',
      content: '收到。',
      statusMessage: '',
      assets: [],
      detail: [],
      retryable: true,
      ...overrides,
    },
    request: { mode: 'chat', prompt: '参考这张图写一句提示词', referenceUrls: [REF], modelKey: 'muse-spark', ...request },
  }
}

function renderThread(turns: readonly HomeTurn[]) {
  const handlers = { onRetry: vi.fn(), onEdit: vi.fn(), onQuote: vi.fn(), onOpenInCanvas: vi.fn() }
  const view = render(<HomeThread turns={turns} loading={false} busy={false} {...handlers} />)
  return { ...view, handlers }
}

afterEach(cleanup)

describe('HomeThread', () => {
  it('shows the question as a right-aligned bubble with its reference thumbnails and the reply as an open 小 T block', () => {
    renderThread([buildTurn({ detail: [{ label: '模型', value: 'muse-spark' }, { label: '耗时', value: '1.8 s' }] })])

    const bubble = screen.getByText('参考这张图写一句提示词')
    expect(bubble.closest('.somnia-user')).not.toBeNull()
    expect(bubble.closest('.somnia-user')?.querySelector('img')).toHaveAttribute('src', REF)
    expect(screen.getByText('小 T').closest('.somnia-assistant')).not.toBeNull()
    expect(screen.getByText('收到。')).not.toBeNull()

    expect(screen.getByRole('button', { name: '编辑后重发' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '引用' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '复制' })).toBeInTheDocument()
    expect(screen.queryByText('模型')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '查看技术详情' }))
    expect(screen.getByText('muse-spark')).toBeInTheDocument()
    expect(screen.getByText('1.8 s')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '收起技术详情' })).toBeInTheDocument()
  })

  it('hides the technical details entry when the restored history has no data', () => {
    renderThread([buildTurn()])

    expect(screen.queryByRole('button', { name: '查看技术详情' })).toBeNull()
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('renders a failure as a retryable 小 T notice instead of an inline form error', () => {
    const { handlers } = renderThread([buildTurn({
      status: 'failed',
      content: '积分不足，无法调用三方生成，请联系管理员分配额度',
      detail: [{ label: '模型', value: 'muse-spark' }, { label: '状态', value: '失败（HTTP 402）' }],
    })])

    const notice = screen.getByText('积分不足，无法调用三方生成，请联系管理员分配额度')
    expect(notice.closest('.somnia-assistant')).toHaveClass('is-failed')
    expect(screen.queryByRole('button', { name: '复制' })).toBeNull()
    expect(screen.queryByRole('button', { name: '引用' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(handlers.onRetry).toHaveBeenCalledWith('turn-1')

    fireEvent.click(screen.getByRole('button', { name: '编辑后重发' }))
    expect(handlers.onEdit).toHaveBeenCalledWith('turn-1')
  })

  it('does not offer retry when the generation task is still running in the background', () => {
    renderThread([buildTurn({ status: 'failed', retryable: false, content: '生成耗时较长，任务仍在后台执行，可在生成记录中查看。' }, { mode: 'image' })])

    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('shows a soft loading state while a reply or a generation is pending', () => {
    const { rerender } = renderThread([])
    rerender(<HomeThread turns={[buildTurn({ status: 'pending', content: '', statusMessage: '小 T 正在回复…' })]} loading={false} busy onRetry={vi.fn()} onEdit={vi.fn()} onQuote={vi.fn()} onOpenInCanvas={vi.fn()} />)

    expect(screen.getByRole('status').textContent).toContain('小 T 正在回复…')
    expect(document.querySelector('.somnia-skeleton')).toBeNull()

    rerender(<HomeThread turns={[buildTurn({ status: 'pending', content: '', statusMessage: '正在绘制图像…' }, { mode: 'image' })]} loading={false} busy onRetry={vi.fn()} onEdit={vi.fn()} onQuote={vi.fn()} onOpenInCanvas={vi.fn()} />)

    expect(screen.getByText('正在绘制图像…')).toBeInTheDocument()
    expect(document.querySelector('.somnia-skeleton')).not.toBeNull()
    expect(screen.queryByRole('button', { name: '编辑后重发' })).toBeNull()
  })

  it('shows the queue position with edit and cancel actions for a queued turn', () => {
    const { handlers } = renderThread([buildTurn({
      status: 'queued',
      content: '',
      queuePosition: 2,
      statusMessage: '',
    })])

    expect(screen.getByText('排队中 · 第 2 位')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '编辑排队消息' }))
    expect(handlers.onEdit).toHaveBeenCalledWith('turn-1')
  })

  it('shows the elapsed wait timer after 3 seconds for a pending turn', () => {
    renderThread([buildTurn({
      status: 'pending',
      content: '',
      statusMessage: '小 T 正在思考…',
      startedAt: Date.now() - 5_000,
    })])

    expect(screen.getByRole('status').textContent).toMatch(/已等待 [45] 秒/)
  })

  it('presents generated media as a card with the canvas hand-off', () => {
    const turn = buildTurn({ content: '', assets: [{
      type: 'image', title: null, url: IMAGE, thumbnailUrl: null, vendor: null, modelKey: null, taskId: 'task-1',
    }] }, { mode: 'image' })
    const { handlers } = renderThread([turn])

    expect(document.querySelector('.somnia-media img')).toHaveAttribute('src', IMAGE)
    expect(screen.queryByRole('button', { name: '引用' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '转入画布' }))
    expect(handlers.onOpenInCanvas).toHaveBeenCalledWith(turn)
  })

  it('offers the canvas hand-off next to the download for a generated video', () => {
    const turn = buildTurn({
      content: '',
      assets: [{ type: 'video', title: null, url: VIDEO, thumbnailUrl: null, vendor: null, modelKey: null, taskId: 'task-2' }],
    }, { mode: 'video' })
    const { handlers } = renderThread([turn])

    expect(document.querySelector('.somnia-media video')).toHaveAttribute('src', VIDEO)
    fireEvent.click(screen.getByRole('button', { name: '转入画布' }))
    expect(handlers.onOpenInCanvas).toHaveBeenCalledWith(turn)
    expect(screen.getByRole('link', { name: '下载视频' })).toHaveAttribute('href', VIDEO)
  })

  it('keeps the canvas hand-off on a generation restored from history', () => {
    renderThread([buildTurn({
      status: 'ready',
      content: '',
      retryable: false,
      assets: [{ type: 'image', title: null, url: IMAGE, thumbnailUrl: null, vendor: null, modelKey: 'muse-image-2.0', taskId: 'task-1' }],
      detail: [{ label: '模型', value: 'muse-image-2.0' }, { label: '任务 ID', value: 'task-1' }],
    }, { mode: 'image' })])

    expect(screen.getByRole('button', { name: '转入画布' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '查看技术详情' }))
    expect(screen.getByText('task-1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })
})
