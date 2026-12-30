import React from 'react'
import type { LoginView } from '../auth/LoginOverlay'
import { useAuth } from '../auth/store'
import { CanvasLoadingScreen } from '../ui/CanvasLoadingScreen'
import { ToastHost } from '../ui/toast'
import { clearPricingLoginIntent, consumePricingLoginIntent, openPricing, spaNavigate, spaReplace } from '../utils/spaNavigate'
import { PortalAtmosphere } from './PortalAtmosphere'
import AnnouncementHost from './AnnouncementHost'
import type { PortalRoute } from './PortalHeader'
import { PortalShellContext } from './PortalShellContext'
import { PortalSidebar } from './PortalSidebar'
import { ProjectCreditsDetailHost } from './account/ProjectCreditsDetailModal'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import { loadAssetLibraryPage, loadCanvasHubPage, loadMemoryPage, loadNeoHomePage, loadNeoTvPage, loadPromptDetailPage, loadPromptLibraryPage, loadSkillPortalPage, loadVoiceLibraryPage, loadWorldPage } from './portalRouteModules'
import './portal.css'

const NeoHomePageLazy = React.lazy(loadNeoHomePage)
const NeoTvPageLazy = React.lazy(loadNeoTvPage)
const CanvasHubPageLazy = React.lazy(loadCanvasHubPage)
const AssetLibraryPageLazy = React.lazy(loadAssetLibraryPage)
const WorldPageLazy = React.lazy(loadWorldPage)
const SkillPortalPageLazy = React.lazy(loadSkillPortalPage)
const PromptLibraryPageLazy = React.lazy(loadPromptLibraryPage)
const PromptDetailPageLazy = React.lazy(loadPromptDetailPage)
const VoiceLibraryPageLazy = React.lazy(loadVoiceLibraryPage)
const MemoryPageLazy = React.lazy(loadMemoryPage)
const PortalLoginRuntime = React.lazy(() => import('./PortalLoginRuntime'))
const PortalAuthSlot = React.lazy(() => import('./PortalAuthSlot'))

export type PortalPageRoute = 'home' | 'neo-tv' | 'prompts' | 'prompt-detail' | 'canvas-hub' | 'skills' | 'asset-library' | 'world' | 'voice-library' | 'memory'

const PORTAL_DOCUMENT_TITLE = 'Somnia Studio'
const DOCUMENT_TITLES: Partial<Record<PortalPageRoute, string>> = {
  'canvas-hub': '我的画布 · Somnia Studio',
  'asset-library': '我的资产库 · Somnia Studio',
  world: '角色与世界 · Somnia Studio',
  'voice-library': '音色库 · Somnia Studio',
  memory: '创作记忆 · Somnia Studio',
}

/** `/login`、`/register`、`/forgot-password` 直接打开登录层的对应视图。 */
export function resolvePortalAuthEntry(pathname: string): LoginView | null {
  if (pathname === '/login' || pathname === '/login/') return 'login'
  if (pathname === '/register' || pathname === '/register/') return 'register'
  if (pathname === '/forgot-password' || pathname === '/forgot-password/') return 'forgot'
  return null
}

export function resolvePortalPageRoute(pathname: string): PortalPageRoute | null {
  if (pathname === '/' || pathname === '/home' || pathname === '/home/') return 'home'
  if (resolvePortalAuthEntry(pathname)) return 'home'
  if (pathname === '/skills' || pathname === '/skills/') return 'skills'
  if (pathname === '/prompts' || pathname === '/prompts/') return 'prompts'
  if (/^\/prompts\/[^/]+\/?$/.test(pathname)) return 'prompt-detail'
  if (pathname === '/neo-tv' || pathname === '/neo-tv/' || pathname === '/projects' || pathname === '/projects/') {
    return 'neo-tv'
  }
  if (
    pathname === '/canvas'
    || pathname === '/canvas/'
  ) {
    return 'canvas-hub'
  }
  if (pathname === '/assets' || pathname === '/assets/') return 'asset-library'
  if (pathname === '/world' || pathname === '/world/') return 'world'
  if (pathname === '/voices' || pathname === '/voices/') return 'voice-library'
  if (pathname === '/memory' || pathname === '/memory/') return 'memory'
  return null
}

function toSidebarRoute(route: PortalPageRoute): PortalRoute {
  if (route === 'canvas-hub') return 'projects'
  if (route === 'asset-library') return 'assets'
  if (route === 'voice-library') return 'voices'
  if (route === 'prompt-detail') return 'prompts'
  return route
}

export function PortalNotFoundPage(): JSX.Element {
  React.useEffect(() => {
    document.title = '页面不存在 · Somnia Studio'
    return () => { document.title = PORTAL_DOCUMENT_TITLE }
  }, [])
  return (
    <div
      className="portal-not-found"
      role="main"
      aria-label="页面不存在"
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '32px 20px',
        background: '#0a0a0b',
        color: '#f4f5f7',
      }}
    >
      <div style={{ width: '100%', maxWidth: 420, textAlign: 'center' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 28 }}>
          <SomniaBrandMark size={26} />
          <span style={{ fontSize: 14, fontWeight: 600, color: 'rgba(244, 245, 247, 0.72)' }}>Somnia Studio</span>
        </div>
        <p style={{ margin: 0, fontSize: 64, fontWeight: 700, lineHeight: 1, letterSpacing: '-0.04em', color: '#f4f5f7' }}>404</p>
        <h1 style={{ margin: '14px 0 0', fontSize: 20, fontWeight: 600, color: '#f4f5f7' }}>页面不存在</h1>
        <p style={{ margin: '8px 0 26px', fontSize: 13, lineHeight: 1.6, color: 'rgba(244, 245, 247, 0.56)' }}>
          这个地址可能已失效或被移动。
        </p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => spaNavigate('/home')}
            style={{
              height: 38,
              padding: '0 22px',
              border: 0,
              borderRadius: 10,
              background: '#f4f5f7',
              color: '#0a0a0b',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            返回首页
          </button>
          <button
            type="button"
            onClick={() => spaNavigate('/canvas')}
            style={{
              height: 38,
              padding: '0 22px',
              border: '1px solid rgba(212, 215, 220, 0.16)',
              borderRadius: 10,
              background: '#151517',
              color: '#f4f5f7',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            我的画布
          </button>
        </div>
      </div>
    </div>
  )
}

export function PortalRouter({ route, authEntry = null }: { route: PortalPageRoute; authEntry?: LoginView | null }): JSX.Element {
  const auth = useAuth()
  const shellRef = React.useRef<HTMLDivElement>(null)
  const [mobileSidebarOpen, setMobileSidebarOpen] = React.useState(false)
  const [loginView, setLoginView] = React.useState<LoginView | null>(authEntry)

  React.useEffect(() => {
    setMobileSidebarOpen(false)
  }, [route])

  React.useEffect(() => {
    if (authEntry) setLoginView(authEntry)
  }, [authEntry])

  React.useEffect(() => {
    document.title = DOCUMENT_TITLES[route] ?? PORTAL_DOCUMENT_TITLE
    // 离开门户路由（如进入画布）后不再沿用门户页的标题。
    return () => {
      document.title = PORTAL_DOCUMENT_TITLE
    }
  }, [route])

  React.useEffect(() => {
    if (!auth.token) return
    if (!consumePricingLoginIntent()) return
    setLoginView(null)
    openPricing()
  }, [auth.token])

  const requestLogin = React.useCallback((): void => {
    setLoginView('login')
  }, [])

  const requestRegister = React.useCallback((): void => {
    setLoginView('register')
  }, [])

  const closeLogin = React.useCallback((): void => {
    // 登录成功时 auth.token 已同步写入，保留定价意图交给下方 effect 续接；取消登录才清除。
    if (!useAuth.getState().token) clearPricingLoginIntent()
    setLoginView(null)
    // 从 /login 等直达路径进入时，关闭后回到首页，不停留在直达路径上。
    if (resolvePortalAuthEntry(window.location.pathname)) spaReplace('/home')
  }, [])

  const openMobileSidebar = React.useCallback((): void => {
    setMobileSidebarOpen(true)
  }, [])

  const shellContextValue = React.useMemo(() => ({
    insidePortalShell: true,
    requestLogin,
    openMobileSidebar,
  }), [openMobileSidebar, requestLogin])

  const showGlobalToastHost = route !== 'prompts' && route !== 'prompt-detail'

  return (
    <PortalShellContext.Provider value={shellContextValue}>
      <div ref={shellRef} className={`tc-portal-shell tc-portal-shell--has-sidebar tc-portal-shell--${route}${auth.token ? ' tc-portal-shell--authed' : ''}`}>
        <PortalAtmosphere hostRef={shellRef} />
        <PortalSidebar
          active={toSidebarRoute(route)}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onRequestLogin={requestLogin}
        />
        <AnnouncementHost route={route} />
        <div className="tc-portal-route">
          <React.Suspense fallback={null}>
            <PortalAuthSlot onRequestLogin={requestLogin} onRequestRegister={requestRegister} />
          </React.Suspense>
          <React.Suspense fallback={<CanvasLoadingScreen fixed />}>
            {route === 'home' ? <NeoHomePageLazy /> : null}
            {route === 'neo-tv' ? <NeoTvPageLazy /> : null}
            {route === 'canvas-hub' ? <CanvasHubPageLazy /> : null}
            {route === 'asset-library' ? <AssetLibraryPageLazy /> : null}
            {route === 'world' ? <WorldPageLazy /> : null}
            {route === 'voice-library' ? <VoiceLibraryPageLazy /> : null}
            {route === 'memory' ? <MemoryPageLazy /> : null}
            {route === 'skills' ? <SkillPortalPageLazy /> : null}
            {route === 'prompts' ? <PromptLibraryPageLazy /> : null}
            {route === 'prompt-detail' ? <PromptDetailPageLazy /> : null}
          </React.Suspense>
        </div>
        {showGlobalToastHost ? <ToastHost className="somnia-portal-toast" /> : null}
        <ProjectCreditsDetailHost />
        {loginView ? (
          <React.Suspense fallback={null}>
            <PortalLoginRuntime opened onClose={closeLogin} initialView={loginView} />
          </React.Suspense>
        ) : null}
      </div>
    </PortalShellContext.Provider>
  )
}
