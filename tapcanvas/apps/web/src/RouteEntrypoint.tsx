import React from 'react'
import { useAuth } from './auth/store'
import type { LoginView } from './auth/LoginOverlay'
import { PortalNotFoundPage, PortalRouter, isRetiredPortalPath, resolvePortalAuthEntry, resolvePortalPageRoute } from './portal/PortalRouter'
import { CanvasLoadingScreen } from './ui/CanvasLoadingScreen'
import { installPageMediaLifecycle } from './utils/mediaPlayback'
import { isPricingPath, spaReplace } from './utils/spaNavigate'

const PortalRuntimeLazy = React.lazy(() => import('./runtime/PortalRuntime'))
const WorkspaceRuntimeLazy = React.lazy(() => import('./runtime/WorkspaceRuntime'))
const PricingRuntimeLazy = React.lazy(() => import('./runtime/PricingRuntime'))
const LandingPageLazy = React.lazy(() => import('./portal/LandingPage'))

function isKnownWorkspacePath(pathname: string): boolean {
  if (pathname === '/' || pathname === '') return true
  if (pathname === '/share' || pathname.startsWith('/share/')) return true
  if (pathname === '/studio' || pathname.startsWith('/studio/')) return true
  if (pathname === '/docs/mcp' || pathname.startsWith('/docs/mcp/')) return true
  if (pathname === '/oauth/github') return true
  if (pathname === '/auth/agents-cli/approve') return true
  if (pathname === '/workspace' || pathname.startsWith('/workspace/')) return true
  if (pathname === '/billing/return') return true
  if (pathname === '/__canvas-performance' || pathname === '/__workflow-development') return true
  return /^\/projects\/[^/]+\/(chapters|books)\//.test(pathname)
}

/** 官网根路径只面向未登录游客；已登录直接进入工作台，并把地址栏落到 /home。已下线路径的历史书签同样落到 /home。 */
function HomeRoute({ authEntry }: { authEntry: LoginView | null }): JSX.Element {
  React.useEffect(() => {
    const pathname = window.location.pathname
    if (pathname === '/' || isRetiredPortalPath(pathname)) spaReplace('/home')
  }, [])

  return <PortalRouter route="home" authEntry={authEntry} />
}

export default function RouteEntrypoint(): JSX.Element {
  const [, refreshRoute] = React.useReducer((value: number) => value + 1, 0)
  const signedIn = useAuth((state) => state.token !== null)

  React.useEffect(() => {
    const handleRouteChange = () => refreshRoute()
    return installPageMediaLifecycle(handleRouteChange)
  }, [])

  const pathname = typeof window === 'undefined' ? '/' : window.location.pathname
  if (isPricingPath(pathname)) {
    return (
      <React.Suspense fallback={<CanvasLoadingScreen fixed />}>
        <PricingRuntimeLazy />
      </React.Suspense>
    )
  }
  const portalRoute = resolvePortalPageRoute(pathname)
  if (portalRoute === 'home') {
    const authEntry = resolvePortalAuthEntry(pathname)
    if (pathname === '/' && !signedIn) {
      return (
        <React.Suspense fallback={<CanvasLoadingScreen fixed />}>
          <LandingPageLazy />
        </React.Suspense>
      )
    }
    return <HomeRoute authEntry={authEntry} />
  }
  if (portalRoute) {
    return (
      <React.Suspense fallback={<CanvasLoadingScreen fixed />}>
        <PortalRuntimeLazy route={portalRoute} />
      </React.Suspense>
    )
  }

  if (!isKnownWorkspacePath(pathname)) {
    return <PortalNotFoundPage />
  }

  return (
    <React.Suspense fallback={<CanvasLoadingScreen fixed />}>
      <WorkspaceRuntimeLazy />
    </React.Suspense>
  )
}
