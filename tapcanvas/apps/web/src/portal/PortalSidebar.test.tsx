// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  token: null as string | null,
  requestAccountCenter: vi.fn(),
}))

vi.mock('../auth/store', () => ({
  useAuth: (selector: (state: { token: string | null }) => unknown) => selector({ token: mocks.token }),
}))
vi.mock('./SidebarConversations', () => ({ SidebarConversations: () => null }))
vi.mock('./accountCenterBridge', () => ({ requestAccountCenter: mocks.requestAccountCenter }))
vi.mock('./homeSessionsStore', () => ({
  useHomeSessionsStore: (selector: (state: { activeKey: string; busy: boolean }) => unknown) => selector({ activeKey: '', busy: false }),
}))
vi.mock('./portalRouteModules', () => ({ preloadPortalRoute: vi.fn() }))
vi.mock('../utils/spaNavigate', () => ({ spaNavigate: vi.fn() }))

import { PortalSidebar } from './PortalSidebar'

describe('PortalSidebar footer', () => {
  beforeEach(() => {
    mocks.token = null
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('opens the login layer from the rewards entry when signed out', () => {
    const onRequestLogin = vi.fn()
    const { container } = render(<PortalSidebar active="home" onRequestLogin={onRequestLogin} />)

    expect(screen.queryByText('更新日志')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /领积分/ }))

    expect(onRequestLogin).toHaveBeenCalledTimes(1)
    expect(mocks.requestAccountCenter).not.toHaveBeenCalled()
    expect(screen.queryByText('登录 / 注册')).toBeNull()
    expect(container.querySelectorAll('.somnia-sidebar__footer button')).toHaveLength(1)
  })

  it('shows navigation labels in the mobile drawer even after collapsing on desktop', () => {
    const { rerender } = render(<PortalSidebar active="home" onRequestLogin={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '收起侧边栏' }))
    expect(screen.queryByText('技能与模板')).toBeNull()
    rerender(<PortalSidebar active="home" mobileOpen onRequestLogin={vi.fn()} />)
    expect(screen.getByText('技能与模板')).toBeTruthy()
    expect(screen.getByText('提示词灵感')).toBeTruthy()
    localStorage.removeItem('somnia.portal.sidebar.collapsed')
  })

  it('no longer lists the retired voice library in the navigation', () => {
    render(<PortalSidebar active="home" mobileOpen onRequestLogin={vi.fn()} />)

    expect(screen.queryByText('音色库')).toBeNull()
    expect(screen.getByText('角色与世界')).toBeTruthy()
    expect(screen.getByText('创作记忆')).toBeTruthy()
  })

  it('keeps only the rewards entry when signed in, and sends the entry to the rewards page', () => {
    mocks.token = 'cookie-session'
    const onRequestLogin = vi.fn()
    const onCloseMobile = vi.fn()
    const { container } = render(<PortalSidebar active="home" onRequestLogin={onRequestLogin} onCloseMobile={onCloseMobile} />)

    expect(container.querySelectorAll('.somnia-sidebar__footer button')).toHaveLength(1)
    expect(screen.getByText('签到·邀请')).toBeTruthy()
    expect(screen.queryByText('更新日志')).toBeNull()
    expect(container.querySelector('.somnia-sidebar__account-trigger')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /领积分/ }))

    expect(mocks.requestAccountCenter).toHaveBeenCalledWith('rewards')
    expect(onCloseMobile).toHaveBeenCalledTimes(1)
    expect(onRequestLogin).not.toHaveBeenCalled()
  })
})
