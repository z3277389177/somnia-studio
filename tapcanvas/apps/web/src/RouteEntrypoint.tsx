import React from 'react'
import { PortalRouter, resolvePortalAuthEntry, resolvePortalPageRoute } from './portal/PortalRouter'
import { CanvasLoadingScreen } from './ui/CanvasLoadingScreen'
import { installPageMediaLifecycle } from './utils/mediaPlayback'
import { isPricingPath } from './utils/spaNavigate'

const PortalRuntimeLazy = React.lazy(() => import('./runtime/PortalRuntime'))
const WorkspaceRuntimeLazy = React.lazy(() => import('./runtime/WorkspaceRuntime'))
const PricingRuntimeLazy = React.lazy(() => import('./runtime/PricingRuntime'))

export default function RouteEntrypoint(): JSX.Element {
  const [, refreshRoute] = React.useReducer((value: number) => value + 1, 0)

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
    return <PortalRouter route={portalRoute} authEntry={resolvePortalAuthEntry(pathname)} />
  }
  if (portalRoute) {
    return (
      <React.Suspense fallback={<CanvasLoadingScreen fixed />}>
        <PortalRuntimeLazy route={portalRoute} />
      </React.Suspense>
    )
  }

  return (
    <React.Suspense fallback={<CanvasLoadingScreen fixed />}>
      <WorkspaceRuntimeLazy />
    </React.Suspense>
  )
}
