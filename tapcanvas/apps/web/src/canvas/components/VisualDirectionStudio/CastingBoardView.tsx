import React from 'react'
import { Badge, Button, Center, Group, Loader, SegmentedControl, Text } from '@mantine/core'
import { IconArrowsLeftRight, IconBan, IconCheck, IconMicrophone, IconPlus, IconUsersGroup, IconUserSquare, IconX } from '@tabler/icons-react'
import { ManagedImage } from '../../../domain/resource-runtime/components/ManagedImage'
import {
  CASTING_BOARD_GROUPS,
  type CastingBoardAsset,
  type CharacterCastingBoard,
} from './visualDirectionModel'
import type { VisualDirectionStudioModel } from './useVisualDirectionStudio'

const BOARD_VIEWS = [
  { slot: 'faceViews.0', label: '面部 · 正面' },
  { slot: 'faceViews.1', label: '面部 · 侧面' },
  { slot: 'fullBodyViews.0', label: '全身 · 正面' },
  { slot: 'fullBodyViews.1', label: '全身 · 背面' },
] as const

function readData(asset: CastingBoardAsset): Record<string, unknown> | null {
  const data = asset.asset.latestVersion?.data
  return data && typeof data === 'object' ? data as Record<string, unknown> : null
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function readStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(readText).filter(Boolean) : []
}

function AssetThumb({
  item,
  selected,
  onClick,
  ownerKey,
}: {
  item: CastingBoardAsset
  selected: boolean
  onClick: () => void
  ownerKey: string
}) {
  return (
    <button
      type="button"
      className="vds-thumb"
      data-selected={selected}
      aria-pressed={selected}
      onClick={onClick}
    >
      {item.imageUrl ? (
        <ManagedImage
          className="vds-thumb__image"
          src={item.imageUrl}
          alt={item.asset.name}
          ownerSurface="asset-library"
          ownerRequestKey={`visual-direction-studio:${ownerKey}:${item.asset.id}`}
          priority="visible"
        />
      ) : (
        <Center className="vds-thumb__placeholder">
          {item.groupId === 'voice' ? <IconMicrophone size={18} /> : <IconUserSquare size={18} />}
        </Center>
      )}
      {item.approved ? (
        <span className="vds-thumb__approved" aria-label="已确认">
          <IconCheck size={11} stroke={3} />
        </span>
      ) : null}
    </button>
  )
}

function FactList({ title, items, tone }: { title: string; items: readonly string[]; tone: 'anchor' | 'drift' }) {
  return (
    <section className="vds-facts__section">
      <Text className="vds-facts__title" size="xs" c="dimmed">{title}</Text>
      {items.length ? (
        <ol className={`vds-facts__list vds-facts__list--${tone}`}>
          {items.map((item, index) => (
            <li key={`${index}:${item}`} className="vds-facts__item">
              {tone === 'drift' ? <IconBan size={13} className="vds-facts__item-icon" /> : null}
              <span>{item}</span>
            </li>
          ))}
        </ol>
      ) : (
        <Text size="xs" c="dimmed" className="vds-facts__empty">未声明</Text>
      )}
    </section>
  )
}

function AssetFacts({ item }: { item: CastingBoardAsset }) {
  const data = readData(item)
  const profileVersion = readText(data?.characterProfileVersion)
  const roleNames = readStringList(data?.characterRoleNames)
  const voiceCharacter = readText(data?.voiceCharacter) || readText(data?.voiceId)
  return (
    <div className="vds-facts">
      <Group className="vds-facts__meta" gap={6} wrap="wrap">
        <Badge size="xs" variant="light" color="gray" radius="sm">{item.roleLabel}</Badge>
        {item.approvalLabel ? (
          <Badge size="xs" variant="light" color={item.approved ? 'teal' : 'orange'} radius="sm">{item.approvalLabel}</Badge>
        ) : null}
        {profileVersion ? <Badge size="xs" variant="outline" color="gray" radius="sm">资料 {profileVersion}</Badge> : null}
      </Group>

      {item.stateLabel ? (
        <section className="vds-facts__section">
          <Text className="vds-facts__title" size="xs" c="dimmed">状态说明</Text>
          <Text className="vds-facts__state" size="sm">{item.stateLabel}</Text>
        </section>
      ) : null}

      {item.groupId === 'ensemble' && roleNames.length ? (
        <section className="vds-facts__section">
          <Text className="vds-facts__title" size="xs" c="dimmed">出场角色</Text>
          <Group gap={4} wrap="wrap">
            {roleNames.map((name) => (
              <Badge key={name} size="xs" variant="outline" color="gray" radius="sm" leftSection={<IconUsersGroup size={11} />}>{name}</Badge>
            ))}
          </Group>
        </section>
      ) : null}

      {item.groupId === 'voice' && voiceCharacter ? (
        <section className="vds-facts__section">
          <Text className="vds-facts__title" size="xs" c="dimmed">声音角色</Text>
          <Text className="vds-facts__state" size="sm">{voiceCharacter}</Text>
        </section>
      ) : null}

      {item.identityBoard ? (
        <section className="vds-facts__section">
          <Text className="vds-facts__title" size="xs" c="dimmed">四视图定妆合同</Text>
          <div className="vds-views">
            {BOARD_VIEWS.map((view) => (
              <span key={view.slot} className="vds-views__tile">
                <IconCheck size={13} stroke={2.4} />
                {view.label}
              </span>
            ))}
          </div>
          <Group className="vds-flags" gap={4} wrap="wrap">
            {item.identityBoard.flags.map((flag) => (
              <Badge
                key={flag.key}
                size="xs"
                variant="outline"
                color="gray"
                radius="sm"
                className="vds-flags__flag"
                data-met={flag.value}
                leftSection={flag.value ? <IconCheck size={11} /> : <IconX size={11} />}
              >
                {flag.label}
              </Badge>
            ))}
          </Group>
        </section>
      ) : null}

      <FactList title="身份锚点" items={item.identityAnchors} tone="anchor" />
      <FactList title="禁止漂移" items={item.prohibitedDrift} tone="drift" />
    </div>
  )
}

function BoardPanel({ board, studio }: { board: CharacterCastingBoard; studio: VisualDirectionStudioModel }) {
  const groupItems = board.groups[studio.activeGroupId]
  const [focusedAssetId, setFocusedAssetId] = React.useState('')
  React.useEffect(() => { setFocusedAssetId('') }, [board.key, studio.activeGroupId])
  const focused = groupItems.find((item) => item.asset.id === focusedAssetId) ?? groupItems.find((item) => item.imageUrl) ?? groupItems[0] ?? null
  const totalStates = board.groups.costume.length + board.groups.pose.length + board.groups.ensemble.length

  return (
    <>
      <div className="vds-casting__head">
        <div className="vds-casting__head-copy">
          <Text className="vds-casting__name" size="lg" fw={700} lineClamp={1}>{board.name}</Text>
          <Group gap={6} wrap="wrap">
            <Badge size="xs" variant="light" color="gray" radius="sm">{board.groups.default.length} 个身份锚</Badge>
            <Badge size="xs" variant="light" color="gray" radius="sm">{totalStates} 个状态</Badge>
          </Group>
        </div>
        <Group gap={8} wrap="nowrap">
          <Button
            className="vds-btn-secondary"
            size="compact-sm"
            variant="default"
            color="gray"
            leftSection={<IconArrowsLeftRight size={14} />}
            disabled={!board.anchor?.imageUrl}
            onClick={() => studio.compareWithCharacter(board.key)}
          >
            对比视觉方向
          </Button>
          <Button
            className="vds-btn-primary"
            size="compact-sm"
            leftSection={<IconPlus size={14} />}
            disabled={!focused?.imageUrl || studio.viewOnly}
            onClick={() => { if (focused) studio.applyAssetToCanvas(focused.asset) }}
          >
            应用到画布
          </Button>
        </Group>
      </div>

      <SegmentedControl
        className="vds-casting__groups"
        size="xs"
        radius="sm"
        value={studio.activeGroupId}
        onChange={(value) => studio.setActiveGroupId(value as typeof studio.activeGroupId)}
        data={CASTING_BOARD_GROUPS.map((group) => ({
          value: group.id,
          label: (
            <span className="vds-casting__group-label">
              {group.label}
              <span className="vds-casting__group-count">{board.groups[group.id].length}</span>
            </span>
          ),
        }))}
      />

      {groupItems.length === 0 ? (
        <Center className="vds-casting__empty">
          <Text size="xs" c="dimmed">
            {studio.activeGroupId === 'default' ? '该角色还没有身份锚资产' : `暂无${CASTING_BOARD_GROUPS.find((group) => group.id === studio.activeGroupId)?.label}资产`}
          </Text>
        </Center>
      ) : (
        <div className="vds-casting__strip" role="tablist" aria-label="状态切换">
          {groupItems.map((item) => (
            <AssetThumb
              key={item.asset.id}
              item={item}
              selected={item.asset.id === focused?.asset.id}
              onClick={() => setFocusedAssetId(item.asset.id)}
              ownerKey={board.key}
            />
          ))}
        </div>
      )}

      {focused ? (
        <div className="vds-board">
          <figure className="vds-board__hero">
            {focused.imageUrl ? (
              <ManagedImage
                className="vds-board__hero-image"
                src={focused.imageUrl}
                alt={focused.asset.name}
                ownerSurface="asset-library"
                ownerRequestKey={`visual-direction-studio-hero:${board.key}:${focused.asset.id}`}
                priority="critical"
              />
            ) : (
              <Center className="vds-board__hero-placeholder">
                {focused.groupId === 'voice' ? <IconMicrophone size={40} /> : <IconUserSquare size={40} />}
              </Center>
            )}
            <figcaption className="vds-board__caption">
              <Text size="xs" fw={600} lineClamp={1}>{focused.asset.name}</Text>
              <Text size="xs" c="dimmed" className="vds-board__version">V{focused.asset.currentVersion}</Text>
            </figcaption>
          </figure>
          <AssetFacts item={focused} />
        </div>
      ) : null}
    </>
  )
}

export function CastingBoardView({ studio }: { studio: VisualDirectionStudioModel }): JSX.Element {
  const boards = studio.boards
  return (
    <div className="vds-casting">
      <aside className="vds-casting__rail" role="listbox" aria-label="角色">
        {studio.loadingAssets && boards.length === 0 ? (
          <Center className="vds-casting__rail-state"><Loader size="sm" /></Center>
        ) : boards.length === 0 ? (
          <Text className="vds-casting__rail-state" size="xs" c="dimmed">暂无角色资产</Text>
        ) : boards.map((board) => (
          <button
            key={board.key}
            type="button"
            role="option"
            aria-selected={board.key === studio.selectedBoard?.key}
            className="vds-casting__character"
            data-selected={board.key === studio.selectedBoard?.key}
            onClick={() => studio.selectCharacter(board.key)}
          >
            <span className="vds-casting__character-thumb">
              {board.coverUrl ? (
                <ManagedImage
                  className="vds-casting__character-image"
                  src={board.coverUrl}
                  alt={board.name}
                  ownerSurface="asset-library"
                  ownerRequestKey={`visual-direction-studio-rail:${board.key}`}
                  priority="visible"
                />
              ) : (
                <IconUserSquare size={18} />
              )}
            </span>
            <span className="vds-casting__character-copy">
              <Text size="xs" fw={600} lineClamp={1}>{board.name}</Text>
              <Text size="xs" c="dimmed" className="vds-casting__character-meta">
                {board.groups.default.length + board.groups.costume.length + board.groups.pose.length + board.groups.ensemble.length}
              </Text>
            </span>
          </button>
        ))}
      </aside>
      <section className="vds-casting__main">
        {studio.assetsError ? (
          <Center className="vds-casting__empty">
            <Group gap={8}>
              <Text size="xs" c="red">{studio.assetsError}</Text>
              <Button size="compact-xs" variant="subtle" onClick={() => { void studio.loadAssets() }}>重新加载</Button>
            </Group>
          </Center>
        ) : studio.selectedBoard ? (
          <BoardPanel board={studio.selectedBoard} studio={studio} />
        ) : (
          <Center className="vds-casting__empty">
            <Text size="xs" c="dimmed">
              {studio.loadingAssets ? '正在读取项目角色资产…' : '当前项目还没有带身份锚的角色资产，先在角色库或素材库添加'}
            </Text>
          </Center>
        )}
      </section>
    </div>
  )
}
