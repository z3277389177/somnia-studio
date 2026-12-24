// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmailCodeField } from './EmailCodeField'
import { renderWithMantine } from '../../_test/authTestRender'

const { requestEmailCode } = vi.hoisted(() => ({ requestEmailCode: vi.fn() }))

vi.mock('../api/server', () => ({ requestEmailCode }))

function renderField(email = 'new@example.com') {
  return renderWithMantine(<EmailCodeField value="" onChange={() => {}} email={email} purpose="register" />)
}

describe('EmailCodeField', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('sends a code for the email and purpose, then counts down', async () => {
    requestEmailCode.mockResolvedValue({ expiresInSeconds: 600, devCode: '123456' })
    renderField()

    fireEvent.click(screen.getByRole('button', { name: '发送验证码' }))

    await waitFor(() => expect(requestEmailCode).toHaveBeenCalledWith({ email: 'new@example.com', purpose: 'register' }))
    await screen.findByText('开发模式验证码：123456')
    expect(screen.getByRole('button', { name: '60s 后重发' })).toBeDisabled()
  })

  it('keeps sending disabled until the email passes validation', () => {
    renderField('')

    expect(screen.getByRole('button', { name: '发送验证码' })).toBeDisabled()
    expect(requestEmailCode).not.toHaveBeenCalled()
  })

  it('follows the server cooldown after a rate limit', async () => {
    requestEmailCode.mockRejectedValue(Object.assign(new Error('发送过于频繁，请 37 秒后再试'), { status: 429, retryAfterSeconds: 37 }))
    renderField()

    fireEvent.click(screen.getByRole('button', { name: '发送验证码' }))

    await screen.findByText('发送过于频繁，请 37 秒后再试')
    expect(screen.getByRole('button', { name: '37s 后重发' })).toBeDisabled()
  })

  it('shows a send failure without starting the countdown', async () => {
    requestEmailCode.mockRejectedValue(new Error('邮件服务未配置'))
    renderField()

    fireEvent.click(screen.getByRole('button', { name: '发送验证码' }))

    await screen.findByText('邮件服务未配置')
    expect(screen.getByRole('button', { name: '发送验证码' })).toBeEnabled()
  })
})
