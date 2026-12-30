// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearPricingLoginIntent,
  clearPricingOrigin,
  consumePricingLoginIntent,
  currentPricingOriginLabel,
  isInternalHref,
  isPricingPath,
  markPricingLoginIntent,
  navigateBackOr,
  openPricing,
  readPricingOrigin,
  returnFromPricing,
  spaNavigate,
  spaReplace,
} from './spaNavigate'

describe('spa navigation history', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/chapter/current')
  })

  it('returns to the fallback route when the current page has no app route history', () => {
    const back = vi.spyOn(window.history, 'back')

    navigateBackOr('/')

    expect(back).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/')
  })

  it('uses browser back after an in-app route was pushed', () => {
    spaNavigate('/chapter/next')
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined)

    navigateBackOr('/')

    expect(back).toHaveBeenCalledOnce()
    expect(window.location.pathname).toBe('/chapter/next')
  })

  it('does not create a back entry when replacing an app route', () => {
    spaReplace('/chapter/replaced')
    const back = vi.spyOn(window.history, 'back')

    navigateBackOr('/')

    expect(back).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/')
  })
})

describe('pricing navigation helpers', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/home')
    clearPricingOrigin()
    clearPricingLoginIntent()
  })

  it('recognises the standalone /pricing route only', () => {
    expect(isPricingPath('/pricing')).toBe(true)
    expect(isPricingPath('/pricing/')).toBe(true)
    expect(isPricingPath('/pricing/orders')).toBe(false)
    expect(isPricingPath('/home')).toBe(false)
  })

  it('labels known portal, hub and canvas origins', () => {
    expect(currentPricingOriginLabel('/home')).toBe('首页')
    expect(currentPricingOriginLabel('/canvas')).toBe('我的画布')
    expect(currentPricingOriginLabel('/assets')).toBe('资产库')
    expect(currentPricingOriginLabel('/neo-tv')).toBe('作品广场')
    expect(currentPricingOriginLabel('/prompts/p1')).toBe('提示词灵感')
    expect(currentPricingOriginLabel('/skills')).toBe('技能与模板')
    expect(currentPricingOriginLabel('/studio')).toBe('画布')
    expect(currentPricingOriginLabel('/projects/p1/chapters/c1/canvas')).toBe('画布')
  })

  it('accepts only internal absolute paths as origins', () => {
    expect(isInternalHref('/home?tab=1')).toBe(true)
    expect(isInternalHref('https://evil.example')).toBe(false)
    expect(isInternalHref('//evil.example')).toBe(false)
    expect(isInternalHref('javascript:alert(1)')).toBe(false)
  })

  it('remembers the source page and returns to it with its query string', () => {
    window.history.replaceState({}, '', '/home?ref=ABC123')

    openPricing()

    expect(window.location.pathname).toBe('/pricing')
    expect(readPricingOrigin()).toEqual({ href: '/home?ref=ABC123', label: '首页', scrollTop: 0 })

    returnFromPricing()

    expect(window.location.pathname).toBe('/home')
    expect(window.location.search).toBe('?ref=ABC123')
    expect(readPricingOrigin()).toBeNull()
  })

  it('keeps the canvas URL and label when entering pricing from the studio', () => {
    window.history.replaceState({}, '', '/studio?projectId=p1&chapter=2')

    openPricing({ label: '画布' })

    expect(window.location.pathname).toBe('/pricing')
    expect(readPricingOrigin()).toEqual({ href: '/studio?projectId=p1&chapter=2', label: '画布', scrollTop: 0 })

    returnFromPricing()

    expect(window.location.pathname).toBe('/studio')
    expect(window.location.search).toBe('?projectId=p1&chapter=2')
  })

  it('never stores the pricing page itself as an origin and falls back to /home', () => {
    window.history.replaceState({}, '', '/pricing')
    openPricing()
    expect(readPricingOrigin()).toBeNull()

    returnFromPricing()
    expect(window.location.pathname).toBe('/home')
  })

  it('rejects tampered or external origins from storage', () => {
    window.sessionStorage.setItem('tapcanvas:pricing-origin', JSON.stringify({ href: '//evil.example/x', label: '坏链接', scrollTop: 0 }))
    expect(readPricingOrigin()).toBeNull()

    window.sessionStorage.setItem('tapcanvas:pricing-origin', JSON.stringify({ href: '/pricing/../pricing', label: '自循环', scrollTop: 0 }))
    // 路径不是站内定价页以外的来源时会被拒绝（/pricing/../pricing 仍是定价页路径）
    expect(readPricingOrigin()).toBeNull()
  })

  it('tracks the login intent for guest pricing entries', () => {
    expect(consumePricingLoginIntent()).toBe(false)
    markPricingLoginIntent()
    expect(consumePricingLoginIntent()).toBe(true)
    expect(consumePricingLoginIntent()).toBe(false)
  })
})
