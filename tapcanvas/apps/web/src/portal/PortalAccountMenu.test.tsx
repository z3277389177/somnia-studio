// @vitest-environment jsdom

import React from 'react'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getAccountOverview: vi.fn(),
  performAccountCheckIn: vi.fn(),
  toast: vi.fn(),
  centerTab: vi.fn(),
}))

vi.mock('../api/server', () => ({
  getMyReferral: vi.fn(),
  getReferralCampaign: vi.fn(),
  getReferralStats: vi.fn(),
}))
vi.mock('../auth/store', () => {
  const state = {
    token: 'cookie-session',
    user: { sub: 'user-1', login: 'creator', name: 'Creator' },
    removeSavedAccount: vi.fn(),
  }
  const useAuth = Object.assign(
    (selector?: (value: typeof state) => unknown) => (selector ? selector(state) : state),
    { getState: () => state },
  )
  return { useAuth }
})
vi.mock('../domain/resource-runtime/components/ManagedImage', () => ({ ManagedImage: () => null }))
vi.mock('../ui/toast', () => ({ toast: mocks.toast }))
vi.mock('./accountApi', () => ({
  getAccountOverview: mocks.getAccountOverview,
  performAccountCheckIn: mocks.performAccountCheckIn,
  logoutAccount: vi.fn(),
}))
vi.mock('./account/AccountCenterDialog', () => ({
  default: ({ initialTab }: { initialTab: string }) => {
    mocks.centerTab(initialTab)
    return <div data-testid="account-center">{initialTab}</div>
  },
}))

import { renderWithMantine } from '../../_test/authTestRender'
import { requestAccountCenter } from './accountCenterBridge'
import { PortalAccountMenu } from './PortalAccountMenu'

function overview(
  checkIn: { checkedInToday: boolean; balance: number },
  extra: { membership?: { planCode: string; planName: string; startAt: string; endAt: string; billingCycle: 'monthly'; monthlyCredits: number; dailyGiftCredits: number; concurrencyLimit: number; capacityLabel: string } | null; guestRestricted?: boolean } = {},
) {
  return {
    profile: { id: 'user-1', login: 'creator', name: 'Creator', avatarUrl: null, bio: null, email: 'creator@example.com', phone: null, guest: false, createdAt: '' },
    credits: { balance: checkIn.balance, frozen: 0 },
    unreadCount: 0,
    membership: { enabled: true, configured: true, current: extra.membership ?? null, plans: [] },
    guestRestricted: extra.guestRestricted ?? false,
    checkIn: {
      configured: true,
      enabled: true,
      rewardCredits: 20,
      today: '2026-12-24',
      checkedInToday: checkIn.checkedInToday,
      cumulativeDays: checkIn.checkedInToday ? 1 : 0,
      missedDays: 0,
      balance: checkIn.balance,
    },
  }
}

describe('PortalAccountMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => cleanup())

  it('checks in with one click from the header button, then refreshes the balance', async () => {
    mocks.getAccountOverview
      .mockResolvedValueOnce(overview({ checkedInToday: false, balance: 50 }))
      .mockResolvedValue(overview({ checkedInToday: true, balance: 70 }))
    mocks.performAccountCheckIn.mockResolvedValue({ awarded: true, rewardCredits: 20 })
    renderWithMantine(<PortalAccountMenu onRequestLogin={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: '签到有礼' }))

    expect(await screen.findByRole('button', { name: '今日已签到' })).toBeTruthy()
    expect(mocks.performAccountCheckIn).toHaveBeenCalledTimes(1)
    expect(mocks.toast).toHaveBeenCalledWith('签到成功，获得 20 积分', 'success')
    fireEvent.click(screen.getByRole('button', { name: /账户菜单/ }))
    const balanceRow = (await screen.findByText('积分', { selector: '.neo-account-card__summary-label' })).closest('button')
    expect(balanceRow).toHaveTextContent('70')
    expect(screen.queryByTestId('account-center')).toBeNull()
  })

  it('opens the rewards page when an outside entry asks for it', async () => {
    mocks.getAccountOverview.mockResolvedValue(overview({ checkedInToday: false, balance: 50 }))
    renderWithMantine(<PortalAccountMenu onRequestLogin={vi.fn()} />)

    act(() => { requestAccountCenter('rewards') })

    await screen.findByTestId('account-center')
    expect(screen.getByTestId('account-center')).toHaveTextContent('rewards')
    expect(mocks.performAccountCheckIn).not.toHaveBeenCalled()
  })

  it('lets only one menu instance handle a request', async () => {
    mocks.getAccountOverview.mockResolvedValue(overview({ checkedInToday: true, balance: 70 }))
    renderWithMantine(
      <>
        <PortalAccountMenu onRequestLogin={vi.fn()} />
        <PortalAccountMenu onRequestLogin={vi.fn()} />
      </>,
    )

    act(() => { requestAccountCenter('rewards') })

    await screen.findByTestId('account-center')
    expect(screen.getAllByTestId('account-center')).toHaveLength(1)
  })

  it('places the member entry between check-in and avatar with member plan and expiry on hover', async () => {
    window.history.replaceState({}, '', '/home')
    mocks.getAccountOverview.mockResolvedValue(overview({ checkedInToday: false, balance: 50 }, {
      membership: {
        planCode: 'membership:m1:o1', planName: '月度会员',
        startAt: '2026-12-29T08:00:00.000Z', endAt: '2027-01-29T08:00:00.000Z',
        billingCycle: 'monthly', monthlyCredits: 1200, dailyGiftCredits: 10, concurrencyLimit: 2, capacityLabel: '标准',
      },
    }))
    renderWithMantine(<PortalAccountMenu onRequestLogin={vi.fn()} />)

    const entry = await screen.findByRole('button', { name: '会员 · 充值' })
    expect(entry.getAttribute('title')).toContain('月度会员')
    expect(entry.getAttribute('title')).toContain('2027.')
    const actions = entry.closest('.neo-portal-account-actions')
    expect(actions).not.toBeNull()
    const ordered = Array.from(actions!.querySelectorAll('.neo-portal-check-in, .pricing-entry, .neo-portal-header__avatar-button'))
    expect(ordered).toHaveLength(3)
    expect(ordered[0].className).toContain('neo-portal-check-in')
    expect(ordered[1]).toBe(entry)
    expect(ordered[2].className).toContain('neo-portal-header__avatar-button')
  })

  it('navigates to pricing from the entry through the provided canvas-safe action', async () => {
    mocks.getAccountOverview.mockResolvedValue(overview({ checkedInToday: true, balance: 70 }))
    const onOpenPricing = vi.fn()
    renderWithMantine(<PortalAccountMenu onRequestLogin={vi.fn()} onOpenPricing={onOpenPricing} />)

    fireEvent.click(await screen.findByRole('button', { name: '会员 / 充值' }))

    expect(onOpenPricing).toHaveBeenCalledTimes(1)
  })

  it('closes the account menu before navigating to pricing from the menu command', async () => {
    window.history.replaceState({}, '', '/home')
    mocks.getAccountOverview.mockResolvedValue(overview({ checkedInToday: true, balance: 70 }))
    renderWithMantine(<PortalAccountMenu onRequestLogin={vi.fn()} />)

    await screen.findByRole('button', { name: '今日已签到' })
    fireEvent.click(screen.getByRole('button', { name: /账户菜单/ }))
    const commandLabel = await screen.findByText('会员 / 充值', { selector: '.neo-account-card__command-label' })
    fireEvent.click(commandLabel.closest('button')!)

    expect(window.location.pathname).toBe('/pricing')
    await waitFor(() => expect(screen.queryByText('账户中心')).toBeNull())
  })

  it('sends restricted guests to personal login instead of pricing', async () => {
    mocks.getAccountOverview.mockResolvedValue(overview({ checkedInToday: false, balance: 0 }, { guestRestricted: true }))
    const onRequestLogin = vi.fn()
    const onOpenPricing = vi.fn()
    renderWithMantine(<PortalAccountMenu onRequestLogin={onRequestLogin} onOpenPricing={onOpenPricing} />)

    fireEvent.click(await screen.findByRole('button', { name: '会员 / 充值' }))

    expect(onRequestLogin).toHaveBeenCalledTimes(1)
    expect(onOpenPricing).not.toHaveBeenCalled()
  })
})
