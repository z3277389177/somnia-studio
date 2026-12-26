// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  token: null as string | null,
  getAuthProviders: vi.fn(),
  accountMenu: vi.fn(),
}))

vi.mock('../api/server', () => ({ getAuthProviders: mocks.getAuthProviders }))
vi.mock('../auth/store', () => ({
  useAuth: (selector: (state: { token: string | null }) => unknown) => selector({ token: mocks.token }),
}))
vi.mock('./PortalAccountRuntime', () => ({
  default: (props: Record<string, unknown>) => {
    mocks.accountMenu(props)
    return <div data-testid="account-menu" />
  },
}))

import PortalAuthSlot from './PortalAuthSlot'

const OPEN = {
  passwordLogin: true,
  emailRegistration: true,
  emailCodeLogin: true,
  passwordReset: true,
  wechatOfficial: false,
  github: false,
  welcomeCredits: 50,
}

function renderSlot() {
  const onRequestLogin = vi.fn()
  const onRequestRegister = vi.fn()
  const view = render(<PortalAuthSlot onRequestLogin={onRequestLogin} onRequestRegister={onRequestRegister} />)
  return { ...view, onRequestLogin, onRequestRegister }
}

describe('PortalAuthSlot', () => {
  beforeEach(() => {
    mocks.token = null
    mocks.getAuthProviders.mockResolvedValue(OPEN)
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('shows login and register side by side in the top-right corner when signed out', async () => {
    const { onRequestLogin, onRequestRegister } = renderSlot()

    await screen.findByRole('button', { name: '注册' })

    const buttons = screen.getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['登录', '注册'])

    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    fireEvent.click(screen.getByRole('button', { name: '注册' }))
    expect(onRequestLogin).toHaveBeenCalledTimes(1)
    expect(onRequestRegister).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('account-menu')).toBeNull()
  })

  it('only offers login when registration is closed', async () => {
    mocks.getAuthProviders.mockResolvedValue({ ...OPEN, emailRegistration: false })
    renderSlot()

    await screen.findByRole('button', { name: '登录' })

    expect(screen.queryByRole('button', { name: '注册' })).toBeNull()
  })

  it('shows the account menu once signed in', async () => {
    mocks.token = 'cookie-session'
    renderSlot()

    await screen.findByTestId('account-menu')

    expect(mocks.accountMenu).toHaveBeenCalledWith({ onRequestLogin: expect.any(Function) })
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull()
    expect(screen.queryByRole('button', { name: '注册' })).toBeNull()
    expect(mocks.getAuthProviders).not.toHaveBeenCalled()
  })
})
