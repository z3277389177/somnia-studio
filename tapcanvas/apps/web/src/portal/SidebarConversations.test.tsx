// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  token: null as string | null,
  listHomeChatSessions: vi.fn(),
  renameHomeChatSession: vi.fn(),
  deleteHomeChatSession: vi.fn(),
  onDeleted: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('../api/server', () => ({
  listHomeChatSessions: mocks.listHomeChatSessions,
  renameHomeChatSession: mocks.renameHomeChatSession,
  deleteHomeChatSession: mocks.deleteHomeChatSession,
}))

vi.mock('../auth/store', () => ({
  useAuth: (selector?: (state: { token: string | null }) => unknown) => {
    const state = { token: mocks.token }
    return selector ? selector(state) : state
  },
}))

vi.mock('../ui/toast', () => ({ toast: mocks.toast }))

import { registerHomeComposer, useHomeSessionsStore } from './homeSessionsStore'
import { useHomeGenerationStore } from './homeGenerationStore'
import { SidebarConversations } from './SidebarConversations'

const KEYS = ['home:11111111-1111-4111-8111-111111111111', 'home:22222222-2222-4222-8222-222222222222']
const [FIRST, SECOND] = KEYS

function session(index: 0 | 1, extra: { title?: string | null; updatedAt?: string } = {}) {
  return {
    sessionId: `session-${index + 1}`,
    sessionKey: KEYS[index],
    updatedAt: extra.updatedAt ?? `2026-12-24T0${index}:00:00.000Z`,
    firstUserMessage: `第 ${index + 1} 句话`,
    title: null,
    ...extra,
  }
}

const PLAIN = session(0)
const RENAMED = session(1, { title: '窗边的猫' })

function renderList(props: Partial<React.ComponentProps<typeof SidebarConversations>> = {}) {
  const onOpen = vi.fn()
  const view = render(<SidebarConversations activeKey={null} {...props} onOpen={onOpen} />)
  return { ...view, onOpen }
}

beforeEach(() => {
  mocks.token = 'session'
  mocks.listHomeChatSessions.mockResolvedValue([PLAIN, RENAMED])
  useHomeSessionsStore.setState({ items: [], loading: false, ready: false, error: '', activeKey: null, busy: false, revision: 0 })
  useHomeGenerationStore.setState({ turnsBySession: {} })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  registerHomeComposer(null)
})

describe('SidebarConversations', () => {
  it('lists recent conversations by title, custom names first', async () => {
    renderList()

    const items = await screen.findAllByRole('button', { name: /^第 1 句话|^窗边的猫$/ })
    expect(items.map((item) => item.textContent)).toEqual(['第 1 句话', '窗边的猫'])
    expect(screen.getByRole('region', { name: '最近对话' })).toBeInTheDocument()
  })

  it('opens another conversation when its row is clicked and highlights the open one', async () => {
    const { onOpen } = renderList({ activeKey: FIRST })
    await screen.findByText('第 1 句话')

    fireEvent.click(screen.getByRole('button', { name: '窗边的猫' }))
    expect(onOpen).toHaveBeenCalledWith(SECOND)
    expect(screen.getByRole('button', { name: '第 1 句话' })).toHaveAttribute('aria-current', 'true')
    // 已打开的对话不需要再次打开。
    expect(screen.getByRole('button', { name: '第 1 句话' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '窗边的猫' })).not.toHaveAttribute('aria-current')
  })

  it('renames a conversation in place with an inline input', async () => {
    mocks.renameHomeChatSession.mockImplementation(async (_key: string, title: string) => ({ ...PLAIN, title }))
    renderList()
    await screen.findByText('第 1 句话')
    const loadsAfterMount = mocks.listHomeChatSessions.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: '重命名对话「第 1 句话」' }))
    const input = screen.getByRole('textbox', { name: '会话标题' }) as HTMLInputElement
    fireEvent.change(input, { target: { value: '  灵感采集  ' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await screen.findByText('灵感采集')
    expect(mocks.renameHomeChatSession).toHaveBeenCalledTimes(1)
    expect(mocks.renameHomeChatSession).toHaveBeenCalledWith(FIRST, '灵感采集')
    expect(screen.queryByRole('textbox')).toBeNull()
    // 行内输入框挂载不会重新拉取列表，刚保存的标题不会被旧数据盖掉。
    expect(mocks.listHomeChatSessions.mock.calls.length).toBe(loadsAfterMount)
  })

  it('does not save while an IME composition is confirming a candidate', async () => {
    renderList()
    await screen.findByText('第 1 句话')

    fireEvent.click(screen.getByRole('button', { name: '重命名对话「第 1 句话」' }))
    const input = screen.getByRole('textbox', { name: '会话标题' })
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: '国风' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(mocks.renameHomeChatSession).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: '会话标题' })).toHaveValue('国风')

    fireEvent.compositionEnd(input)
    fireEvent.change(input, { target: { value: '国风短片' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await screen.findByText('国风短片')
    expect(mocks.renameHomeChatSession).toHaveBeenCalledWith(FIRST, '国风短片')
  })

  it('abandons a rename that is cancelled or left blank', async () => {
    renderList()
    await screen.findByText('第 1 句话')

    fireEvent.click(screen.getByRole('button', { name: '重命名对话「第 1 句话」' }))
    let input = screen.getByRole('textbox', { name: '会话标题' })
    fireEvent.change(input, { target: { value: '不会保存' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: '重命名对话「第 1 句话」' }))
    input = screen.getByRole('textbox', { name: '会话标题' })
    fireEvent.change(input, { target: { value: '   ' } })
    fireEvent.blur(input)
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())

    expect(screen.getByText('第 1 句话')).toBeInTheDocument()
    expect(mocks.renameHomeChatSession).not.toHaveBeenCalled()
  })

  it('asks for confirmation before deleting and tells the open page about it', async () => {
    mocks.deleteHomeChatSession.mockResolvedValue(undefined)
    registerHomeComposer({ open: vi.fn(), reset: vi.fn(), onDeleted: mocks.onDeleted })
    renderList()
    await screen.findByText('第 1 句话')

    fireEvent.click(screen.getByRole('button', { name: '删除对话「第 1 句话」' }))
    expect(screen.getByText('删除这段对话？')).toBeInTheDocument()
    expect(mocks.deleteHomeChatSession).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByText('删除这段对话？')).toBeNull())
    expect(mocks.deleteHomeChatSession).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '删除对话「第 1 句话」' }))
    fireEvent.click(screen.getByRole('button', { name: '删除' }))

    await waitFor(() => expect(screen.queryByText('第 1 句话')).toBeNull())
    expect(mocks.deleteHomeChatSession).toHaveBeenCalledWith(FIRST)
    expect(mocks.onDeleted).toHaveBeenCalledWith(FIRST)
    expect(screen.getByText('窗边的猫')).toBeInTheDocument()
  })

  it('keeps the list and the conversation when deleting fails', async () => {
    mocks.deleteHomeChatSession.mockRejectedValue(new Error('网络中断'))
    renderList()
    await screen.findByText('第 1 句话')

    fireEvent.click(screen.getByRole('button', { name: '删除对话「第 1 句话」' }))
    fireEvent.click(screen.getByRole('button', { name: '删除' }))

    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('网络中断', 'error'))
    expect(screen.getByText('第 1 句话')).toBeInTheDocument()
  })

  it('keeps every row usable while another conversation is generating', async () => {
    useHomeGenerationStore.setState({
      turnsBySession: {
        [FIRST]: [{
          turnId: 'turn-1', sessionKey: FIRST, kind: 'video', request: { mode: 'video', prompt: '让画面动起来', referenceUrls: [], modelKey: 'muse-video-2.0' },
          status: 'running', createdAt: Date.now(), content: '', statusMessage: '正在渲染视频…', version: 1,
        }],
      },
    })
    renderList({ activeKey: null })
    await screen.findByText('第 1 句话')

    expect(screen.getByRole('button', { name: '第 1 句话' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '窗边的猫' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '删除对话「窗边的猫」' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '重命名对话「窗边的猫」' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '第 1 句话' }).querySelector('.somnia-sidebar__session-dot')).not.toBeNull()
  })

  it('explains that running tasks keep going when deleting their conversation', async () => {
    useHomeGenerationStore.setState({
      turnsBySession: {
        [FIRST]: [{
          turnId: 'turn-1', sessionKey: FIRST, kind: 'image', request: { mode: 'image', prompt: '一只猫', referenceUrls: [], modelKey: 'muse-image-2.0' },
          status: 'running', createdAt: Date.now(), content: '', statusMessage: '正在绘制', version: 1,
        }],
      },
    })
    renderList()
    await screen.findByText('第 1 句话')

    fireEvent.click(screen.getByRole('button', { name: '删除对话「第 1 句话」' }))
    expect(screen.getByText('删除这段对话？正在生成的任务会继续，成片仍会进入资产库。')).toBeInTheDocument()
  })

  it('shows a short empty note and surfaces load failures', async () => {
    mocks.listHomeChatSessions.mockResolvedValue([])
    const { unmount } = renderList()
    expect(await screen.findByText('暂无对话')).toBeInTheDocument()
    unmount()

    mocks.listHomeChatSessions.mockRejectedValue(new Error('读取最近会话失败'))
    renderList()
    expect(await screen.findByRole('alert')).toHaveTextContent('读取最近会话失败')
  })
})
