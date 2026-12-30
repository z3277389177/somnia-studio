// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  return writeText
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
    expect(screen.getByRole('button', { name: '去充值' })).toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: '下载图片' })).toBeInTheDocument()
    expect(screen.getByText('媒体链接限时有效，请尽快下载保存')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '转入画布' }))
    expect(handlers.onOpenInCanvas).toHaveBeenCalledWith(turn)
  })

  it('offers one-click download on the media card next to the canvas hand-off for a generated video', () => {
    const turn = buildTurn({
      content: '',
      assets: [{ type: 'video', title: null, url: VIDEO, thumbnailUrl: null, vendor: null, modelKey: null, taskId: 'task-2' }],
    }, { mode: 'video' })
    const { handlers } = renderThread([turn])

    expect(document.querySelector('.somnia-media video')).toHaveAttribute('src', VIDEO)
    fireEvent.click(screen.getByRole('button', { name: '转入画布' }))
    expect(handlers.onOpenInCanvas).toHaveBeenCalledWith(turn)
    expect(screen.getByRole('button', { name: '下载视频' })).toBeInTheDocument()
    expect(screen.getByText('媒体链接限时有效，请尽快下载保存')).toBeInTheDocument()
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

  it('renders assistant markdown headings, bold text, inline code and a scrollable GFM table', () => {
    const content = [
      '# 一级标题',
      '## 二级标题',
      '### 当前主力模型',
      '#### 备注',
      '',
      '截至 **2026年12月29日**，官方定价最高列为 `gpt-6.3-astra`，*仅供参考*。',
      '',
      '| 模型 | 输入 | 缓存输入 | 输出 | 备注 |',
      '| --- | --- | --- | --- | --- |',
      '| `gpt-6.3-astra` | $8.00 | $0.40 | $40.00 | **主力** |',
      '| `gpt-6.2-sol` | $2.00 | $0.10 | $10.00 | 稳定 |',
    ].join('\n')
    renderThread([buildTurn({ content })])

    expect(screen.getByRole('heading', { level: 1, name: '一级标题' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '二级标题' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: '当前主力模型' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 4, name: '备注' })).toBeInTheDocument()
    expect(screen.getByText('2026年12月29日').tagName).toBe('STRONG')
    expect(screen.getByText('仅供参考').tagName).toBe('EM')

    const assistantContent = document.querySelector('.somnia-assistant__content')
    expect(assistantContent?.textContent).not.toContain('**')
    expect(assistantContent?.textContent).not.toContain('###')
    expect(assistantContent?.textContent).not.toContain('| ---')

    const inlineCodes = Array.from(document.querySelectorAll('.somnia-markdown__inline-code')).map((node) => node.textContent)
    expect(inlineCodes).toContain('gpt-6.3-astra')
    expect(inlineCodes).toContain('gpt-6.2-sol')

    const table = screen.getByRole('table')
    expect(table.closest('.somnia-markdown__table-scroll')).not.toBeNull()
    expect(within(table).getAllByRole('columnheader').map((node) => node.textContent)).toEqual(['模型', '输入', '缓存输入', '输出', '备注'])
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(within(table).getByText('$40.00')).toBeInTheDocument()
    expect(table.querySelector('td strong')?.textContent).toBe('主力')
  })

  it('renders fenced code blocks with a language label and a one-click copy action', async () => {
    const writeText = stubClipboard()
    renderThread([buildTurn({ content: '示例：\n\n```ts\nexport const answer = 42\n```' })])

    const block = document.querySelector('.somnia-code-block')
    expect(block).not.toBeNull()
    expect(screen.getByText('ts')).toHaveClass('somnia-code-block__lang')
    expect(document.querySelector('.somnia-code-block__pre code')?.textContent).toBe('export const answer = 42')

    fireEvent.click(screen.getByRole('button', { name: '复制代码' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('export const answer = 42'))
    expect(screen.getByRole('button', { name: '代码已复制' })).toBeInTheDocument()
  })

  it('renders ordered, unordered and task lists, blockquotes, dividers, links and images', () => {
    const content = [
      '- 无序一',
      '- 无序二',
      '',
      '1. 步骤一',
      '2. 步骤二',
      '',
      '- [x] 已完成',
      '- [ ] 待办',
      '',
      '> 引用内容',
      '',
      '---',
      '',
      '[查看文档](https://example.com/docs)',
      '',
      '![示意图](https://example.com/diagram.png)',
    ].join('\n')
    renderThread([buildTurn({ content })])

    expect(screen.getByText('无序一').closest('ul')).not.toBeNull()
    expect(screen.getByText('步骤一').closest('ol')).not.toBeNull()
    const checkboxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[0].checked).toBe(true)
    expect(checkboxes[1].checked).toBe(false)
    expect(checkboxes[0].closest('ul')).toHaveClass('somnia-markdown__list')
    expect(checkboxes[0].closest('li')).toHaveClass('somnia-markdown__list-item')
    expect(screen.getByText('引用内容').closest('blockquote')).toHaveClass('somnia-markdown__blockquote')
    expect(document.querySelector('hr.somnia-markdown__divider')).not.toBeNull()

    const link = screen.getByRole('link', { name: '查看文档' })
    expect(link).toHaveAttribute('href', 'https://example.com/docs')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getByRole('img', { name: '示意图' })).toHaveClass('somnia-markdown__image')
  })

  it('keeps user messages as literal plain text and copies the raw assistant markdown', async () => {
    const writeText = stubClipboard()
    const raw = '**保留原始星号** 和\n第二行 `原样输出`'
    const base = buildTurn({ content: raw })
    const turn: HomeTurn = { ...base, user: { ...base.user, content: '**用户输入不解析**' } }
    renderThread([turn])

    const bubble = screen.getByText('**用户输入不解析**')
    expect(bubble.closest('.somnia-user__bubble')).not.toBeNull()
    expect(bubble.querySelector('strong')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '复制' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(raw))
  })

  it('stays stable while streaming unclosed bold, table and fenced code markdown', () => {
    const { rerender } = renderThread([buildTurn({
      status: 'pending',
      content: '**正在整理未闭合的加粗',
      statusMessage: '小 T 正在回复…',
    })])
    expect(document.querySelector('.somnia-assistant__content')?.textContent).toContain('**正在整理未闭合的加粗')

    rerender(<HomeThread
      turns={[buildTurn({
        status: 'pending',
        content: '### 流式表格\n\n| 模型 | 价格 |\n| --- | --- |\n| gpt | $8',
        statusMessage: '小 T 正在回复…',
      })]}
      loading={false}
      busy
      onRetry={vi.fn()}
      onEdit={vi.fn()}
      onQuote={vi.fn()}
      onOpenInCanvas={vi.fn()}
    />)
    expect(screen.getByRole('heading', { level: 3, name: '流式表格' })).toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(document.querySelector('.somnia-assistant__content')?.textContent).toContain('$8')

    rerender(<HomeThread
      turns={[buildTurn({
        status: 'pending',
        content: '```ts\nconst streaming = true',
        statusMessage: '小 T 正在回复…',
      })]}
      loading={false}
      busy
      onRetry={vi.fn()}
      onEdit={vi.fn()}
      onQuote={vi.fn()}
      onOpenInCanvas={vi.fn()}
    />)
    expect(document.querySelector('.somnia-code-block__pre')?.textContent).toBe('const streaming = true')

    rerender(<HomeThread
      turns={[buildTurn({ status: 'ready', content: '**完成** 与 `gpt-6.3`' })]}
      loading={false}
      busy={false}
      onRetry={vi.fn()}
      onEdit={vi.fn()}
      onQuote={vi.fn()}
      onOpenInCanvas={vi.fn()}
    />)
    expect(screen.getByText('完成').tagName).toBe('STRONG')
    expect(document.querySelector('.somnia-markdown__inline-code')?.textContent).toBe('gpt-6.3')
  })
})
