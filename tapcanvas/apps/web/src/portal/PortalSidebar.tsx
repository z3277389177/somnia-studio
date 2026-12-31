import React from 'react'
import {
  IconArtboard,
  IconBrain,
  IconBraces,
  IconGift,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLibraryPhoto,
  IconMessageCircle,
  IconMicrophone,
  IconMovie,
  IconPlus,
  IconSparkles,
  IconWorld,
  IconX,
} from '@tabler/icons-react'
import { useAuth } from '../auth/store'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import { spaNavigate } from '../utils/spaNavigate'
import { requestAccountCenter } from './accountCenterBridge'
import { openHomeConversation, startHomeConversation, useHomeSessionsStore } from './homeSessionsStore'
import type { PortalRoute } from './PortalHeader'
import { preloadPortalRoute } from './portalRouteModules'
import { SidebarConversations } from './SidebarConversations'
import { SidebarOnboardingProgress } from './SidebarOnboardingProgress'
import './PortalSidebar.css'

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'somnia.portal.sidebar.collapsed'

type SidebarNavItem = Readonly<{
  key: PortalRoute
  label: string
  href: string
  icon: typeof IconMessageCircle
}>

const CREATE_NAV_ITEMS: readonly SidebarNavItem[] = [
  { key: 'home', label: '创作对话', href: '/home', icon: IconMessageCircle },
  { key: 'projects', label: '我的画布', href: '/canvas', icon: IconArtboard },
  { key: 'assets', label: '我的资产库', href: '/assets', icon: IconLibraryPhoto },
  { key: 'world', label: '角色与世界', href: '/world', icon: IconWorld },
  { key: 'voices', label: '音色库', href: '/voices', icon: IconMicrophone },
  { key: 'memory', label: '创作记忆', href: '/memory', icon: IconBrain },
]

const COMMUNITY_NAV_ITEMS: readonly SidebarNavItem[] = [
  { key: 'neo-tv', label: '作品广场', href: '/neo-tv', icon: IconMovie },
]

const INSPIRATION_NAV_ITEMS: readonly SidebarNavItem[] = [
  { key: 'prompts', label: '提示词灵感', href: '/prompts', icon: IconBraces },
  { key: 'skills', label: '技能与模板', href: '/skills', icon: IconSparkles },
]

const NAV_GROUPS: readonly Readonly<{ label: string; items: readonly SidebarNavItem[] }>[] = [
  { label: '创作', items: CREATE_NAV_ITEMS },
  { label: '社区', items: COMMUNITY_NAV_ITEMS },
  { label: '灵感', items: INSPIRATION_NAV_ITEMS },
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
  const token = useAuth((state) => state.token)
  const activeKey = useHomeSessionsStore((state) => state.activeKey)
  const [desktopCollapsed, setCollapsed] = React.useState(readInitialCollapsed)
  const collapsed = desktopCollapsed && !mobileOpen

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

  // 折叠态只留图标；移动端抽屉始终展开，所以仍然展示最近对话。
  const showSessions = Boolean(token) && !collapsed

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
            <SomniaBrandMark className="somnia-sidebar__emblem" size={28} />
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
            aria-label="新建对话"
            title={collapsed ? '新建对话' : undefined}
            onClick={() => {
              onCloseMobile?.()
              startHomeConversation()
            }}
          >
            <IconPlus size={16} stroke={2.2} aria-hidden="true" />
            {!collapsed ? <span>新建对话</span> : null}
          </button>
        </div>

        <div className="somnia-sidebar__scroll">
          <nav className="somnia-sidebar__nav" aria-label="工作台导航">
            {NAV_GROUPS.map((group) => (
              <div className="somnia-sidebar__group" key={group.label}>
                {!collapsed ? <div className="somnia-sidebar__group-label">{group.label}</div> : null}
                {group.items.map(renderNavItem)}
              </div>
            ))}
          </nav>

          {showSessions ? (
            <SidebarConversations
              activeKey={active === 'home' ? activeKey : null}
              onOpen={(sessionKey) => {
                onCloseMobile?.()
                openHomeConversation(sessionKey)
              }}
            />
          ) : null}
        </div>

        {showSessions ? <SidebarOnboardingProgress /> : null}

        <div className="somnia-sidebar__footer">
          <button
            type="button"
            className="somnia-sidebar__reward-card"
            title={collapsed ? '领积分 · 签到邀请' : undefined}
            onClick={() => {
              if (!token) {
                onRequestLogin()
                return
              }
              // 账户入口统一在右上角：这里只请求它的账户菜单打开「赚取积分」页。
              onCloseMobile?.()
              requestAccountCenter('rewards')
            }}
          >
            <span className="somnia-sidebar__reward-main">
              <IconGift size={16} stroke={1.8} aria-hidden="true" />
              {!collapsed ? <span>领积分</span> : null}
            </span>
            {!collapsed ? <span className="somnia-sidebar__reward-badge">签到·邀请</span> : null}
          </button>
        </div>
      </aside>
    </>
  )
}
