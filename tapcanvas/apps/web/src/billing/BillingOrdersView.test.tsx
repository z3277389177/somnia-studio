// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const authState = {
  token: 'cookie-session',
  user: { sub: 'user-1', login: 'creator', name: 'Creator', guest: false },
}

vi.mock('../auth/store', () => {
  const useAuth = Object.assign(
    (selector?: (value: typeof authState) => unknown) => (selector ? selector(authState) : authState),
    { getState: () => authState },
  )
  return { useAuth }
})
vi.mock('../api/server', () => ({ API_BASE: '/api' }))

import { renderWithMantine } from '../../_test/authTestRender'
import { BillingOrdersView } from './BillingOrdersView'

const pack = { id: 'p1', sku: 'pack_basic', version: 1, name: '基础积分包', kind: 'PACK', priceFen: 1000, baseCredits: 1000, bonusCredits: 100, validDays: 365, terms: '退款条款' }
const member = { id: 'm1', sku: 'member_monthly', version: 1, name: '月度会员', kind: 'MEMBER', priceFen: 2900, baseCredits: 0, bonusCredits: 0, terms: '退款条款', benefits: { billingCycle: 'monthly', durationDays: 30, monthlyCredits: 1200, dailyGiftCredits: 10, concurrencyLimit: 2, capacityLabel: '标准' } }

function jsonResponse(body: unknown, ok = true) {
  return Promise.resolve({ ok, json: async () => body } as Response)
}

const originalFetch = globalThis.fetch

afterEach(() => {
  cleanup()
  globalThis.fetch = originalFetch
})

describe('BillingOrdersView', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('shows a clean placeholder when online recharge is closed', async () => {
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/billing/products')) return jsonResponse({ items: [], methods: [], enabled: false })
      if (url.endsWith('/billing/orders')) return jsonResponse({ items: [] })
      return jsonResponse({})
    }) as typeof fetch

    renderWithMantine(<BillingOrdersView />)
    expect(await screen.findByText('在线充值暂未开放')).toBeInTheDocument()
    expect(screen.queryByText('积分包')).toBeNull()
  })

  it('keeps the full pricing cards visible with a disabled purchase action when online payment is closed', async () => {
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/billing/products')) return jsonResponse({ items: [pack, member], methods: [], enabled: false, disabledReason: 'CHANNEL_DISABLED' })
      if (url.endsWith('/billing/orders')) return jsonResponse({ items: [] })
      return jsonResponse({})
    }) as typeof fetch

    renderWithMantine(<BillingOrdersView />)

    expect(await screen.findByText('基础积分包')).toBeInTheDocument()
    expect(screen.getByText('月度会员')).toBeInTheDocument()
    expect(screen.getByText('积分包')).toBeInTheDocument()
    expect(screen.getByText('周期会员')).toBeInTheDocument()
    expect(screen.getByText('月会员 · 30 天')).toBeInTheDocument()
    expect(screen.getByText('支付宝')).toBeInTheDocument()
    expect(screen.getByText('微信支付')).toBeInTheDocument()
    expect(screen.getByText('在线支付未开启')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '支付 ¥10.00' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '表单支付' })).toBeDisabled()
  })

  it('lists pack and member cards and creates a mapi checkout with countdown', async () => {
    const order = {
      id: 'o1', orderNo: 'S1', name: '基础积分包', amountFen: 1000, baseCredits: 1000, bonusCredits: 100,
      payState: 'PENDING', fulfillmentState: 'NONE', refundState: 'NONE',
      expiresAt: '2026-12-28T10:15:00.000Z', serverTime: '2026-12-28T10:00:00.000Z', actions: ['RESUME', 'VERIFY'],
    }
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/billing/products')) return jsonResponse({ items: [pack, member], methods: ['alipay', 'wxpay'], enabled: true })
      if (url.endsWith('/billing/orders') && (!init || init.method !== 'POST')) return jsonResponse({ items: [] })
      if (url.endsWith('/billing/csrf')) return jsonResponse({ token: 'csrf' })
      if (url.endsWith('/billing/orders') && init?.method === 'POST') return jsonResponse(order)
      if (url.endsWith('/billing/orders/o1/payment-attempts')) return jsonResponse({ available: true, mode: 'mapi', state: 'PRESENTED', img: 'https://zpayz.cn/qr.png' })
      return jsonResponse({})
    })
    globalThis.fetch = fetchMock as typeof fetch

    renderWithMantine(<BillingOrdersView />)

    expect(await screen.findByText('基础积分包')).toBeInTheDocument()
    expect(screen.getByText('周期会员')).toBeInTheDocument()
    expect(screen.getByText('每期 1200 积分')).toBeInTheDocument()
    expect(screen.getByText('月会员 · 30 天')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '支付 ¥10.00' }))

    expect(await screen.findByAltText('本单支付二维码')).toHaveAttribute('src', 'https://zpayz.cn/qr.png')
    await waitFor(() => expect(screen.getByText(/请在 \d{2}:\d{2} 内完成支付/)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '核实支付' })).toBeInTheDocument()
  })
})
