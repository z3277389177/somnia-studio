// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PricingEntry, { pricingEntryLabel, resolvePricingEntryState } from './PricingEntry'
import { clearPricingLoginIntent, clearPricingOrigin, hasPricingLoginIntent } from '../utils/spaNavigate'

beforeEach(() => {
  window.history.replaceState({}, '', '/home')
  clearPricingOrigin()
  clearPricingLoginIntent()
})

afterEach(() => {
  cleanup()
  clearPricingOrigin()
  clearPricingLoginIntent()
})

describe('PricingEntry', () => {
  it('shows the guest outline-crown entry as 会员定价 and navigates straight to /pricing', () => {
    const onClick = vi.fn()
    render(<PricingEntry authenticated={false} onClick={onClick} />)

    const button = screen.getByRole('button', { name: '会员定价' })
    expect(button.className).toContain('pricing-entry--guest')
    expect(button).toHaveAttribute('title', '查看会员与充值方案')
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/pricing')
    expect(hasPricingLoginIntent()).toBe(false)
  })

  it('shows the light-gold entry as 会员 / 充值 for signed-in normal users', () => {
    render(<PricingEntry authenticated membership={null} />)

    const button = screen.getByRole('button', { name: '会员 / 充值' })
    expect(button.className).toContain('pricing-entry--user')
    expect(button).toHaveAttribute('title', '查看会员与充值方案')
  })

  it('shows the solid-crown entry as 会员 · 充值 and exposes plan and expiry on hover for active members', () => {
    render(<PricingEntry authenticated membership={{ planName: '月度会员', endAt: '2027-01-29T08:00:00.000Z' }} />)

    const button = screen.getByRole('button', { name: '会员 · 充值' })
    expect(button.className).toContain('pricing-entry--member')
    expect(button.getAttribute('title')).toContain('月度会员')
    expect(button.getAttribute('title')).toContain('有效至')
    expect(button.getAttribute('title')).toContain('2027.')
    expect(button.querySelector('svg')).not.toBeNull()
  })

  it('derives the three states consistently', () => {
    expect(resolvePricingEntryState(false, null)).toBe('guest')
    expect(resolvePricingEntryState(true, null)).toBe('user')
    expect(resolvePricingEntryState(true, { planName: '月度会员', endAt: '2027-01-29T08:00:00.000Z' })).toBe('member')
    expect(pricingEntryLabel('guest')).toBe('会员定价')
    expect(pricingEntryLabel('user')).toBe('会员 / 充值')
    expect(pricingEntryLabel('member')).toBe('会员 · 充值')
  })
})
