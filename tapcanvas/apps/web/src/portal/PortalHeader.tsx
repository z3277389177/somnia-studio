import React from 'react'
import {
  IconArtboard,
  IconBraces,
  IconLibraryPhoto,
  IconMenu2,
  IconMessageCircle,
  IconMovie,
  IconSparkles,
  IconWorld,
} from '@tabler/icons-react'
import { useAuth } from '../auth/store'
import PricingEntry from '../billing/PricingEntry'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import { consumePricingLoginIntent, markPricingLoginIntent, openPricing, spaNavigate } from '../utils/spaNavigate'
import { preloadPortalRoute } from './portalRouteModules'
import { usePortalShell } from './PortalShellContext'

const PortalAccountRuntime = React.lazy(() => import('./PortalAccountRuntime'))
const PortalLoginRuntime = React.lazy(() => import('./PortalLoginRuntime'))

export type PortalRoute = 'home' | 'neo-tv' | 'prompts' | 'projects' | 'skills' | 'assets' | 'world' | 'voices' | 'memory'

type PortalHeaderProps = {
  active: PortalRoute
  onNavigate?: (href: string) => void
  onRequestLogin?: () => void
}

const NAV_ITEMS: ReadonlyArray<{
  key: PortalRoute
  label: string
  href: string
  icon: typeof IconMessageCircle
}> = [
  { key: 'home', label: '创作对话', href: '/home', icon: IconMessageCircle },
  { key: 'projects', label: '我的画布', href: '/canvas', icon: IconArtboard },
  { key: 'assets', label: '资产库', href: '/assets', icon: IconLibraryPhoto },
  { key: 'world', label: '角色与世界', href: '/world', icon: IconWorld },
  { key: 'neo-tv', label: '作品广场', href: '/neo-tv', icon: IconMovie },
  { key: 'prompts', label: '提示词', href: '/prompts', icon: IconBraces },
  { key: 'skills', label: '技能', href: '/skills', icon: IconSparkles },
]

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => { finished: Promise<void> }
}

function navigatePortal(href: string): void {
  if (typeof document === 'undefined') return
  const startViewTransition = (document as ViewTransitionDocument).startViewTransition
  if (!startViewTransition) {
    spaNavigate(href)
    return
  }
  startViewTransition.call(document, () => {
    spaNavigate(href)
  })
}

export function PortalHeader({ active, onNavigate, onRequestLogin }: PortalHeaderProps): JSX.Element {
  const auth = useAuth()
  const portalShell = usePortalShell()
  const [loginOpen, setLoginOpen] = React.useState(false)

  const navigate = React.useCallback((href: string): void => {
    if (onNavigate) {
      onNavigate(href)
      return
    }
    navigatePortal(href)
  }, [onNavigate])

  const requestLogin = React.useCallback((): void => {
    if (onRequestLogin) {
      onRequestLogin()
      return
    }
    if (portalShell.insidePortalShell) {
      portalShell.requestLogin()
      return
    }
    setLoginOpen(true)
  }, [onRequestLogin, portalShell])

  const requestPricing = React.useCallback((): void => {
    markPricingLoginIntent()
    requestLogin()
  }, [requestLogin])

  React.useEffect(() => {
    // 门户壳层内由 PortalRouter 处理登录续接；独立挂载的顶栏自行续接。
    if (portalShell.insidePortalShell || !auth.token) return
    if (consumePricingLoginIntent()) openPricing()
  }, [auth.token, portalShell.insidePortalShell])

  // 在统一左侧导航壳层内，桌面端不重复渲染顶栏，仅在移动端展示精简抽屉顶栏
  if (portalShell.insidePortalShell) {
    return (
      <header className="somnia-mobile-bar" aria-label="移动端导航栏">
        <div className="somnia-mobile-bar__left">
          <button
            type="button"
            className="somnia-mobile-bar__menu"
            aria-label="打开导航菜单"
            onClick={portalShell.openMobileSidebar}
          >
            <IconMenu2 size={18} stroke={1.8} />
          </button>
          <SomniaBrandMark size={24} />
          <span className="somnia-mobile-bar__title">Somnia Studio</span>
        </div>
        <div className="somnia-mobile-bar__actions">
          {auth.token ? (
            <React.Suspense fallback={<span className="neo-portal-header__account-loading" aria-hidden="true" />}>
              <PortalAccountRuntime onRequestLogin={requestLogin} />
            </React.Suspense>
          ) : (
            <>
              <PricingEntry authenticated={false} onClick={requestPricing} />
              <button className="somnia-shell-floating-login" type="button" onClick={requestLogin}>
                登录
              </button>
            </>
          )}
        </div>
      </header>
    )
  }

  return (
    <>
      <header className="neo-portal-header">
        <button className="neo-portal-brand" type="button" aria-label="Somnia Studio 首页" onClick={() => navigate('/home')}>
          <span className="neo-portal-brand__wordmark">
            <SomniaBrandMark size={27} />
            <span className="neo-portal-brand__name">Somnia Studio</span>
          </span>
        </button>

        <nav className="neo-portal-nav" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const ItemIcon = item.icon
            const selected = item.key === active
            return (
              <button
                key={item.key}
                className={`neo-portal-nav__item${selected ? ' is-active' : ''}`}
                type="button"
                aria-current={selected ? 'page' : undefined}
                onPointerEnter={() => {
                  void preloadPortalRoute(item.key).catch(() => {})
                }}
                onFocus={() => {
                  void preloadPortalRoute(item.key).catch(() => {})
                }}
                onClick={() => navigate(item.href)}
              >
                <ItemIcon className="neo-portal-nav__icon" size={15} stroke={1.8} />
                <span className="neo-portal-nav__label">{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="neo-portal-header__actions">
          {auth.token ? (
            <React.Suspense fallback={<span className="neo-portal-header__account-loading" aria-hidden="true" />}>
              <PortalAccountRuntime onRequestLogin={requestLogin} />
            </React.Suspense>
          ) : (
            <>
              <PricingEntry authenticated={false} onClick={requestPricing} />
              <button className="neo-portal-header__login" type="button" onClick={requestLogin}>
                登录
              </button>
            </>
          )}
        </div>
      </header>
      {onRequestLogin || !loginOpen ? null : (
        <React.Suspense fallback={null}>
          <PortalLoginRuntime opened={loginOpen} onClose={() => setLoginOpen(false)} />
        </React.Suspense>
      )}
    </>
  )
}
