// @vitest-environment jsdom

import React from 'react'
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { LoginForm } from './LoginForm'

const { loginWithCredentials, loginWithEmailCode } = vi.hoisted(() => ({
  loginWithCredentials: vi.fn(),
  loginWithEmailCode: vi.fn(),
}))

vi.mock('../api/server', () => ({ loginWithCredentials, loginWithEmailCode }))
vi.mock('./WechatLoginButton', () => ({ WechatLoginButton: () => <button type="button">微信扫码登录</button> }))

beforeAll(() => {
  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  }))
})

afterAll(() => { vi.unstubAllGlobals() })

function renderForm(props: Partial<React.ComponentProps<typeof LoginForm>> = {}) {
  const onLoginSuccess = vi.fn()
  const utils = render(
    <MantineProvider defaultColorScheme="dark" forceColorScheme="dark">
      <LoginForm onLoginSuccess={onLoginSuccess} {...props} />
    </MantineProvider>,
  )
  return { ...utils, onLoginSuccess }
}

describe('LoginForm', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('uses the administrator account and password path without SMS controls', async () => {
    loginWithCredentials.mockResolvedValue({
      authenticated: true,
      user: { sub: 'tapcanvas_admin', login: 'admin', role: 'admin' },
    })
    const { onLoginSuccess } = renderForm()

    expect(screen.queryByText('获取验证码')).toBeNull()
    expect(screen.getByText('登录 Somnia Studio')).toBeTruthy()
    expect(screen.getByPlaceholderText('请输入账号或邮箱')).toBeTruthy()
    expect(screen.queryByText('邮箱验证码登录')).toBeNull()
    expect(screen.queryByText('忘记密码？')).toBeNull()
    expect(screen.queryByText('微信扫码登录')).toBeNull()
    fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    await waitFor(() => expect(loginWithCredentials).toHaveBeenCalledWith('admin', '123456'))
    expect(onLoginSuccess).toHaveBeenCalledWith(expect.objectContaining({ login: 'admin' }))
  })

  it('signs in with an email code once the provider offers it', async () => {
    loginWithEmailCode.mockResolvedValue({ authenticated: true, user: { sub: 'user-1', login: 'creator' } })
    const onForgotPassword = vi.fn()
    const { onLoginSuccess } = renderForm({ emailCodeLogin: true, passwordReset: true, onForgotPassword, wechatOfficial: true })

    expect(screen.getByText('微信扫码登录')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '忘记密码？' }))
    expect(onForgotPassword).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '邮箱验证码登录' }))
    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: ' Creator@Example.com ' } })
    fireEvent.change(screen.getByLabelText('验证码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    await waitFor(() => expect(loginWithEmailCode).toHaveBeenCalledWith({ email: 'creator@example.com', code: '123456' }))
    expect(loginWithCredentials).not.toHaveBeenCalled()
    expect(onLoginSuccess).toHaveBeenCalledWith(expect.objectContaining({ login: 'creator' }))
  })

  it('asks for the account and password instead of sending an empty login', async () => {
    const { getByRole } = renderForm()

    fireEvent.click(getByRole('button', { name: '登录' }))

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '请输入账号和密码')
    expect(loginWithCredentials).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('账号'), { target: { value: '   ' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(getByRole('button', { name: '登录' }))

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '请输入账号和密码')
    expect(loginWithCredentials).not.toHaveBeenCalled()
  })

  it('shows a wrong account or password instead of the server validation wording', async () => {
    loginWithCredentials.mockRejectedValue(Object.assign(new Error('请求参数不合法'), { status: 400 }))
    renderForm()

    fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '12345' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '账号或密码错误')
    expect(screen.queryByText('请求参数不合法')).toBeNull()
  })

  it('keeps the server explanation for failures that are not about the credentials', async () => {
    loginWithCredentials.mockRejectedValueOnce(Object.assign(new Error('该账号尚未设置密码'), { status: 401, code: 'password_not_set' }))
    loginWithCredentials.mockRejectedValueOnce(Object.assign(new Error('账号已被禁用'), { status: 403 }))
    renderForm()

    fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'creator' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '该账号尚未设置密码')

    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveProperty('textContent', '账号已被禁用'))
  })

  it('clears a failed login error when the sign-in mode changes', async () => {
    loginWithCredentials.mockRejectedValue(Object.assign(new Error('账号或密码错误'), { status: 401 }))
    renderForm({ emailCodeLogin: true })

    fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'wrong-pass' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    await screen.findByRole('alert')

    fireEvent.click(screen.getByRole('button', { name: '邮箱验证码登录' }))

    expect(screen.queryByRole('alert')).toBeNull()
  })
})
