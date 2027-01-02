// @vitest-environment jsdom

import React from 'react'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spaReplace } from '../utils/spaNavigate'

vi.mock('../api/server', () => ({
  getBrowserSession: vi.fn(),
}))

vi.mock('./authSessionRefresh', () => ({
  requestSessionRefresh: vi.fn(),
}))

const deepLinkUser = { sub: 'user-1', login: 'user1', name: 'User One' }

/** 与 App 的 RedirectToRoot 同义：回到根路径，再由 RouteEntrypoint 落到 /home 或游客官网。 */
function RedirectToRootProbe(): JSX.Element {
  React.useEffect(() => spaReplace('/'), [])
  return <div>redirected-to-root</div>
}

describe('WorkspaceSessionGate', () => {
  afterEach(() => {
    document.cookie = 'tap_session_present=; Max-Age=0'
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  // store 只在模块求值时读取 Cookie 标记与本地缓存身份，逐用例重建模块实例以还原真实初始态；
  // 工厂 mock 的实例跨 reset 稳定，需手动清空调用记录。导入必须串行：resetModules 后并发导入会让
  // store 内部的动态导入悬置。
  async function setup() {
    vi.resetModules()
    const { WorkspaceSessionGate } = await import('./WorkspaceSessionGate')
    const { useAuth } = await import('./store')
    const { getBrowserSession } = await import('../api/server')
    const { requestSessionRefresh } = await import('./authSessionRefresh')
    vi.mocked(getBrowserSession).mockReset()
    vi.mocked(requestSessionRefresh).mockReset()
    const renderGate = () => render(
      <WorkspaceSessionGate signedOut={<RedirectToRootProbe />}>
        <div>canvas-ready</div>
      </WorkspaceSessionGate>,
    )
    return {
      renderGate,
      useAuth,
      getBrowserSession: vi.mocked(getBrowserSession),
      requestSessionRefresh: vi.mocked(requestSessionRefresh),
    }
  }

  it('hydrates the cookie session and keeps the /studio?projectId deep link when only tap_user was cleared', async () => {
    document.cookie = 'tap_session_present=1'
    const { renderGate, useAuth, getBrowserSession } = await setup()
    getBrowserSession.mockResolvedValue({ authenticated: true, user: deepLinkUser })
    window.history.replaceState({}, '', '/studio?projectId=proj-1')

    renderGate()

    expect(screen.getByText('加载中…')).toBeInTheDocument()
    expect(window.location.pathname + window.location.search).toBe('/studio?projectId=proj-1')

    expect(await screen.findByText('canvas-ready')).toBeInTheDocument()
    expect(window.location.pathname + window.location.search).toBe('/studio?projectId=proj-1')
    expect(screen.queryByText('redirected-to-root')).toBeNull()
    expect(getBrowserSession).toHaveBeenCalledTimes(1)
    expect(useAuth.getState().user).toEqual(deepLinkUser)
  })

  it.each([
    ['without any session cookie', ''],
    ['with a stale session cookie', 'tap_session_present=1'],
  ])('falls back to the home route once hydration confirms signed out (%s)', async (_label, cookie) => {
    if (cookie) document.cookie = cookie
    const { renderGate, useAuth, getBrowserSession, requestSessionRefresh } = await setup()
    getBrowserSession.mockRejectedValue(new Error('session failed: 401'))
    requestSessionRefresh.mockResolvedValue('unauthorized')
    window.history.replaceState({}, '', '/studio?projectId=proj-1')

    renderGate()

    expect(await screen.findByText('redirected-to-root')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
    expect(screen.queryByText('canvas-ready')).toBeNull()
    expect(getBrowserSession).toHaveBeenCalledTimes(1)
    expect(useAuth.getState().user).toBeNull()
  })

  it('renders immediately without an extra hydration when the identity is cached', async () => {
    document.cookie = 'tap_session_present=1'
    window.localStorage.setItem('tap_user', JSON.stringify(deepLinkUser))
    const { renderGate, getBrowserSession } = await setup()

    renderGate()

    expect(screen.getByText('canvas-ready')).toBeInTheDocument()
    expect(screen.queryByText('加载中…')).toBeNull()
    expect(getBrowserSession).not.toHaveBeenCalled()
  })
})
