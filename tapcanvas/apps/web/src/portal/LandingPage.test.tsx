// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicAssetDto } from '../api/server'
import type { SitePlans } from '../billing/billingApi'

const mocks = vi.hoisted(() => ({
  emailRegistration: true,
  getAuthProviders: vi.fn(),
  fetchSitePlans: vi.fn(),
  loadPortalPublishedVideos: vi.fn(),
  openPricing: vi.fn(),
  spaNavigate: vi.fn(),
  loginRuntime: vi.fn(),
}))

vi.mock('../api/server', () => ({ API_BASE: '/api', getAuthProviders: mocks.getAuthProviders }))
vi.mock('../billing/billingApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../billing/billingApi')>()
  return { ...actual, fetchSitePlans: mocks.fetchSitePlans }
})
vi.mock('./portalDataLoader', () => ({ loadPortalPublishedVideos: mocks.loadPortalPublishedVideos }))
vi.mock('../utils/spaNavigate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/spaNavigate')>()
  return { ...actual, openPricing: mocks.openPricing, spaNavigate: mocks.spaNavigate }
})
vi.mock('./PortalLoginRuntime', () => ({
  default: (props: { initialView?: string; onClose: () => void }) => {
    mocks.loginRuntime(props)
    return (
      <div role="dialog" aria-label={`login-view:${props.initialView}`}>
        <button type="button" onClick={props.onClose}>close-login</button>
      </div>
    )
  },
}))

import LandingPage from './LandingPage'

const PUBLISHED_TITLES = ['山谷来信', '潮汐之门', '灯巷', '暮色山脊', '琥珀湾']

const PUBLISHED: PublicAssetDto[] = PUBLISHED_TITLES.map((name, index) => ({
  id: `v${index + 1}`,
  name,
  type: 'video',
  url: `https://cdn.example.invalid/v${index + 1}.mp4`,
  thumbnailUrl: `https://cdn.example.invalid/v${index + 1}.jpg`,
  duration: 48 + index,
  createdAt: '2026-12-30T00:00:00.000Z',
  ownerName: '创作者甲',
}))

const PLANS: SitePlans = {
  methods: ['alipay'],
  channels: { alipay: true, wxpay: false },
  enabled: true,
  disabledReason: null,
  products: [
    { id: 'pack_basic', sku: 'pack_basic', version: 1, name: '基础积分包', kind: 'PACK', priceFen: 1000, baseCredits: 1000, bonusCredits: 0, terms: '' },
    { id: 'member_month', sku: 'member_month', version: 1, name: '月度会员', kind: 'MEMBER', priceFen: 2900, baseCredits: 0, bonusCredits: 0, terms: '', benefits: { billingCycle: 'monthly' } },
  ],
  examples: [
    { key: 'chat', label: '1 次文本对话', credits: 8 },
    { key: 'image', label: '1 张图', credits: 30 },
    { key: 'video_15s', label: '15s 视频', credits: 120 },
  ],
}

beforeEach(() => {
  mocks.emailRegistration = true
  mocks.getAuthProviders.mockImplementation(async () => ({
    passwordLogin: true,
    emailRegistration: mocks.emailRegistration,
    emailCodeLogin: true,
    passwordReset: true,
    wechatOfficial: false,
    github: false,
    welcomeCredits: 50,
  }))
  mocks.fetchSitePlans.mockResolvedValue(PLANS)
  mocks.loadPortalPublishedVideos.mockResolvedValue(PUBLISHED)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
  window.HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  window.history.replaceState({}, '', '/')
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('LandingPage', () => {
  it('renders the navigation, hero, capabilities, strengths and footer for guests', async () => {
    render(<LandingPage />)

    const main = screen.getByRole('main', { name: 'Somnia Studio 官网' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('从一句话，')
    expect(within(main).getByRole('button', { name: '立即在线创作' })).toBeInTheDocument()
    expect(document.querySelectorAll('.lp-feature')).toHaveLength(4)
    expect(document.querySelectorAll('.lp-strength')).toHaveLength(4)
    expect(screen.getByRole('button', { name: '免费开始' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument()
    expect(document.querySelector('.lp-footer__copyright')).toHaveTextContent('Somnia Studio')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('scrolls to the matching section from the navigation', async () => {
    render(<LandingPage />)

    fireEvent.click(screen.getAllByRole('button', { name: '计费方式' })[0])

    expect(document.getElementById('pricing')?.scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('opens the register view from 免费开始 when email registration is open, and the login view otherwise', async () => {
    const view = render(<LandingPage />)
    await waitFor(() => expect(mocks.getAuthProviders).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('button', { name: '免费开始' }))
    expect(await screen.findByRole('dialog', { name: 'login-view:register' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'close-login' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    mocks.emailRegistration = false
    view.unmount()
    render(<LandingPage />)
    await waitFor(() => expect(mocks.getAuthProviders).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: '免费开始' }))
    expect(await screen.findByRole('dialog', { name: 'login-view:login' })).toBeInTheDocument()
  })

  it('opens the login view from 登录 and the register view from the hero CTA', async () => {
    render(<LandingPage />)

    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    expect(await screen.findByRole('dialog', { name: 'login-view:login' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'close-login' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '立即在线创作' }))
    expect(await screen.findByRole('dialog', { name: 'login-view:register' })).toBeInTheDocument()
  })

  it('shows a skeleton first, then published works which can be previewed and closed with Escape', async () => {
    render(<LandingPage />)
    expect(screen.getByLabelText('精选成片加载中')).toBeInTheDocument()

    const strip = await screen.findByRole('tablist', { name: '精选作品' })
    const tabs = within(strip).getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual(PUBLISHED_TITLES)
    expect(screen.getByRole('heading', { name: '山谷来信' })).toBeInTheDocument()
    expect(screen.getByText('00:48')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '试看' }))
    const dialog = screen.getByRole('dialog', { name: '试看：山谷来信' })
    expect(dialog.querySelector('video')?.getAttribute('src')).toBe('https://cdn.example.invalid/v1.mp4')
    expect(within(dialog).getByRole('button', { name: /在作品广场查看/ })).toBeInTheDocument()
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.click(screen.getByRole('button', { name: '关闭试看' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body.style.overflow).toBe('')

    fireEvent.click(screen.getByRole('button', { name: '试看' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('switches the featured work from the thumbnail strip and links to the plaza', async () => {
    render(<LandingPage />)
    const tabs = within(await screen.findByRole('tablist', { name: '精选作品' })).getAllByRole('tab')

    fireEvent.click(tabs[3])
    expect(screen.getByRole('heading', { name: '暮色山脊' })).toBeInTheDocument()
    expect(tabs[3]).toHaveAttribute('aria-selected', 'true')
    expect(tabs[0]).toHaveAttribute('aria-selected', 'false')

    // 已发布作品在试看浮层里提供作品广场跳转。
    fireEvent.click(screen.getByRole('button', { name: '试看' }))
    expect(within(screen.getByRole('dialog', { name: '试看：暮色山脊' })).getByRole('button', { name: /在作品广场查看/ })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })

    fireEvent.click(screen.getAllByRole('button', { name: '作品广场' })[0])
    expect(mocks.spaNavigate).toHaveBeenCalledWith('/neo-tv')
  })

  it('shows credit examples and starting prices from the public plans, and opens the pricing page', async () => {
    render(<LandingPage />)

    expect(await screen.findByText('1 张图')).toBeInTheDocument()
    const plan = screen.getByRole('complementary', { name: '透明计费' })
    expect(plan.querySelector('.lp-gold')?.textContent).toBe('8积分')
    expect(plan).toHaveTextContent('积分包 ¥10.00 起')
    expect(plan).toHaveTextContent('会员 ¥29.00 / 月 起')

    fireEvent.click(screen.getByRole('button', { name: /查看完整定价/ }))
    expect(mocks.openPricing).toHaveBeenCalledTimes(1)
  })

  it('keeps the pricing card usable when public plans are unavailable', async () => {
    mocks.fetchSitePlans.mockRejectedValue(new Error('offline'))

    render(<LandingPage />)

    expect(await screen.findByText(/以定价页为准/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /查看完整定价/ })).toBeInTheDocument()
  })
})
