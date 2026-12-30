// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginOverlay, type LoginOverlayProps } from './LoginOverlay'
import { renderWithMantine } from '../../_test/authTestRender'

const mocks = vi.hoisted(() => ({
  getAuthProviders: vi.fn(),
  fetchHomepageDecoration: vi.fn(),
  clearPendingRefCode: vi.fn(),
  registerWithEmailCode: vi.fn(),
  requestEmailCode: vi.fn(),
  resetPasswordWithEmailCode: vi.fn(),
  setAuth: vi.fn(),
  toast: vi.fn(),
  capturePendingRefCodeFromUrl: vi.fn(),
}))

vi.mock('../api/server', () => ({
  getAuthProviders: mocks.getAuthProviders,
  fetchHomepageDecoration: mocks.fetchHomepageDecoration,
  clearPendingRefCode: mocks.clearPendingRefCode,
  registerWithEmailCode: mocks.registerWithEmailCode,
  requestEmailCode: mocks.requestEmailCode,
  resetPasswordWithEmailCode: mocks.resetPasswordWithEmailCode,
  loginWithCredentials: vi.fn(),
  loginWithEmailCode: vi.fn(),
}))
vi.mock('./store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./store')>()
  return {
    ...actual,
    useAuth: (selector: (state: { setAuth: typeof mocks.setAuth }) => unknown) => selector({ setAuth: mocks.setAuth }),
    clearPendingRefCode: mocks.clearPendingRefCode,
    capturePendingRefCodeFromUrl: mocks.capturePendingRefCodeFromUrl,
  }
})
vi.mock('../ui/toast', () => ({ toast: mocks.toast }))

const OPEN = {
  passwordLogin: true,
  emailRegistration: true,
  emailCodeLogin: true,
  passwordReset: true,
  wechatOfficial: false,
  github: false,
  welcomeCredits: 50,
}
const CLOSED = { ...OPEN, emailRegistration: false, emailCodeLogin: false, passwordReset: false }
const USER = { sub: 'user-1', login: 'new@example.com', email: 'new@example.com' }

function renderOverlay(props: Partial<LoginOverlayProps> = {}) {
  const onClose = vi.fn()
  const view = renderWithMantine(<LoginOverlay opened onClose={onClose} {...props} />)
  return { ...view, onClose }
}

async function openRegisterTab(): Promise<void> {
  fireEvent.click(await screen.findByRole('tab', { name: '注册' }))
  await screen.findByLabelText('设置密码')
}

async function fillRegistration(): Promise<void> {
  fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'new@example.com' } })
  fireEvent.click(screen.getByRole('button', { name: '发送验证码' }))
  await screen.findByText('开发模式验证码：246810')
  fireEvent.change(screen.getByLabelText('验证码'), { target: { value: '246810' } })
  fireEvent.change(screen.getByLabelText('设置密码'), { target: { value: 'pass123' } })
  fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: 'pass123' } })
}

describe('LoginOverlay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.capturePendingRefCodeFromUrl.mockReturnValue('')
    mocks.getAuthProviders.mockResolvedValue(OPEN)
    mocks.fetchHomepageDecoration.mockResolvedValue({ loginVideos: [] })
    mocks.requestEmailCode.mockResolvedValue({ expiresInSeconds: 600, devCode: '246810' })
  })

  afterEach(() => cleanup())

  it('opens on the login tab and switches to registration with the welcome credits', async () => {
    renderOverlay()

    const registerTab = await screen.findByRole('tab', { name: '注册' })
    expect(screen.getByRole('tab', { name: '登录' })).toHaveAttribute('aria-selected', 'true')

    fireEvent.click(registerTab)

    expect(screen.getByLabelText('设置密码')).toBeTruthy()
    expect(screen.getByLabelText('确认密码')).toBeTruthy()
    expect(screen.getByRole('button', { name: '发送验证码' })).toBeTruthy()
    expect(screen.getByText('新用户注册即赠 50 积分')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '注册' })).toHaveAttribute('aria-selected', 'true')

    fireEvent.click(screen.getByRole('tab', { name: '登录' }))

    expect(screen.getByLabelText('密码')).toBeTruthy()
    expect(screen.queryByLabelText('设置密码')).toBeNull()
  })

  it('hides registration and the email entries when the backend does not offer them', async () => {
    mocks.getAuthProviders.mockResolvedValue(CLOSED)
    renderOverlay()

    await screen.findByText('欢迎登录')

    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByText('邮箱验证码登录')).toBeNull()
    expect(screen.queryByText('忘记密码？')).toBeNull()
  })

  it('opens directly on the requested view', async () => {
    renderOverlay({ initialView: 'register' })

    await screen.findByLabelText('设置密码')
  })

  it('falls back to login with a notice when registration is closed on a direct entry', async () => {
    mocks.getAuthProviders.mockResolvedValue(CLOSED)
    renderOverlay({ initialView: 'register' })

    await screen.findByText('当前未开放注册，请联系管理员。')
    expect(screen.getByLabelText('密码')).toBeTruthy()
  })

  it('registers, signs in, reports the credits and closes', async () => {
    mocks.registerWithEmailCode.mockResolvedValue({ authenticated: true, welcomeCreditsGranted: 50, user: USER })
    const { onClose } = renderOverlay()
    await openRegisterTab()

    await fillRegistration()
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await waitFor(() => expect(mocks.registerWithEmailCode).toHaveBeenCalledWith({ email: 'new@example.com', code: '246810', password: 'pass123' }))
    expect(mocks.toast).toHaveBeenCalledWith('注册成功，已赠送 50 积分', 'success')
    expect(mocks.setAuth).toHaveBeenCalledWith(USER)
    expect(mocks.clearPendingRefCode).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('clears validation errors and notices when the tab changes', async () => {
    renderOverlay()
    await openRegisterTab()

    fireEvent.click(screen.getByRole('button', { name: '注册' }))
    await screen.findByText('请输入正确的邮箱')

    fireEvent.click(screen.getByRole('tab', { name: '登录' }))
    fireEvent.click(screen.getByRole('tab', { name: '注册' }))

    expect(screen.queryByText('请输入正确的邮箱')).toBeNull()
    expect(screen.queryByText('密码需为 6–128 位')).toBeNull()
  })

  it('returns to login with the email prefilled after a password reset', async () => {
    mocks.resetPasswordWithEmailCode.mockResolvedValue(undefined)
    renderOverlay()

    fireEvent.click(await screen.findByRole('button', { name: '忘记密码？' }))
    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'Creator@Example.com' } })
    fireEvent.change(screen.getByLabelText('验证码'), { target: { value: '135790' } })
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'fresh-pass' } })
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'fresh-pass' } })
    fireEvent.click(screen.getByRole('button', { name: '重置密码' }))

    await screen.findByText('密码已重置，请使用新密码登录。')
    expect(mocks.resetPasswordWithEmailCode).toHaveBeenCalledWith({ email: 'creator@example.com', code: '135790', newPassword: 'fresh-pass' })
    expect((screen.getByLabelText('账号') as HTMLInputElement).value).toBe('creator@example.com')
    expect(mocks.setAuth).not.toHaveBeenCalled()
  })

  it('closes on Escape without signing in', async () => {
    const { onClose } = renderOverlay()
    await screen.findByRole('tab', { name: '注册' })

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mocks.setAuth).not.toHaveBeenCalled()
  })
})
