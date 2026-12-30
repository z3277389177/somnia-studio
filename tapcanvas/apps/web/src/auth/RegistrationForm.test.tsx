// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RegistrationForm } from './RegistrationForm'
import { clearPendingRefCode } from './store'
import { renderWithMantine } from '../../_test/authTestRender'

const { registerWithEmailCode, requestEmailCode } = vi.hoisted(() => ({
  registerWithEmailCode: vi.fn(),
  requestEmailCode: vi.fn(),
}))

vi.mock('../api/server', () => ({ registerWithEmailCode, requestEmailCode }))

async function fillRegistrationForm(): Promise<void> {
  fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: ' New@Example.com ' } })
  fireEvent.click(screen.getByRole('button', { name: '发送验证码' }))
  await waitFor(() => expect(requestEmailCode).toHaveBeenCalledWith({ email: 'new@example.com', purpose: 'register' }))
  fireEvent.change(screen.getByLabelText('验证码'), { target: { value: '246810' } })
  fireEvent.change(screen.getByLabelText('设置密码'), { target: { value: 'pass123' } })
  fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: 'pass123' } })
}

describe('RegistrationForm', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/home')
    clearPendingRefCode()
  })

  afterEach(() => {
    cleanup()
    clearPendingRefCode()
    vi.clearAllMocks()
  })

  it('validates the email, code and password before calling the API', async () => {
    renderWithMantine(<RegistrationForm onRegistered={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await screen.findByText('请输入正确的邮箱')
    expect(screen.getByText('请输入 6 位验证码')).toBeTruthy()
    expect(screen.getByText('密码需为 6–128 位')).toBeTruthy()
    expect(registerWithEmailCode).not.toHaveBeenCalled()
  })

  it('registers with the email code and hands the signed-in session back', async () => {
    requestEmailCode.mockResolvedValue({ expiresInSeconds: 600, devCode: '246810' })
    registerWithEmailCode.mockResolvedValue({
      authenticated: true,
      welcomeCreditsGranted: 50,
      user: { sub: 'user-1', login: 'new@example.com' },
    })
    const onRegistered = vi.fn()
    renderWithMantine(<RegistrationForm onRegistered={onRegistered} />)

    await fillRegistrationForm()
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await waitFor(() => expect(registerWithEmailCode).toHaveBeenCalledWith({ email: 'new@example.com', code: '246810', password: 'pass123' }))
    expect(onRegistered).toHaveBeenCalledWith(expect.objectContaining({ welcomeCreditsGranted: 50, user: expect.objectContaining({ login: 'new@example.com' }) }))
  })

  it('flags a too-short password as soon as the field is left', async () => {
    renderWithMantine(<RegistrationForm onRegistered={vi.fn()} />)

    fireEvent.change(screen.getByLabelText('设置密码'), { target: { value: '12345' } })
    expect(screen.queryByText('密码需为 6–128 位')).toBeNull()
    fireEvent.blur(screen.getByLabelText('设置密码'))

    await screen.findByText('密码需为 6–128 位')
  })

  it('requires the confirmation to match', async () => {
    requestEmailCode.mockResolvedValue({ expiresInSeconds: 600 })
    renderWithMantine(<RegistrationForm onRegistered={vi.fn()} />)

    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'new@example.com' } })
    fireEvent.change(screen.getByLabelText('验证码'), { target: { value: '246810' } })
    fireEvent.change(screen.getByLabelText('设置密码'), { target: { value: 'pass123' } })
    fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: 'pass124' } })
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await screen.findByText('两次输入的密码不一致')
    expect(registerWithEmailCode).not.toHaveBeenCalled()
  })

  it('surfaces a rejected registration', async () => {
    requestEmailCode.mockResolvedValue({ expiresInSeconds: 600 })
    registerWithEmailCode.mockRejectedValue(new Error('验证码不正确或已过期'))
    renderWithMantine(<RegistrationForm onRegistered={vi.fn()} />)

    await fillRegistrationForm()
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await screen.findByText('验证码不正确或已过期')
  })

  it('captures ?ref= from the URL, prefills the invite input and keeps it for the registration header', async () => {
    window.history.replaceState({}, '', '/home?ref=abc234')
    requestEmailCode.mockResolvedValue({ expiresInSeconds: 600, devCode: '246810' })
    registerWithEmailCode.mockImplementation(async () => {
      expect(window.sessionStorage.getItem('tapcanvas:pendingRef')).toBe('ABC234')
      return { authenticated: true, welcomeCreditsGranted: 50, user: { sub: 'user-1', login: 'new@example.com' } }
    })
    const onRegistered = vi.fn()
    renderWithMantine(<RegistrationForm onRegistered={onRegistered} />)

    const inviteInput = screen.getByLabelText('邀请码') as HTMLInputElement
    await waitFor(() => expect(inviteInput.value).toBe('ABC234'))
    expect(window.location.search).toBe('')

    await fillRegistrationForm()
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await waitFor(() => expect(registerWithEmailCode).toHaveBeenCalled())
    expect(window.sessionStorage.getItem('tapcanvas:pendingRef')).toBe('ABC234')
    expect(onRegistered).toHaveBeenCalledTimes(1)
  })

  it('lets a manually entered invite code override the captured value and rejects an invalid one', async () => {
    requestEmailCode.mockResolvedValue({ expiresInSeconds: 600, devCode: '246810' })
    registerWithEmailCode.mockResolvedValue({ authenticated: true, welcomeCreditsGranted: 50, user: { sub: 'user-1', login: 'new@example.com' } })
    renderWithMantine(<RegistrationForm onRegistered={vi.fn()} />)

    await fillRegistrationForm()
    fireEvent.change(screen.getByLabelText('邀请码'), { target: { value: 'zzzz' } })
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await screen.findByText('请输入 6 位有效邀请码')
    expect(registerWithEmailCode).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('邀请码'), { target: { value: 'xyz789' } })
    expect((screen.getByLabelText('邀请码') as HTMLInputElement).value).toBe('XYZ789')
    fireEvent.click(screen.getByRole('button', { name: '注册' }))

    await waitFor(() => expect(registerWithEmailCode).toHaveBeenCalled())
    expect(window.sessionStorage.getItem('tapcanvas:pendingRef')).toBe('XYZ789')
  })
})
