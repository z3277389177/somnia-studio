// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatSyncAlertBar } from './ChatSyncAlertBar'

afterEach(() => cleanup())

describe('ChatSyncAlertBar resume diagnostics', () => {
  it('explains a stopped recovery and offers a retry action', async () => {
    const refresh = vi.fn()
    render(
      <ChatSyncAlertBar
        sessionKey="session_1"
        turnStatusError={null}
        resumeError={new Error('目标挂起回合已经变化，未启动续跑。')}
        turnStateUncertain={false}
        onRefreshTurnStatus={refresh}
      />,
    )

    expect(screen.getByText('已停止恢复')).toBeTruthy()
    expect(screen.getByText('会话作用域已变化，点击重试')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重新同步状态' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  })
})
