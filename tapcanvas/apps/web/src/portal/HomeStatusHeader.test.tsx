// @vitest-environment jsdom

import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeStatusHeader, summarizeTaskInbox, useHomeInboxCounts } from './HomeStatusHeader'

const mocks = vi.hoisted(() => ({ listTaskInbox: vi.fn() }))

vi.mock('../api/server', () => ({ listTaskInbox: mocks.listTaskInbox }))

function InboxProbe({ enabled }: { enabled: boolean }): JSX.Element {
  const state = useHomeInboxCounts(enabled)
  return <span data-testid="inbox">{JSON.stringify(state)}</span>
}

describe('HomeStatusHeader', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('shows an em dash instead of 0 when a count is unavailable', () => {
    render(<HomeStatusHeader projectCount={null} generatingCount={2} pendingCount={0} />)

    const items = screen.getAllByText('—')
    expect(items).toHaveLength(1)
    expect(items[0].closest('.somnia-status__item')?.textContent).toContain('画布项目')
    expect(screen.getByText('生成中').closest('.somnia-status__item')?.textContent).toContain('2')
    expect(screen.getByText('待确认').closest('.somnia-status__item')?.textContent).toContain('0')
    expect(screen.getByText('待确认').closest('.somnia-status__item')?.classList.contains('is-pending')).toBe(false)
  })

  it('highlights live generation and pending confirmation', () => {
    render(<HomeStatusHeader projectCount={3} generatingCount={1} pendingCount={4} />)

    expect(screen.getByText('生成中').closest('.somnia-status__item')?.classList.contains('is-live')).toBe(true)
    expect(screen.getByText('待确认').closest('.somnia-status__item')?.classList.contains('is-pending')).toBe(true)
    expect(document.querySelector('.somnia-status__pulse')).not.toBeNull()
  })

  it('summarizes queued/running tasks as generating and unread notifications as pending', () => {
    const base = { vendor: 'muse', kind: 'text_to_image', assetCount: 0, assets: [], prompt: null, errorMessage: null, nodeId: null, chapterId: null, createdAt: 'now', updatedAt: 'now', completedAt: null, notificationId: null, readAt: null }
    expect(summarizeTaskInbox({
      unreadCount: 3,
      nextCursor: null,
      items: [
        { ...base, taskId: '1', status: 'queued' },
        { ...base, taskId: '2', status: 'running' },
        { ...base, taskId: '3', status: 'succeeded' },
        { ...base, taskId: '4', status: 'failed' },
      ],
    })).toEqual({ generating: 2, pending: 3 })
  })

  it('stays unavailable until the inbox responds and after a failure', async () => {
    mocks.listTaskInbox.mockResolvedValue({ items: [], nextCursor: null, unreadCount: 0 })
    const view = render(<InboxProbe enabled />)
    expect(view.getByTestId('inbox').textContent).toBe(JSON.stringify({ counts: null, error: '' }))

    await vi.waitFor(() => {
      expect(view.getByTestId('inbox').textContent).toBe(JSON.stringify({ counts: { generating: 0, pending: 0 }, error: '' }))
    })

    cleanup()
    mocks.listTaskInbox.mockRejectedValue(new Error('boom'))
    const failed = render(<InboxProbe enabled />)
    await vi.waitFor(() => {
      expect(failed.getByTestId('inbox').textContent).toContain('任务状态暂时无法加载')
    })
    expect(failed.getByTestId('inbox').textContent).toContain('"counts":null')
  })

  it('does not request the inbox when disabled', () => {
    render(<InboxProbe enabled={false} />)
    expect(mocks.listTaskInbox).not.toHaveBeenCalled()
  })
})
