// @vitest-environment jsdom

import React from 'react'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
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

function overview(checkIn: { checkedInToday: boolean; balance: number }) {
  return {
    profile: { id: 'user-1', login: 'creator', name: 'Creator', avatarUrl: null, bio: null, email: 'creator@example.com', phone: null, guest: false, createdAt: '' },
    credits: { balance: checkIn.balance, frozen: 0 },
    unreadCount: 0,
    membership: { enabled: true, configured: true, current: null, plans: [] },
    guestRestricted: false,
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
})
