// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getAccountOverview: vi.fn(),
}))

const authState = {
  token: 'cookie-session' as string | null,
  user: { sub: 'user-1', login: 'creator', name: 'Creator', guest: false } as Record<string, unknown> | null,
}

vi.mock('../auth/store', () => {
  const useAuth = Object.assign(
    (selector?: (value: typeof authState) => unknown) => (selector ? selector(authState) : authState),
    { getState: () => authState },
  )
  return { useAuth }
})
vi.mock('../portal/accountApi', () => ({
  getAccountOverview: mocks.getAccountOverview,
}))
vi.mock('../api/server', () => ({ API_BASE: '/api' }))
vi.mock('../domain/resource-runtime/components/ManagedImage', () => ({
  ManagedImage: ({ src, alt }: { src?: string; alt?: string }) => <img src={src} alt={alt} />,
}))
vi.mock('../auth/LoginModal', () => ({
  LoginModal: ({ opened }: { opened: boolean }) => opened ? <div data-testid="login-modal" /> : null,
}))

import { renderWithMantine } from '../../_test/authTestRender'
import { clearPricingOrigin, readPricingOrigin } from '../utils/spaNavigate'
import PricingPage from './PricingPage'

const basic = { id: 'p1', sku: 'pack_basic', version: 1, name: '基础积分包', kind: 'PACK', priceFen: 1000, baseCredits: 1000, bonusCredits: 0, validDays: 365, terms: '积分自到账起 365 天内有效；已消耗积分不支持退款。' }
const pro = { id: 'p2', sku: 'pack_pro', version: 1, name: '进阶积分包', kind: 'PACK', priceFen: 5000, baseCredits: 5000, bonusCredits: 500, validDays: 365, terms: '积分自到账起 365 天内有效；已消耗积分不支持退款。' }
const member = { id: 'm1', sku: 'member_monthly', version: 1, name: '月度会员', kind: 'MEMBER', priceFen: 2900, baseCredits: 0, bonusCredits: 0, terms: '会员周期内按规则发放积分；已发放积分不支持退款。', benefits: { billingCycle: 'monthly', durationDays: 30, monthlyCredits: 1200, dailyGiftCredits: 10, concurrencyLimit: 2, capacityLabel: '标准' } }

function overview(overrides: { membership?: { current: Record<string, unknown> | null }; balance?: number; guestRestricted?: boolean } = {}) {
  return {
    profile: { id: 'user-1', login: 'creator', name: 'Creator', avatarUrl: null, bio: null, email: 'creator@example.com', phone: null, guest: false, createdAt: '' },
    credits: { balance: overrides.balance ?? 1280, frozen: 0 },
    unreadCount: 0,
    membership: { enabled: true, configured: true, current: overrides.membership?.current ?? null, plans: [] },
    guestRestricted: overrides.guestRestricted ?? false,
    checkIn: null,
  }
}

function jsonResponse(body: unknown, ok = true, status?: number) {
  return Promise.resolve({ ok, status: status ?? (ok ? 200 : 500), json: async () => body } as Response)
}

type RecordedCall = { url: string; method: string; body?: string; headers?: Record<string, string> }

function installFetch(routes: (call: RecordedCall) => Promise<Response> | undefined) {
  const calls: RecordedCall[] = []
  globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const call: RecordedCall = {
      url,
      method: (init?.method || 'GET').toUpperCase(),
      body: typeof init?.body === 'string' ? init.body : undefined,
      headers: init?.headers as Record<string, string> | undefined,
    }
    calls.push(call)
    const response = routes(call)
    return response ?? jsonResponse({})
  }) as typeof fetch
  return calls
}

const originalFetch = globalThis.fetch

beforeEach(() => {
  authState.token = 'cookie-session'
  authState.user = { sub: 'user-1', login: 'creator', name: 'Creator', guest: false }
  mocks.getAccountOverview.mockReset()
  mocks.getAccountOverview.mockResolvedValue(overview())
  window.history.replaceState({}, '', '/pricing')
  clearPricingOrigin()
})

afterEach(() => {
  cleanup()
  globalThis.fetch = originalFetch
  clearPricingOrigin()
  vi.clearAllMocks()
})

describe('PricingPage', () => {
  it('renders the three live products with icons, anchors and an FAQ, and keeps payment closed with zero writes', async () => {
    const calls = installFetch((call) => {
      if (call.url.endsWith('/billing/products')) return jsonResponse({ items: [basic, pro, member], methods: ['alipay', 'wxpay'], enabled: false })
      if (call.url.endsWith('/billing/orders') && call.method === 'GET') return jsonResponse({ items: [] })
      return undefined
    })

    renderWithMantine(<PricingPage />)

    expect(await screen.findByText('基础积分包')).toBeInTheDocument()
    expect(screen.getByText('进阶积分包')).toBeInTheDocument()
    expect(screen.getByText('月度会员')).toBeInTheDocument()
    expect(screen.getByText('推荐')).toBeInTheDocument()
    expect(screen.getByText('¥1.00 / 100 积分')).toBeInTheDocument()
    expect(screen.getByText('约 ¥0.91 / 100 积分')).toBeInTheDocument()
    expect(screen.getByText('单次开通 1 个月')).toBeInTheDocument()
    expect(screen.getByText('额外赠送 500 积分')).toBeInTheDocument()
    expect(screen.getByText('2 个任务并发 · 标准容量')).toBeInTheDocument()
    const artwork = Array.from(document.querySelectorAll<HTMLImageElement>('.pricing-card__art')).map((img) => img.getAttribute('src') || '')
    expect(artwork).toHaveLength(3)
    expect(artwork[0]).toContain('pack-basic-coin')
    expect(artwork[1]).toContain('pack-pro-coins')
    expect(artwork[2]).toContain('member-crown')
    expect(screen.getByText('积分包的有效期是多久？')).toBeInTheDocument()
    expect(screen.getByText('会员积分如何发放？')).toBeInTheDocument()
    expect(screen.getByText('付款后在哪里查看到账情况？')).toBeInTheDocument()
    expect(screen.getByText('积分余额')).toBeInTheDocument()
    expect(screen.getByText('1,280')).toBeInTheDocument()
    expect(screen.getByText('普通用户')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '充值 5,500 积分' }))

    expect(screen.getByText('确认订单')).toBeInTheDocument()
    expect(screen.getByText('5,500 积分（含赠送 500 积分）· 365 天')).toBeInTheDocument()
    expect(screen.getByText('积分自到账起 365 天内有效；已消耗积分不支持退款。')).toBeInTheDocument()
    const alipay = screen.getByRole('button', { name: /支付宝/ })
    const wxpay = screen.getByRole('button', { name: /微信支付/ })
    expect(alipay).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(wxpay)
    expect(wxpay).toHaveAttribute('aria-pressed', 'true')
    expect(alipay).toHaveAttribute('aria-pressed', 'false')

    const payButton = screen.getByRole('button', { name: '确认支付 ¥50.00' })
    expect(payButton).toBeDisabled()
    expect(screen.getByText('在线支付未开启')).toBeInTheDocument()
    fireEvent.click(payButton)

    expect(calls.filter((call) => call.method !== 'GET')).toHaveLength(0)
    expect(calls.some((call) => call.url.endsWith('/billing/csrf'))).toBe(false)
    expect(calls.every((call) => call.url.endsWith('/billing/products') || call.url.endsWith('/billing/orders'))).toBe(true)
  })

  it('creates one idempotent order on double click, shows QR countdown and marks PAID as processing instead of fulfilled', async () => {
    let orderReads = 0
    const pending = {
      id: 'o1', orderNo: 'S1', productId: 'p2', name: '进阶积分包', amountFen: 5000, baseCredits: 5000, bonusCredits: 500,
      payState: 'PENDING', fulfillmentState: 'NONE', refundState: 'NONE',
      expiresAt: '2026-12-29T10:15:00.000Z', serverTime: '2026-12-29T10:00:00.000Z', actions: ['RESUME', 'VERIFY'],
    }
    const paid = { ...pending, payState: 'PAID' }
    let verifyHappened = false
    const calls = installFetch((call) => {
      if (call.url.endsWith('/billing/products')) return jsonResponse({ items: [basic, pro, member], methods: ['alipay', 'wxpay'], enabled: true })
      if (call.url.endsWith('/billing/orders') && call.method === 'GET') return jsonResponse({ items: [] })
      if (call.url.endsWith('/billing/csrf')) return jsonResponse({ token: 'csrf' })
      if (call.url.endsWith('/billing/orders') && call.method === 'POST') return jsonResponse(pending, true, 201)
      if (call.url.endsWith('/billing/orders/o1/payment-attempts')) return jsonResponse({ available: true, mode: 'mapi', state: 'PRESENTED', img: 'https://zpayz.cn/qr.png' })
      if (call.url.endsWith('/billing/orders/o1/verify')) { verifyHappened = true; return jsonResponse({ queued: true }) }
      if (call.url.endsWith('/billing/orders/o1')) {
        orderReads += 1
        return jsonResponse(verifyHappened ? paid : pending)
      }
      return undefined
    })

    renderWithMantine(<PricingPage />)
    fireEvent.click(await screen.findByRole('button', { name: '充值 5,500 积分' }))
    await screen.findByText('确认订单')
    fireEvent.click(screen.getByRole('button', { name: /微信支付/ }))

    const payButton = screen.getByRole('button', { name: '确认支付 ¥50.00' })
    fireEvent.click(payButton)
    fireEvent.click(payButton)

    expect(await screen.findByAltText('本单支付二维码')).toHaveAttribute('src', 'https://zpayz.cn/qr.png')
    expect(screen.getByText(/请用微信支付扫码/)).toBeInTheDocument()
    expect(screen.getByText('S1')).toBeInTheDocument()

    const orderPosts = calls.filter((call) => call.url.endsWith('/billing/orders') && call.method === 'POST')
    expect(orderPosts).toHaveLength(1)
    expect(JSON.parse(orderPosts[0].body || '{}')).toEqual({ productId: 'p2', version: 1, type: 'wxpay' })
    expect(orderPosts[0].headers?.['Idempotency-Key']).toBeTruthy()
    expect(calls.filter((call) => call.url.endsWith('/payment-attempts'))).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: '我已支付，核实订单' }))

    expect(await screen.findByText('已支付，到账处理中')).toBeInTheDocument()
    expect(screen.queryByText(/积分已到账/)).toBeNull()
    expect(orderReads).toBeGreaterThanOrEqual(1)
  })

  it('shows a fulfilled receipt only after FULFILLED and dispatches the account refresh event', async () => {
    let verifyHappened = false
    const pending = {
      id: 'o2', orderNo: 'S2', productId: 'p2', name: '进阶积分包', amountFen: 5000, baseCredits: 5000, bonusCredits: 500,
      payState: 'PENDING', fulfillmentState: 'NONE', refundState: 'NONE',
      expiresAt: '2026-12-29T10:15:00.000Z', serverTime: '2026-12-29T10:00:00.000Z', actions: ['RESUME', 'VERIFY'],
    }
    const fulfilled = { ...pending, payState: 'PAID', fulfillmentState: 'FULFILLED' }
    installFetch((call) => {
      if (call.url.endsWith('/billing/products')) return jsonResponse({ items: [basic, pro, member], methods: ['alipay', 'wxpay'], enabled: true })
      if (call.url.endsWith('/billing/orders') && call.method === 'GET') return jsonResponse({ items: [] })
      if (call.url.endsWith('/billing/csrf')) return jsonResponse({ token: 'csrf' })
      if (call.url.endsWith('/billing/orders') && call.method === 'POST') return jsonResponse(pending, true, 201)
      if (call.url.endsWith('/billing/orders/o2/payment-attempts')) return jsonResponse({ available: true, mode: 'mapi', state: 'PRESENTED', img: 'https://zpayz.cn/qr.png' })
      if (call.url.endsWith('/billing/orders/o2/verify')) { verifyHappened = true; return jsonResponse({ queued: true }) }
      if (call.url.endsWith('/billing/orders/o2')) return jsonResponse(verifyHappened ? fulfilled : pending)
      return undefined
    })
    const creditsEvent = vi.fn()
    window.addEventListener('somnia:credits-changed', creditsEvent)
    mocks.getAccountOverview.mockResolvedValueOnce(overview())
    mocks.getAccountOverview.mockResolvedValue(overview({ balance: 6780 }))

    renderWithMantine(<PricingPage />)
    fireEvent.click(await screen.findByRole('button', { name: '充值 5,500 积分' }))
    fireEvent.click(await screen.findByRole('button', { name: '确认支付 ¥50.00' }))
    await screen.findByAltText('本单支付二维码')
    fireEvent.click(screen.getByRole('button', { name: '我已支付，核实订单' }))

    expect(await screen.findByText('5,500 积分已到账')).toBeInTheDocument()
    expect(screen.getByText('当前积分余额')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText('6,780').length).toBeGreaterThanOrEqual(1))
    expect(creditsEvent).toHaveBeenCalledTimes(1)
    window.removeEventListener('somnia:credits-changed', creditsEvent)
  })

  it('keeps products visible when orders fail and retries orders separately', async () => {
    let failOrders = true
    installFetch((call) => {
      if (call.url.endsWith('/billing/products')) return jsonResponse({ items: [basic, pro, member], methods: ['alipay', 'wxpay'], enabled: false })
      if (call.url.endsWith('/billing/orders') && call.method === 'GET') {
        return failOrders ? jsonResponse({ message: '订单服务不可用' }, false, 503) : jsonResponse({ items: [] })
      }
      return undefined
    })

    renderWithMantine(<PricingPage />)

    expect(await screen.findByText('基础积分包')).toBeInTheDocument()
    expect(await screen.findByText('订单信息加载失败')).toBeInTheDocument()
    failOrders = false
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.queryByText('订单信息加载失败')).toBeNull())
    expect(screen.getByText('基础积分包')).toBeInTheDocument()
  })

  it('lets product loading fail with a retry button and then recover', async () => {
    let failProducts = true
    installFetch((call) => {
      if (call.url.endsWith('/billing/products')) {
        return failProducts
          ? jsonResponse({ message: '方案服务不可用' }, false, 503)
          : jsonResponse({ items: [basic, pro, member], methods: ['alipay', 'wxpay'], enabled: false })
      }
      if (call.url.endsWith('/billing/orders') && call.method === 'GET') return jsonResponse({ items: [] })
      return undefined
    })

    renderWithMantine(<PricingPage />)

    expect(await screen.findByText('方案服务不可用')).toBeInTheDocument()
    failProducts = false
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByText('基础积分包')).toBeInTheDocument()
  })

  it('marks the current member card, switches categories with replace, and opens rights', async () => {
    mocks.getAccountOverview.mockResolvedValue(overview({
      membership: { current: { planCode: 'membership:m1:o1', planName: '月度会员', startAt: '2026-12-29T08:00:00.000Z', endAt: '2027-01-29T08:00:00.000Z', billingCycle: 'monthly', monthlyCredits: 1200, dailyGiftCredits: 10, concurrencyLimit: 2, capacityLabel: '标准' } },
    }))
    const pushCount = vi.spyOn(window.history, 'pushState')
    installFetch((call) => {
      if (call.url.endsWith('/billing/products')) return jsonResponse({ items: [basic, pro, member], methods: ['alipay', 'wxpay'], enabled: false })
      if (call.url.endsWith('/billing/orders') && call.method === 'GET') return jsonResponse({ items: [] })
      return undefined
    })

    renderWithMantine(<PricingPage />)

    expect(await screen.findByText('当前')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '开通月度会员' })).toBeNull()
    const rightsButton = screen.getByRole('button', { name: '查看会员权益' })
    fireEvent.click(rightsButton)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('月度会员')).toBeInTheDocument()
    expect(within(dialog).getByText('每期 1,200 积分')).toBeInTheDocument()
    expect(within(dialog).getByText('每日赠送 10 积分')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }))

    fireEvent.click(screen.getByRole('button', { name: '积分包' }))
    expect(document.querySelectorAll('.pricing-card')).toHaveLength(2)
    expect(window.location.search).toBe('?tab=packs')
    fireEvent.click(screen.getByRole('button', { name: '周期会员' }))
    expect(document.querySelectorAll('.pricing-card')).toHaveLength(1)
    expect(document.querySelector('.pricing-deck--single')).not.toBeNull()
    expect(window.location.search).toBe('?tab=members')
    expect(pushCount).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '全部方案' }))
    expect(document.querySelectorAll('.pricing-card')).toHaveLength(3)
    expect(window.location.search).toBe('')
  })

  it('shows live products, credit examples and the full FAQ to guests, and opens login on purchase', async () => {
    authState.token = null
    authState.user = null
    const calls = installFetch((call) => {
      if (call.url.endsWith('/site/plans')) {
        return jsonResponse({
          products: [basic, pro, member],
          methods: ['alipay'],
          channels: { alipay: true, wxpay: false },
          enabled: true,
          disabledReason: null,
          examples: [
            { key: 'chat', label: '1 次文本对话', credits: 8 },
            { key: 'image', label: '1 张图', credits: 30 },
            { key: 'video_15s', label: '15s 视频', credits: 120 },
          ],
        })
      }
      return undefined
    })

    renderWithMantine(<PricingPage />)

    expect(await screen.findByText('基础积分包')).toBeInTheDocument()
    expect(screen.getByText('进阶积分包')).toBeInTheDocument()
    expect(screen.getByText('月度会员')).toBeInTheDocument()
    expect(screen.getByText('1 次文本对话 ≈ 8 积分')).toBeInTheDocument()
    expect(screen.getByText('1 张图 ≈ 30 积分')).toBeInTheDocument()
    expect(screen.getByText('15s 视频 ≈ 120 积分')).toBeInTheDocument()
    expect(screen.getByText('约可生成 33 张图')).toBeInTheDocument()
    expect(screen.getByText('约可生成 183 张图')).toBeInTheDocument()
    expect(screen.getByText('约可生成 40 张图')).toBeInTheDocument()
    expect(screen.getByText('登录后查看余额')).toBeInTheDocument()
    expect(screen.getByText('积分是先冻结还是直接扣除？')).toBeInTheDocument()
    expect(screen.getByText('什么情况下可以退款？')).toBeInTheDocument()
    expect(screen.getByText('一次创作大约消耗多少积分？')).toBeInTheDocument()
    expect(screen.queryByText('登录个人账户后查看会员与积分方案')).toBeNull()

    const purchaseButtons = screen.getAllByRole('button', { name: '登录后购买' })
    expect(purchaseButtons).toHaveLength(3)
    fireEvent.click(purchaseButtons[0])
    expect(await screen.findByTestId('login-modal')).toBeInTheDocument()
    expect(screen.queryByText('确认订单')).toBeNull()

    expect(calls.every((call) => call.url.endsWith('/site/plans'))).toBe(true)
    expect(calls.some((call) => call.url.includes('/billing/'))).toBe(false)
    expect(mocks.getAccountOverview).not.toHaveBeenCalled()
  })
})
