import React from 'react'
import { CanvasLoadingScreen } from '../ui/CanvasLoadingScreen'
import { useAuth } from './store'

/**
 * 需要登录的工作台路由的身份闸门：本地没有缓存身份（清过站点数据、换浏览器）而 HttpOnly 会话
 * Cookie 仍在时，先完成一次会话水合再决定去留，避免凭 `!user` 把已登录用户踢回首页；
 * 水合确认未登录才渲染 signedOut。
 */
export function WorkspaceSessionGate({ children, signedOut }: { children: React.ReactNode; signedOut: React.ReactNode }) {
  const user = useAuth((s) => s.user)
  const loading = useAuth((s) => s.loading)
  const hydrate = useAuth((s) => s.hydrate)
  const pending = !user && loading

  React.useEffect(() => {
    if (pending) void hydrate()
  }, [hydrate, pending])

  if (user) return <>{children}</>
  if (loading) return <CanvasLoadingScreen fixed />
  return <>{signedOut}</>
}
