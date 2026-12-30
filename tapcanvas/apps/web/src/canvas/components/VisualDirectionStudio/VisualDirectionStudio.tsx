import React from 'react'
import { ActionIcon, Badge, Group, Modal, SegmentedControl, Text } from '@mantine/core'
import { IconColumns3, IconX } from '@tabler/icons-react'
import { useUIStore } from '../../../ui/uiStore'
import { CastingBoardView } from './CastingBoardView'
import { DirectionCompareView } from './DirectionCompareView'
import { useVisualDirectionStudio, type VisualDirectionView } from './useVisualDirectionStudio'
import './VisualDirectionStudio.css'

export const VISUAL_DIRECTION_STUDIO_PANEL = 'visual-direction-studio' as const

const VIEW_OPTIONS: Array<{ value: VisualDirectionView; label: string }> = [
  { value: 'casting', label: '定妆板' },
  { value: 'direction', label: '视觉方向' },
]

export default function VisualDirectionStudio(): JSX.Element | null {
  const activePanel = useUIStore((state) => state.activePanel)
  const setActivePanel = useUIStore((state) => state.setActivePanel)
  const projectId = useUIStore((state) => String(state.currentProject?.id || '').trim())
  const mounted = activePanel === VISUAL_DIRECTION_STUDIO_PANEL && Boolean(projectId)
  const studio = useVisualDirectionStudio(mounted)

  if (!projectId) return null

  return (
    <Modal
      className="vds-modal"
      opened={mounted}
      onClose={() => setActivePanel(null)}
      withCloseButton={false}
      transitionProps={{ duration: 180, timingFunction: 'ease' }}
      padding={0}
      radius="var(--tc-radius-modal)"
      size="min(1180px, calc(100vw - 32px))"
      zIndex={1200}
    >
      <div className="vds" data-testid="visual-direction-studio">
        <header className="vds__header">
          <Group className="vds__heading" gap={10} wrap="nowrap">
            <span className="vds__heading-icon">
              <IconColumns3 size={16} />
            </span>
            <Text className="vds__title" size="sm" fw={700}>视觉方向工作室</Text>
            <Badge className="vds__project" size="xs" variant="light" color="gray" radius="sm">
              {studio.projectName || '当前项目'}
            </Badge>
          </Group>
          <SegmentedControl
            className="vds__view-switch"
            size="xs"
            radius="sm"
            value={studio.view}
            onChange={(value) => studio.setView(value as VisualDirectionView)}
            data={VIEW_OPTIONS}
          />
          <Group className="vds__header-actions" gap={6} wrap="nowrap">
            <ActionIcon
              className="vds__close"
              variant="subtle"
              color="gray"
              size="sm"
              aria-label="关闭视觉方向工作室"
              onClick={() => setActivePanel(null)}
            >
              <IconX size={18} />
            </ActionIcon>
          </Group>
        </header>
        <div className="vds__body">
          {studio.view === 'casting' ? <CastingBoardView studio={studio} /> : <DirectionCompareView studio={studio} />}
        </div>
      </div>
    </Modal>
  )
}
