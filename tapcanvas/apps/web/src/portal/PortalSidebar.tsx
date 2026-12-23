import React from 'react'
import {
  IconBraces,
  IconFolders,
  IconGift,
  IconHome,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLogin2,
  IconMovie,
  IconPlus,
  IconSparkles,
  IconX,
} from '@tabler/icons-react'
import { upsertProject } from '../api/server'
import { useAuth } from '../auth/store'
import { useActiveTeamId } from '../ui/team/activeTeam'
import { toast } from '../ui/toast'
import { buildStudioUrl } from '../utils/appRoutes'
import { spaNavigate } from '../utils/spaNavigate'
import { useRouteNavigationLease } from '../utils/useRouteNavigationLease'
import { ChangelogLauncher } from './changelog/ChangelogLauncher'
import type { PortalRoute } from './PortalHeader'
import { preloadPortalRoute } from './portalRouteModules'
import './PortalSidebar.css'

const PortalAccountRuntime = React.lazy(() => import('./PortalAccountRuntime'))

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'somnia.portal.sidebar.collapsed'

type SidebarNavItem = Readonly<{
  key: PortalRoute
  label: string
  href: string
  icon: typeof IconHome
}>

const PRIMARY_NAV_ITEMS: readonly SidebarNavItem[] = [
  { key: 'home', label: '创作工作台', href: '/home', icon: IconHome },
  { key: 'projects', label: '项目管理', href: '/canvas', icon: IconFolders },
  { key: 'neo-tv', label: '作品广场', href: '/neo-tv', icon: IconMovie },
]

const INSPIRATION_NAV_ITEMS: readonly SidebarNavItem[] = [
  { key: 'prompts', label: '提示词灵感', href: '/prompts', icon: IconBraces },
  { key: 'skills', label: '技能与模板', href: '/skills', icon: IconSparkles },
]

function navigatePortalRoute(href: string): void {
  if (typeof document === 'undefined') return
  spaNavigate(href)
}

function readInitialCollapsed(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function SomniaBrandMark({ size = 18 }: { size?: number }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 2.75L14.55 8.55L20.5 10.6L14.8 13.45L12.85 20.75L9.9 14.35L3.5 12.1L9.45 9.3L12 2.75Z"
        fill="url(#somnia-mark-grad)"
      />
      <circle cx="17.8" cy="5.8" r="1.45" fill="#E6B86A" />
      <defs>
        <linearGradient id="somnia-mark-grad" x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#AEB6C8" />
        </linearGradient>
      </defs>
    </svg>
  )
}

export type PortalSidebarProps = {
  active: PortalRoute
  mobileOpen?: boolean
  onCloseMobile?: () => void
  onNavigate?: (href: string) => void
  onRequestLogin: () => void
}

export function PortalSidebar({
  active,
  mobileOpen = false,
  onCloseMobile,
  onNavigate,
  onRequestLogin,
}: PortalSidebarProps): JSX.Element {
  const auth = useAuth()
  const activeTeamId = useActiveTeamId()
  const acquireRouteNavigationLease = useRouteNavigationLease()
  const [collapsed, setCollapsed] = React.useState(readInitialCollapsed)
  const [creatingCanvas, setCreatingCanvas] = React.useState(false)

  const toggleCollapsed = React.useCallback((): void => {
    setCollapsed((current) => {
      const next = !current
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? '1' : '0')
      } catch {
        // 忽略受限环境下的存储异常
      }
      return next
    })
  }, [])

  const navigate = React.useCallback((href: string): void => {
    onCloseMobile?.()
    if (onNavigate) {
      onNavigate(href)
      return
    }
    navigatePortalRoute(href)
  }, [onCloseMobile, onNavigate])

  const handleCreateCanvas = React.useCallback(async (): Promise<void> => {
    if (creatingCanvas) return
    if (!auth.token) {
      onCloseMobile?.()
      onRequestLogin()
      return
    }
    const navigationLease = acquireRouteNavigationLease()
    setCreatingCanvas(true)
    try {
      const project = await upsertProject({
        name: '未命名画布',
        ...(activeTeamId ? { teamId: activeTeamId } : {}),
      })
      if (!navigationLease.isCurrent()) return
      onCloseMobile?.()
      const studioHref = buildStudioUrl({
        projectId: project.id,
        ownerType: 'project',
        ownerId: project.id,
      })
      if (onNavigate) {
        onNavigate(studioHref)
      } else {
        spaNavigate(studioHref)
      }
    } catch (reason: unknown) {
      toast(reason instanceof Error && reason.message.trim() ? reason.message : '新建画布失败', 'error')
    } finally {
      setCreatingCanvas(false)
    }
  }, [acquireRouteNavigationLease, activeTeamId, auth.token, creatingCanvas, onCloseMobile, onNavigate, onRequestLogin])

  const renderNavItem = (item: SidebarNavItem): JSX.Element => {
    const ItemIcon = item.icon
    const isActive = item.key === active
    return (
      <button
        key={item.key}
        type="button"
        className={`somnia-sidebar__item${isActive ? ' is-active' : ''}`}
        aria-current={isActive ? 'page' : undefined}
        title={collapsed ? item.label : undefined}
        onPointerEnter={() => {
          void preloadPortalRoute(item.key).catch(() => {})
        }}
        onFocus={() => {
          void preloadPortalRoute(item.key).catch(() => {})
        }}
        onClick={() => navigate(item.href)}
      >
        <ItemIcon className="somnia-sidebar__item-icon" size={17} stroke={1.75} aria-hidden="true" />
        {!collapsed ? <span className="somnia-sidebar__item-label">{item.label}</span> : null}
      </button>
    )
  }

  return (
    <>
      <div
        className={`somnia-sidebar-backdrop${mobileOpen ? ' is-open' : ''}`}
        aria-hidden={!mobileOpen}
        onClick={onCloseMobile}
      />
      <aside
        className={`somnia-sidebar${collapsed ? ' is-collapsed' : ''}${mobileOpen ? ' is-mobile-open' : ''}`}
        aria-label="Somnia Studio 主导航"
      >
        <div className="somnia-sidebar__header">
          <button
            type="button"
            className="somnia-sidebar__brand"
            aria-label="Somnia Studio 织梦工坊首页"
            onClick={() => navigate('/home')}
          >
            <span className="somnia-sidebar__emblem">
              <SomniaBrandMark size={17} />
            </span>
            {!collapsed ? (
              <span className="somnia-sidebar__brand-copy">
                <span className="somnia-sidebar__brand-title">Somnia Studio</span>
                <span className="somnia-sidebar__brand-sub">织梦工坊</span>
              </span>
            ) : null}
          </button>

          <button
            type="button"
            className="somnia-sidebar__collapse-btn"
            aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
            title={collapsed ? '展开侧边栏' : '收起侧边栏'}
            onClick={toggleCollapsed}
          >
            {collapsed
              ? <IconLayoutSidebarLeftExpand size={17} stroke={1.7} />
              : <IconLayoutSidebarLeftCollapse size={17} stroke={1.7} />}
          </button>

          {mobileOpen && onCloseMobile ? (
            <button
              type="button"
              className="somnia-mobile-bar__menu"
              aria-label="关闭导航"
              onClick={onCloseMobile}
            >
              <IconX size={17} stroke={1.8} />
            </button>
          ) : null}
        </div>

        <div className="somnia-sidebar__cta-wrap">
          <button
            type="button"
            className="somnia-sidebar__cta"
            disabled={creatingCanvas}
            aria-label="新建画布"
            title={collapsed ? '新建画布' : undefined}
            onClick={() => void handleCreateCanvas()}
          >
            <IconPlus size={16} stroke={2.2} aria-hidden="true" />
            {!collapsed ? <span>{creatingCanvas ? '创建中…' : '新建画布'}</span> : null}
          </button>
        </div>

        <nav className="somnia-sidebar__nav" aria-label="工作台导航">
          <div className="somnia-sidebar__group">
            {PRIMARY_NAV_ITEMS.map(renderNavItem)}
          </div>

          <div className="somnia-sidebar__group">
            {!collapsed ? <div className="somnia-sidebar__group-label">灵感</div> : null}
            {INSPIRATION_NAV_ITEMS.map(renderNavItem)}
          </div>
        </nav>

        <div className="somnia-sidebar__footer">
          {auth.token ? (
            <React.Suspense fallback={<span className="neo-portal-header__account-loading" aria-hidden="true" />}>
              <PortalAccountRuntime
                variant="sidebar"
                collapsed={collapsed}
                onRequestLogin={onRequestLogin}
              />
            </React.Suspense>
          ) : (
            <div className="somnia-sidebar__account-stack">
              <button
                type="button"
                className="somnia-sidebar__reward-card"
                title={collapsed ? '领积分 · 签到邀请' : undefined}
                onClick={onRequestLogin}
              >
                <span className="somnia-sidebar__reward-main">
                  <IconGift size={16} stroke={1.8} aria-hidden="true" />
                  {!collapsed ? <span>领积分</span> : null}
                </span>
                {!collapsed ? <span className="somnia-sidebar__reward-badge">签到·邀请</span> : null}
              </button>
              <button
                type="button"
                className="somnia-sidebar__login-btn"
                title={collapsed ? '登录' : undefined}
                onClick={onRequestLogin}
              >
                <IconLogin2 size={16} stroke={1.8} aria-hidden="true" />
                {!collapsed ? <span>登录 / 注册</span> : null}
              </button>
            </div>
          )}

          <div className="somnia-sidebar__meta-row">
            <div className="somnia-sidebar__meta-group">
              <ChangelogLauncher />
              {!collapsed ? <span>更新日志</span> : null}
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}
