import React from 'react'
import { useAuth } from '../auth/store'
import { CanvasLoadingScreen } from '../ui/CanvasLoadingScreen'
import { ToastHost } from '../ui/toast'
import { PortalAtmosphere } from './PortalAtmosphere'
import type { PortalRoute } from './PortalHeader'
import { PortalShellContext } from './PortalShellContext'
import { PortalSidebar } from './PortalSidebar'
import { loadCanvasHubPage, loadNeoHomePage, loadNeoTvPage, loadPromptDetailPage, loadPromptLibraryPage, loadSkillPortalPage } from './portalRouteModules'
import './portal.css'

const NeoHomePageLazy = React.lazy(loadNeoHomePage)
const NeoTvPageLazy = React.lazy(loadNeoTvPage)
const CanvasHubPageLazy = React.lazy(loadCanvasHubPage)
const SkillPortalPageLazy = React.lazy(loadSkillPortalPage)
const PromptLibraryPageLazy = React.lazy(loadPromptLibraryPage)
const PromptDetailPageLazy = React.lazy(loadPromptDetailPage)
const PortalLoginRuntime = React.lazy(() => import('./PortalLoginRuntime'))

export type PortalPageRoute = 'home' | 'neo-tv' | 'prompts' | 'prompt-detail' | 'canvas-hub' | 'skills'

export function resolvePortalPageRoute(pathname: string): PortalPageRoute | null {
  if (pathname === '/' || pathname === '/home' || pathname === '/home/') return 'home'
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
  return null
}

function toSidebarRoute(route: PortalPageRoute): PortalRoute {
  if (route === 'canvas-hub') return 'projects'
  if (route === 'prompt-detail') return 'prompts'
  return route
}

export function PortalRouter({ route }: { route: PortalPageRoute }): JSX.Element {
  const auth = useAuth()
  const [mobileSidebarOpen, setMobileSidebarOpen] = React.useState(false)
  const [loginOpen, setLoginOpen] = React.useState(false)

  React.useEffect(() => {
    setMobileSidebarOpen(false)
  }, [route])

  const requestLogin = React.useCallback((): void => {
    setLoginOpen(true)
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
      <div className={`tc-portal-shell tc-portal-shell--has-sidebar tc-portal-shell--${route}`}>
        <PortalAtmosphere />
        <PortalSidebar
          active={toSidebarRoute(route)}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onRequestLogin={requestLogin}
        />
        <div className="tc-portal-route">
          {!auth.token ? (
            <div className="somnia-shell-floating-auth">
              <button
                type="button"
                className="somnia-shell-floating-login"
                onClick={requestLogin}
              >
                登录
              </button>
            </div>
          ) : null}
          <React.Suspense fallback={<CanvasLoadingScreen fixed />}>
            {route === 'home' ? <NeoHomePageLazy /> : null}
            {route === 'neo-tv' ? <NeoTvPageLazy /> : null}
            {route === 'canvas-hub' ? <CanvasHubPageLazy /> : null}
            {route === 'skills' ? <SkillPortalPageLazy /> : null}
            {route === 'prompts' ? <PromptLibraryPageLazy /> : null}
            {route === 'prompt-detail' ? <PromptDetailPageLazy /> : null}
          </React.Suspense>
        </div>
        {showGlobalToastHost ? <ToastHost className="somnia-portal-toast" /> : null}
        {loginOpen ? (
          <React.Suspense fallback={null}>
            <PortalLoginRuntime opened={loginOpen} onClose={() => setLoginOpen(false)} />
          </React.Suspense>
        ) : null}
      </div>
    </PortalShellContext.Provider>
  )
}
