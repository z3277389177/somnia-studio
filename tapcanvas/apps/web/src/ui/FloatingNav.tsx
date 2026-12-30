import React from 'react'
import { AsyncDialogLoading } from './AsyncLoadingFeedback'
import { ActionIcon, Badge, Menu, Tooltip, useMantineColorScheme } from '@mantine/core'
import { IconActivity, IconColumns3, IconCpu, IconDots, IconHistory, IconPalette, IconPlus, IconTopologyStar3, IconUsersGroup } from '@tabler/icons-react'

import { useUIStore } from './uiStore'
import { useRFStore } from '../canvas/store'
import type { CapabilityBayLaunchScope } from './capabilities/CapabilityBayDialog'
import { PanelCard } from './PanelCard'
import { KeyboardShortcutsButton } from './KeyboardShortcutsButton'
import { CanvasFilmDockControl } from '../canvas/film/CanvasFilmDockControl'
import { $ } from '../canvas/i18n'
import { BOTTOM_BAR_LAYOUT_CENTER } from './utils/panelPosition'
import { useAuth } from '../auth/store'
import { useTaskInbox } from './useTaskInbox'
import './FloatingNav.css'

const CapabilityBayDialog = React.lazy(async () => {
  const module = await import('./capabilities/CapabilityBayDialog')
  return { default: module.CapabilityBayDialog }
})

type FloatingNavItemProps = {
  label: string
  /** Visible caption; the accessible name stays `label`. */
  text?: string
  icon: React.ReactNode
  // 仅点击唤起（已去掉 hover 展开）；回调带触发项水平中心，供上方弹出面板居中。
  onClick?: (x: number) => void
  disabled?: boolean
  badge?: string
  tooltipLabel?: string
  active?: boolean
  activeStyle?: React.CSSProperties
}

const FloatingNavItem = React.memo(function FloatingNavItem({
  label,
  text,
  icon,
  onClick,
  badge,
  tooltipLabel,
  active = false,
  disabled = false,
  activeStyle,
}: FloatingNavItemProps): JSX.Element {
  return (
    <div
      className="floating-nav-item-wrap"
      style={{ position: 'relative' }}
      data-ux-floating
    >
      <Tooltip
        className="floating-nav-item-tooltip"
        label={tooltipLabel}
        position="top"
        withArrow
        disabled={!tooltipLabel || Boolean(text)}
      >
        <button
          className="floating-nav-item"
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            onClick?.(r.left + r.width / 2)
          }}
          style={active ? activeStyle : undefined}
        >
          {icon}
          {text ? <span className="floating-nav-item-label">{text}</span> : null}
        </button>
      </Tooltip>
      {badge ? (
        <Badge
          className="floating-nav-item-badge"
          color="gray"
          size="xs"
          variant="light"
          style={{ position: 'absolute', top: -6, right: -6, borderRadius: 999 }}
        >
          {badge}
        </Badge>
      ) : null}
    </div>
  )
})

export default function FloatingNav({ className }: { className?: string }): JSX.Element {
  const [capabilityBayOpened, setCapabilityBayOpened] = React.useState(false)
  const capabilityBayOpenRequest = useUIStore((state) => state.capabilityBayOpenRequest)
  const clearCapabilityBayOpenRequest = useUIStore((state) => state.clearCapabilityBayOpenRequest)
  const viewOnly = useUIStore((state) => state.viewOnly)
  const activePanel = useUIStore((state) => state.activePanel)
  const setActivePanel = useUIStore((state) => state.setActivePanel)
  const setPanelAnchorX = useUIStore((state) => state.setPanelAnchorX)
  const userId = useAuth((state) => state.user?.sub == null ? null : String(state.user.sub))
  const currentProjectId = useUIStore((state) => state.currentProject?.id ?? '')
  const currentFlow = useUIStore((state) => state.currentFlow)
  const currentChapter = useUIStore((state) => state.currentChapter)
  const canvasProvenanceKey = useRFStore((state) => state.graphProvenanceKey)
  const launchScope = React.useMemo<CapabilityBayLaunchScope | null>(() => {
    if (!capabilityBayOpened) return null
    const selectedGroupIds = useRFStore.getState().nodes.flatMap((node) => (
      node.type === 'groupNode' && node.selected ? [node.id] : []
    ))
    if (currentChapter) {
      if (!currentChapter.projectId || !currentChapter.chapterId || (currentProjectId && currentChapter.projectId !== currentProjectId)) return null
      return {
        projectId: currentChapter.projectId,
        chapterId: currentChapter.chapterId,
        selectedGroupIds: canvasProvenanceKey === `chapter:${currentChapter.chapterId}` ? selectedGroupIds : [],
      }
    }
    if (
      !currentProjectId
      || currentFlow.source !== 'server'
      || currentFlow.ownerType !== 'project'
      || currentFlow.ownerId !== currentProjectId
      || !currentFlow.id
    ) return null
    return {
      projectId: currentProjectId,
      canvasFlowId: currentFlow.id,
      selectedGroupIds: canvasProvenanceKey === `flow:${currentFlow.id}` ? selectedGroupIds : [],
    }
  }, [capabilityBayOpened, canvasProvenanceKey, currentChapter, currentFlow, currentProjectId])
  const taskInbox = useTaskInbox(userId, Boolean(userId))
  const { colorScheme } = useMantineColorScheme()
  const isDark = colorScheme !== 'light'
  const activeItemBackground = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(16, 16, 19, 0.06)'
  const activeItemColor = '#f4f4f5'
  const activeItemBorder = isDark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(16,16,19,0.14)'
  const activeItemShadow = isDark ? 'inset 0 1px 0 rgba(255,255,255,0.08), 0 8px 18px rgba(0,0,0,0.28)' : '0 10px 18px rgba(17,18,21,0.14)'
  const activeItemStyle = React.useMemo<React.CSSProperties>(() => ({
    background: activeItemBackground,
    color: activeItemColor,
    border: activeItemBorder,
    boxShadow: activeItemShadow,
  }), [activeItemBackground, activeItemBorder, activeItemShadow])

  React.useEffect(() => {
    if (!capabilityBayOpenRequest) return
    setCapabilityBayOpened(true)
  }, [capabilityBayOpenRequest])

  const closeCapabilityBay = React.useCallback(() => {
    setCapabilityBayOpened(false)
    clearCapabilityBayOpenRequest()
  }, [clearCapabilityBayOpenRequest])

  // 记录触发项的水平中心，供上方弹出的面板居中对齐（点击时设置）。
  const anchorFrom = React.useCallback((e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setPanelAnchorX(r.left + r.width / 2)
  }, [setPanelAnchorX])

  const navClassName = ['floating-nav', 'floating-nav--bottom', className].filter(Boolean).join(' ')
  const inboxBadge = taskInbox.unreadCount > 0 ? (taskInbox.unreadCount > 99 ? '99+' : String(taskInbox.unreadCount)) : undefined
  const inWorkflowGroup = activePanel === 'template' || activePanel === 'history'

  return (
    <div className={navClassName} style={{ position: 'fixed', bottom: 18, left: BOTTOM_BAR_LAYOUT_CENTER, transform: 'translateX(-50%)', zIndex: 300, transition: 'left 220ms ease' }} data-ux-floating data-tour="floating-nav">
      <PanelCard className="floating-nav-card" padding="compact" data-ux-floating>
        <div className="floating-nav-stack">
          <CanvasFilmDockControl />
          <div className="floating-nav-divider" />
          <button
            className="floating-nav-add floating-nav-add--labeled"
            type="button"
            aria-label={$('添加节点')}
            disabled={viewOnly}
            data-active={activePanel === 'add' ? 'true' : 'false'}
            onClick={(e) => {
              anchorFrom(e)
              setActivePanel(activePanel === 'add' ? null : 'add')
            }}
            data-ux-floating
            data-tour="add-button">
            <IconPlus className="floating-nav-add-icon" size={17} stroke={2.2} />
            <span className="floating-nav-item-label">{$('添加')}</span>
          </button>
          <div className="floating-nav-divider" />
          <FloatingNavItem
            label="风格库"
            text="风格"
            disabled={viewOnly}
            icon={<IconPalette className="floating-nav-item-icon" size={18} />}
            tooltipLabel="风格库"
            onClick={(x) => {
              setPanelAnchorX(x)
              setActivePanel(activePanel === 'style-library' ? null : 'style-library')
            }}
            active={activePanel === 'style-library'}
            activeStyle={activeItemStyle}
          />
          <FloatingNavItem
            label="角色库"
            text="角色"
            disabled={viewOnly}
            icon={<IconUsersGroup className="floating-nav-item-icon" size={18} />}
            tooltipLabel="角色库"
            onClick={(x) => {
              setPanelAnchorX(x)
              setActivePanel(activePanel === 'character-library' ? null : 'character-library')
            }}
            active={activePanel === 'character-library'}
            activeStyle={activeItemStyle}
          />
          <div className="floating-nav-divider" />
          <Menu className="floating-nav-more" position="top-end" offset={10} withinPortal shadow="md" radius={10} trigger="click"
            middlewares={{ flip: true, shift: true }}>
            <Menu.Target>
              <button className="floating-nav-item floating-nav-more__trigger" type="button" aria-label="更多" data-ux-floating
                data-active={capabilityBayOpened || inWorkflowGroup || activePanel === 'generation-history' || activePanel === 'task-inbox'
                  || activePanel === 'visual-direction-studio' ? 'true' : 'false'}>
                <IconDots className="floating-nav-item-icon" size={18} />
                <span className="floating-nav-item-label">更多</span>
              </button>
            </Menu.Target>
            <Menu.Dropdown className="floating-nav-more__dropdown">
              <Menu.Item className="floating-nav-more__item" leftSection={<IconColumns3 size={16} />} disabled={viewOnly || !currentProjectId}
                onClick={() => { setActivePanel(activePanel === 'visual-direction-studio' ? null : 'visual-direction-studio') }}>
                视觉方向
              </Menu.Item>
              <Menu.Item className="floating-nav-more__item" leftSection={<IconCpu size={16} />}
                onClick={() => {
                  clearCapabilityBayOpenRequest()
                  setCapabilityBayOpened(true)
                }}>
                Agent 配置
              </Menu.Item>
              <Menu.Item className="floating-nav-more__item" leftSection={<IconTopologyStar3 size={16} />}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  setPanelAnchorX(r.left + r.width / 2)
                  setActivePanel(inWorkflowGroup ? null : 'template')
                }}>
                {$('工作流')}
              </Menu.Item>
              <Menu.Item className="floating-nav-more__item" leftSection={<IconHistory size={16} />}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  setPanelAnchorX(r.left + r.width / 2)
                  setActivePanel(activePanel === 'generation-history' ? null : 'generation-history')
                }}>
                生成历史
              </Menu.Item>
              <Menu.Item className="floating-nav-more__item" leftSection={<IconActivity size={16} />} rightSection={inboxBadge ? <Badge size="xs" variant="light">{inboxBadge}</Badge> : null}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  setPanelAnchorX(r.left + r.width / 2)
                  setActivePanel(activePanel === 'task-inbox' ? null : 'task-inbox')
                }}>
                创作动态
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <div className="floating-nav-divider floating-nav-divider--bottom" />
          {/* 键盘快捷键「?」：从 CanvasBottomControls 独立浮动按钮合并至此。 */}
          <KeyboardShortcutsButton />
        </div>
      </PanelCard>
      {capabilityBayOpened ? (
        <React.Suspense fallback={<AsyncDialogLoading onClose={closeCapabilityBay} />}>
          <CapabilityBayDialog
            opened
            projectId={currentProjectId}
            launchScope={launchScope}
            focusRequest={capabilityBayOpenRequest}
            onClose={closeCapabilityBay}
          />
        </React.Suspense>
      ) : null}
    </div>
  )
}
