const NAVIGATION_STATE_KEY = '__tapcanvasNavigation'
const NAVIGATION_SESSION_KEY = 'tapcanvas:navigation-session'

interface TapCanvasNavigationState {
  sessionId: string
  index: number
}

type BrowserHistoryState = Record<string, unknown>

function readHistoryState(): BrowserHistoryState {
  const state: unknown = window.history.state
  return state !== null && typeof state === 'object' && !Array.isArray(state)
    ? state as BrowserHistoryState
    : {}
}

function getNavigationSessionId(): string {
  const stored = window.sessionStorage.getItem(NAVIGATION_SESSION_KEY)
  if (stored) return stored
  const created = crypto.randomUUID()
  window.sessionStorage.setItem(NAVIGATION_SESSION_KEY, created)
  return created
}

function readNavigationState(): TapCanvasNavigationState | null {
  const value = readHistoryState()[NAVIGATION_STATE_KEY]
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const sessionId = Reflect.get(value, 'sessionId')
  const index = Reflect.get(value, 'index')
  if (typeof sessionId !== 'string' || typeof index !== 'number' || !Number.isInteger(index) || index < 0) return null
  if (sessionId !== getNavigationSessionId()) return null
  return { sessionId, index }
}

function ensureNavigationState(): TapCanvasNavigationState {
  const current = readNavigationState()
  if (current) return current
  const initial = { sessionId: getNavigationSessionId(), index: 0 }
  window.history.replaceState({ ...readHistoryState(), [NAVIGATION_STATE_KEY]: initial }, '', window.location.href)
  return initial
}

function historyStateAt(index: number): BrowserHistoryState {
  return {
    ...readHistoryState(),
    [NAVIGATION_STATE_KEY]: { sessionId: getNavigationSessionId(), index },
  }
}

export function spaNavigate(to: string) {
  if (typeof window === 'undefined') return
  const next = String(to || '').trim() || '/'
  try {
    const current = ensureNavigationState()
    window.history.pushState(historyStateAt(current.index + 1), '', next)
    // Ensure React re-renders listeners that rely on location.
    window.dispatchEvent(new PopStateEvent('popstate'))
  } catch {
    window.location.href = next
  }
}

export function spaReplace(to: string) {
  if (typeof window === 'undefined') return
  const next = String(to || '').trim() || '/'
  try {
    const current = ensureNavigationState()
    window.history.replaceState(historyStateAt(current.index), '', next)
    window.dispatchEvent(new PopStateEvent('popstate'))
  } catch {
    window.location.replace(next)
  }
}

export function navigateBackOr(to: string) {
  if (typeof window === 'undefined') return
  const current = ensureNavigationState()
  if (current.index > 0) {
    window.history.back()
    return
  }
  spaNavigate(to)
}

export const PRICING_PATH = '/pricing'
const PRICING_ORIGIN_KEY = 'tapcanvas:pricing-origin'
const PRICING_LOGIN_INTENT_KEY = 'tapcanvas:pricing-login-intent'
const PORTAL_SCROLL_SELECTOR = '.tc-portal-scroll-area'

export type PricingOrigin = {
  href: string
  label: string
  scrollTop: number
}

let memoryOrigin: PricingOrigin | null = null
let memoryLoginIntent = false

export function isPricingPath(pathname: string): boolean {
  return pathname === PRICING_PATH || pathname === `${PRICING_PATH}/`
}

/** 只接受站内绝对路径，避免返回按钮跳到外站或协议相对地址。 */
export function isInternalHref(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//') && !href.includes('\\') && !/[\r\n]/.test(href)
}

function hrefPathname(href: string): string {
  try {
    return new URL(href, 'http://tapcanvas.local').pathname
  } catch {
    return '/'
  }
}

export function currentPricingOriginLabel(pathname?: string): string {
  const path = pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/')
  if (path === '/' || path === '/home' || path === '/home/') return '首页'
  if (path === '/canvas' || path === '/canvas/') return '我的画布'
  if (path === '/assets' || path === '/assets/') return '资产库'
  if (path === '/neo-tv' || path === '/neo-tv/' || path === '/projects' || path === '/projects/') return '作品广场'
  if (path === '/prompts' || path === '/prompts/' || /^\/prompts\/[^/]+\/?$/.test(path)) return '提示词灵感'
  if (path === '/skills' || path === '/skills/') return '技能与模板'
  if (path === '/studio' || path.startsWith('/studio/') || path.startsWith('/projects/')) return '画布'
  return '首页'
}

function readSourceScrollTop(): number {
  if (typeof document === 'undefined') return 0
  const scrollArea = document.querySelector<HTMLElement>(PORTAL_SCROLL_SELECTOR)
  if (scrollArea) return Math.max(0, Math.round(scrollArea.scrollTop))
  const scrolling = document.scrollingElement as HTMLElement | null
  return Math.max(0, Math.round((scrolling ? scrolling.scrollTop : window.scrollY) || 0))
}

function restoreScrollTop(scrollTop: number): void {
  if (typeof window === 'undefined' || scrollTop <= 0) return
  const apply = (): void => {
    const scrollArea = document.querySelector<HTMLElement>(PORTAL_SCROLL_SELECTOR)
    if (scrollArea) {
      scrollArea.scrollTop = scrollTop
      return
    }
    window.scrollTo({ top: scrollTop, left: 0 })
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(apply))
  } else {
    window.setTimeout(apply, 0)
  }
}

function rememberPricingOriginInMemory(origin: PricingOrigin | null): void {
  memoryOrigin = origin
}

export function rememberPricingOrigin(origin: PricingOrigin): void {
  if (!isInternalHref(origin.href) || isPricingPath(hrefPathname(origin.href))) return
  const normalized: PricingOrigin = {
    href: origin.href,
    label: origin.label || currentPricingOriginLabel(hrefPathname(origin.href)),
    scrollTop: Number.isFinite(origin.scrollTop) ? Math.max(0, Math.round(origin.scrollTop)) : 0,
  }
  rememberPricingOriginInMemory(normalized)
  try {
    window.sessionStorage.setItem(PRICING_ORIGIN_KEY, JSON.stringify(normalized))
  } catch {
    // sessionStorage 不可用时退回内存记录
  }
}

export function readPricingOrigin(): PricingOrigin | null {
  let raw: string | null = null
  try {
    raw = window.sessionStorage.getItem(PRICING_ORIGIN_KEY)
  } catch {
    raw = null
  }
  let parsed: unknown = memoryOrigin
  if (raw) {
    try { parsed = JSON.parse(raw) } catch { parsed = memoryOrigin }
  }
  if (!parsed || typeof parsed !== 'object') return null
  const candidate = parsed as Partial<PricingOrigin>
  if (typeof candidate.href !== 'string' || !isInternalHref(candidate.href)) return null
  if (isPricingPath(hrefPathname(candidate.href))) return null
  const label = typeof candidate.label === 'string' && candidate.label.trim()
    ? candidate.label.trim()
    : currentPricingOriginLabel(hrefPathname(candidate.href))
  const scrollTop = typeof candidate.scrollTop === 'number' && Number.isFinite(candidate.scrollTop)
    ? Math.max(0, Math.round(candidate.scrollTop))
    : 0
  return { href: candidate.href, label, scrollTop }
}

export function clearPricingOrigin(): void {
  rememberPricingOriginInMemory(null)
  try { window.sessionStorage.removeItem(PRICING_ORIGIN_KEY) } catch {
    // ignore
  }
}

/** 记录来源页与滚动位置后进入 /pricing；已在定价页时不做任何跳转。 */
export function openPricing(origin?: { href?: string; label?: string }): void {
  if (typeof window === 'undefined') return
  if (isPricingPath(window.location.pathname)) return
  const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`
  const href = origin?.href || currentHref
  if (!origin?.href || href === currentHref) {
    rememberPricingOrigin({
      href,
      label: origin?.label || currentPricingOriginLabel(hrefPathname(href)),
      scrollTop: readSourceScrollTop(),
    })
  }
  spaNavigate(PRICING_PATH)
}

/** 返回来源页（恢复滚动位置）；来源缺失或无效时回首页。 */
export function returnFromPricing(fallback = '/home'): void {
  if (typeof window === 'undefined') return
  const origin = readPricingOrigin()
  clearPricingOrigin()
  if (origin) {
    spaNavigate(origin.href)
    restoreScrollTop(origin.scrollTop)
    return
  }
  spaNavigate(fallback)
}

export function markPricingLoginIntent(): void {
  memoryLoginIntent = true
  try { window.sessionStorage.setItem(PRICING_LOGIN_INTENT_KEY, '1') } catch {
    // ignore
  }
}

export function hasPricingLoginIntent(): boolean {
  let stored = ''
  try { stored = window.sessionStorage.getItem(PRICING_LOGIN_INTENT_KEY) || '' } catch {
    stored = ''
  }
  return stored === '1' || memoryLoginIntent
}

export function consumePricingLoginIntent(): boolean {
  const had = hasPricingLoginIntent()
  if (had) clearPricingLoginIntent()
  return had
}

export function clearPricingLoginIntent(): void {
  memoryLoginIntent = false
  try { window.sessionStorage.removeItem(PRICING_LOGIN_INTENT_KEY) } catch {
    // ignore
  }
}
