// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ForgotPasswordForm } from './ForgotPasswordForm'
import { renderWithMantine } from '../../_test/authTestRender'

const { resetPasswordWithEmailCode, requestEmailCode } = vi.hoisted(() => ({
  resetPasswordWithEmailCode: vi.fn(),
  requestEmailCode: vi.fn(),
}))

vi.mock('../api/server', () => ({ resetPasswordWithEmailCode, requestEmailCode }))

function fillForm(code = '135790', confirmation = 'fresh-pass'): void {
  fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: ' Creator@Example.com ' } })
  fireEvent.change(screen.getByLabelText('验证码'), { target: { value: code } })
  fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'fresh-pass' } })
  fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: confirmation } })
}

describe('ForgotPasswordForm', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('sends a reset code for the email', async () => {
    requestEmailCode.mockResolvedValue({ expiresInSeconds: 600 })
    renderWithMantine(<ForgotPasswordForm onReset={vi.fn()} />)

    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'creator@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '发送验证码' }))

    await waitFor(() => expect(requestEmailCode).toHaveBeenCalledWith({ email: 'creator@example.com', purpose: 'reset_password' }))
  })

  it('resets the password with the code and hands the email back', async () => {
    resetPasswordWithEmailCode.mockResolvedValue(undefined)
    const onReset = vi.fn()
    renderWithMantine(<ForgotPasswordForm onReset={onReset} />)

    fillForm()
    fireEvent.click(screen.getByRole('button', { name: '重置密码' }))

    await waitFor(() => expect(resetPasswordWithEmailCode).toHaveBeenCalledWith({ email: 'creator@example.com', code: '135790', newPassword: 'fresh-pass' }))
    expect(onReset).toHaveBeenCalledWith('creator@example.com')
  })

  it('validates before calling the API', async () => {
    renderWithMantine(<ForgotPasswordForm onReset={vi.fn()} />)

    fillForm('12', 'other-pass')
    fireEvent.click(screen.getByRole('button', { name: '重置密码' }))

    await screen.findByText('请输入 6 位验证码')
    expect(screen.getByText('两次输入的密码不一致')).toBeTruthy()
    expect(resetPasswordWithEmailCode).not.toHaveBeenCalled()
  })

  it('surfaces a rejected reset', async () => {
    resetPasswordWithEmailCode.mockRejectedValue(new Error('验证码不正确或已过期'))
    renderWithMantine(<ForgotPasswordForm onReset={vi.fn()} />)

    fillForm()
    fireEvent.click(screen.getByRole('button', { name: '重置密码' }))

    await screen.findByText('验证码不正确或已过期')
  })
})
