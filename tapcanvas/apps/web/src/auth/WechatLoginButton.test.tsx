// @vitest-environment jsdom

import React from 'react'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WechatLoginButton } from './WechatLoginButton'
import { renderWithMantine } from '../../_test/authTestRender'

const mocks = vi.hoisted(() => ({
  createWechatLoginSession: vi.fn(),
  getWechatLoginStatus: vi.fn(),
  consumeWechatLoginSession: vi.fn(),
}))

vi.mock('../api/server', () => ({
  createWechatLoginSession: mocks.createWechatLoginSession,
  getWechatLoginStatus: mocks.getWechatLoginStatus,
  consumeWechatLoginSession: mocks.consumeWechatLoginSession,
}))

const SESSION = { sessionId: 'wx-1', qrCodeUrl: 'https://mp.weixin.qq.com/qrcode?ticket=t', expiresAt: '2099-01-01T00:00:00.000Z' }
const PENDING = { status: 'pending', nickname: null, avatarUrl: null, returnTo: null } as const

async function openQr(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: '微信扫码登录' }))
  await act(async () => { await Promise.resolve() })
}

describe('WechatLoginButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    mocks.createWechatLoginSession.mockResolvedValue(SESSION)
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('shows the QR code and signs in once the scan is authorized', async () => {
    mocks.getWechatLoginStatus.mockResolvedValueOnce(PENDING).mockResolvedValueOnce({ ...PENDING, status: 'authorized' })
    mocks.consumeWechatLoginSession.mockResolvedValue({ authenticated: true, user: { sub: 'user-1', login: 'wechat-user' } })
    const onLoginSuccess = vi.fn()
    renderWithMantine(<WechatLoginButton onLoginSuccess={onLoginSuccess} />)

    await openQr()

    expect(screen.getByRole('img', { name: '微信扫码登录二维码' })).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(mocks.consumeWechatLoginSession).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(mocks.consumeWechatLoginSession).toHaveBeenCalledWith('wx-1')
    expect(onLoginSuccess).toHaveBeenCalledWith(expect.objectContaining({ login: 'wechat-user' }))
  })

  it('stops polling on an expired code and offers a refresh', async () => {
    mocks.getWechatLoginStatus.mockResolvedValue({ ...PENDING, status: 'expired' })
    renderWithMantine(<WechatLoginButton onLoginSuccess={vi.fn()} />)

    await openQr()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })

    expect(screen.getByText('二维码已过期')).toBeTruthy()
    expect(mocks.getWechatLoginStatus).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '刷新二维码' }))
    await act(async () => { await Promise.resolve() })

    expect(mocks.createWechatLoginSession).toHaveBeenCalledTimes(2)
    expect(screen.getByText('请使用微信扫一扫')).toBeTruthy()
  })
})
