import React from 'react'
import { IconCrown, IconCrownFilled } from '@tabler/icons-react'
import { openPricing } from '../utils/spaNavigate'
import { formatMemberEndDate } from './presentation'
import './PricingEntry.css'

export type PricingEntryMembership = {
  planName: string
  endAt: string
} | null

export type PricingEntryState = 'guest' | 'user' | 'member'

type PricingEntryProps = {
  authenticated?: boolean
  membership?: PricingEntryMembership
  onClick?: () => void
  className?: string
}

export function resolvePricingEntryState(authenticated: boolean, membership?: PricingEntryMembership): PricingEntryState {
  if (!authenticated) return 'guest'
  return membership ? 'member' : 'user'
}

export function pricingEntryLabel(state: PricingEntryState): string {
  if (state === 'guest') return '会员定价'
  if (state === 'member') return '会员 · 充值'
  return '会员 / 充值'
}

export function pricingEntryTitle(state: PricingEntryState, membership?: PricingEntryMembership): string {
  if (state === 'member' && membership) {
    return `${membership.planName} · 有效至 ${formatMemberEndDate(membership.endAt)} · 查看积分包`
  }
  return '查看会员与充值方案'
}

/** 首页与门户右上角的会员主入口：未登录、普通用户、已开通会员三态。 */
export default function PricingEntry({
  authenticated = false,
  membership = null,
  onClick,
  className,
}: PricingEntryProps): JSX.Element {
  const state = resolvePricingEntryState(authenticated, membership)
  const classes = ['pricing-entry', `pricing-entry--${state}`, className].filter(Boolean).join(' ')
  const label = pricingEntryLabel(state)
  const handleClick = (): void => {
    if (state === 'guest') {
      openPricing()
      return
    }
    onClick?.()
  }
  return (
    <button
      type="button"
      className={classes}
      title={pricingEntryTitle(state, membership)}
      onClick={handleClick}
    >
      {state === 'member'
        ? <IconCrownFilled className="pricing-entry__icon" size={16} aria-hidden="true" />
        : <IconCrown className="pricing-entry__icon" size={16} stroke={1.75} aria-hidden="true" />}
      <span className="pricing-entry__label">{label}</span>
    </button>
  )
}
