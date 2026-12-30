import React from 'react'
import { Badge, Button, Divider, Group, SegmentedControl, Select, Text } from '@mantine/core'
import { openConfirmModal } from '@mantine/modals'
import { IconCheck, IconLock, IconSparkles } from '@tabler/icons-react'
import { ManagedImage } from '../../../domain/resource-runtime/components/ManagedImage'
import {
  MAX_COMPARE_CANDIDATES,
  VISUAL_DIRECTION_SOURCE_LABELS,
  filterVisualDirectionCandidates,
  type VisualDirectionCandidate,
  type VisualDirectionCandidateSource,
  type VisualDirectionLockTarget,
} from './visualDirectionModel'
import type { VisualDirectionStudioModel } from './useVisualDirectionStudio'

const SOURCE_FILTERS: Array<{ value: 'all' | VisualDirectionCandidateSource; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'canvas', label: VISUAL_DIRECTION_SOURCE_LABELS.canvas },
  { value: 'material', label: VISUAL_DIRECTION_SOURCE_LABELS.material },
  { value: 'preset', label: VISUAL_DIRECTION_SOURCE_LABELS.preset },
  { value: 'generated', label: VISUAL_DIRECTION_SOURCE_LABELS.generated },
]

const LOCK_TARGETS: Array<{ value: VisualDirectionLockTarget; label: string; lockLabel: string }> = [
  { value: 'project', label: '项目风格', lockLabel: '锁定为项目风格' },
  { value: 'chapter', label: '本章风格', lockLabel: '锁定为本章风格' },
  { value: 'lookBible', label: '视觉圣经', lockLabel: '编译为项目视觉圣经' },
]

function CompareColumn({
  candidate,
  order,
  resultUrl,
  anchorImageUrl,
  focused,
  onFocus,
}: {
  candidate: VisualDirectionCandidate
  order: number
  resultUrl: string
  anchorImageUrl: string
  focused: boolean
  onFocus: () => void
}) {
  return (
    <article
      className="vds-compare__col"
      data-focused={focused}
      onClick={onFocus}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onFocus() } }}
      aria-label={`方案 ${order}：${candidate.title}`}
    >
      <header className="vds-compare__head">
        <span className="vds-compare__order">{order}</span>
        <Text className="vds-compare__title" size="xs" fw={600} lineClamp={1}>{candidate.title}</Text>
        <Badge size="xs" variant="light" color="gray" radius="sm">{VISUAL_DIRECTION_SOURCE_LABELS[candidate.source]}</Badge>
        {focused ? <IconCheck className="vds-compare__focus-mark" size={14} /> : null}
      </header>
      <div className="vds-compare__look">
        <ManagedImage
          className="vds-compare__image"
          src={candidate.imageUrl}
          alt={candidate.title}
          ownerSurface="reference-sheet"
          ownerRequestKey={`visual-direction-look:${candidate.id}`}
          priority="visible"
        />
        <span className="vds-compare__tag">方向参考</span>
      </div>
      <div className="vds-compare__result" data-pending={!resultUrl}>
        {resultUrl ? (
          <ManagedImage
            className="vds-compare__image"
            src={resultUrl}
            alt={`${candidate.title} 定妆预览`}
            ownerSurface="reference-sheet"
            ownerRequestKey={`visual-direction-result:${candidate.id}`}
            priority="visible"
          />
        ) : (
          <div className="vds-compare__pending">
            <ManagedImage
              className="vds-compare__image vds-compare__ghost"
              src={anchorImageUrl}
              alt=""
              ownerSurface="reference-sheet"
              ownerRequestKey={`visual-direction-ghost:${candidate.id}`}
              priority="visible"
            />
            <span className="vds-compare__pending-label"><IconSparkles size={14} /> 待生成</span>
          </div>
        )}
        <span className="vds-compare__tag">定妆预览</span>
      </div>
    </article>
  )
}

export function DirectionCompareView({ studio }: { studio: VisualDirectionStudioModel }): JSX.Element {
  const { candidates, candidateSource } = studio
  const visibleCandidates = React.useMemo(
    () => filterVisualDirectionCandidates(candidates, candidateSource),
    [candidates, candidateSource],
  )
  const activeSources = React.useMemo(
    () => new Set(candidates.map((candidate) => candidate.source)),
    [candidates],
  )
  const anchor = studio.selectedBoard?.anchor?.imageUrl ?? ''
  const selected = studio.selectedCandidates
  const pendingCount = selected.filter((candidate) => !studio.compareResults.has(`${studio.anchorCharacterKey}::${candidate.id}`)).length
  const lockConfig = LOCK_TARGETS.find((item) => item.value === studio.lockTarget) ?? LOCK_TARGETS[0]

  const confirmGenerate = () => {
    openConfirmModal({
      title: '生成对比图',
      centered: true,
      children: (
        <Text size="sm">
          以「{studio.selectedBoard?.name}」的身份锚为准，为 {pendingCount} 个方案各生成 1 张定妆预览。
        </Text>
      ),
      labels: { confirm: `生成 ${pendingCount} 张`, cancel: '取消' },
      confirmProps: { className: 'vds-btn-primary' },
      onConfirm: () => { void studio.generateComparisons() },
    })
  }

  return (
    <div className="vds-direction">
      <section className="vds-direction__main">
        <div className="vds-direction__toolbar">
          <Group gap={8} wrap="nowrap">
            <Text size="xs" c="dimmed" className="vds-direction__toolbar-label">身份锚</Text>
            <Select
              className="vds-direction__anchor-select"
              size="xs"
              radius="sm"
              value={studio.anchorCharacterKey}
              onChange={(value) => { if (value) studio.selectCharacter(value) }}
              data={studio.boards.map((board) => ({ value: board.key, label: board.name }))}
              allowDeselect={false}
              disabled={studio.boards.length <= 1}
              aria-label="对比身份锚"
            />
          </Group>
          <Group className="vds-direction__sources" gap={4} wrap="wrap">
            {SOURCE_FILTERS.filter((filter) => filter.value === 'all' || activeSources.has(filter.value)).map((filter) => (
              <button
                key={filter.value}
                type="button"
                className="vds-chip"
                data-active={studio.candidateSource === filter.value}
                onClick={() => studio.setCandidateSource(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </Group>
        </div>

        <div className="vds-tray" role="group" aria-label="视觉方向候选">
          {visibleCandidates.length === 0 ? (
            <Text size="xs" c="dimmed" className="vds-tray__empty">
              {anchor ? '画布、项目风格与预设里还没有可用图像' : '该角色没有身份锚图片，无法对比'}
            </Text>
          ) : visibleCandidates.map((candidate) => {
            const order = selected.findIndex((item) => item.id === candidate.id)
            return (
              <button
                key={candidate.id}
                type="button"
                className="vds-candidate"
                data-selected={order >= 0}
                aria-pressed={order >= 0}
                title={candidate.title}
                onClick={() => studio.toggleCandidate(candidate.id)}
              >
                <ManagedImage
                  className="vds-candidate__image"
                  src={candidate.imageUrl}
                  alt={candidate.title}
                  ownerSurface="asset-library"
                  ownerRequestKey={`visual-direction-candidate:${candidate.id}`}
                  priority="visible"
                />
                {order >= 0 ? <span className="vds-candidate__order">{order + 1}</span> : null}
              </button>
            )
          })}
        </div>

        <div className="vds-compare" style={{ ['--vds-cols' as string]: Math.max(1, selected.length) }}>
          {selected.length === 0 ? (
            <div className="vds-compare__placeholder">
              <Text size="xs" c="dimmed">从上方选择最多 {MAX_COMPARE_CANDIDATES} 个方案并排对比</Text>
            </div>
          ) : selected.map((candidate, index) => (
            <CompareColumn
              key={candidate.id}
              candidate={candidate}
              order={index + 1}
              resultUrl={studio.compareResults.get(`${studio.anchorCharacterKey}::${candidate.id}`) ?? ''}
              anchorImageUrl={anchor}
              focused={candidate.id === studio.focusCandidate?.id}
              onFocus={() => studio.setFocusCandidateId(candidate.id)}
            />
          ))}
        </div>
      </section>

      <aside className="vds-direction__side">
        <div className="vds-lock">
          <Text className="vds-lock__title" size="sm" fw={700} lineClamp={2}>
            {studio.focusCandidate?.title ?? '未选择方案'}
          </Text>
          {studio.focusCandidate?.stylePrompt ? (
            <Text className="vds-lock__prompt" size="xs" c="dimmed" lineClamp={5}>{studio.focusCandidate.stylePrompt}</Text>
          ) : null}

          <ul className="vds-lock__status">
            <li>
              <span>项目风格</span>
              <Text size="xs" fw={600} lineClamp={1}>{studio.projectLockedStyle?.styleName || '未锁定'}</Text>
            </li>
            <li>
              <span>本章风格</span>
              <Text size="xs" fw={600} lineClamp={1}>
                {studio.hasChapterScope ? studio.chapterStyleName || '继承项目' : '不在章节画布'}
              </Text>
            </li>
            <li>
              <span>视觉圣经</span>
              <Text size="xs" fw={600} lineClamp={1}>
                {studio.lookBible ? `V${studio.lookBible.revision} · ${studio.lookBible.name}` : '未应用'}
              </Text>
            </li>
          </ul>

          <SegmentedControl
            className="vds-lock__target"
            size="xs"
            radius="sm"
            fullWidth
            value={studio.lockTarget}
            onChange={(value) => studio.setLockTarget(value as VisualDirectionLockTarget)}
            data={LOCK_TARGETS.map((item) => ({
              value: item.value,
              label: item.label,
              disabled: item.value === 'chapter' && !studio.hasChapterScope,
            }))}
          />
          <Button
            className="vds-btn-primary"
            size="compact-sm"
            fullWidth
            leftSection={<IconLock size={14} />}
            loading={studio.locking}
            disabled={!studio.focusCandidate || studio.viewOnly || (studio.lockTarget === 'chapter' && !studio.hasChapterScope)}
            onClick={() => { void studio.lockFocusCandidate() }}
          >
            {lockConfig.lockLabel}
          </Button>
        </div>

        <Divider className="vds-direction__divider" />

        <div className="vds-generate">
          <Button
            className="vds-btn-secondary"
            size="compact-sm"
            fullWidth
            variant="default"
            color="gray"
            leftSection={<IconSparkles size={14} />}
            loading={studio.generating}
            disabled={!anchor || selected.length === 0 || pendingCount === 0 || studio.viewOnly}
            onClick={confirmGenerate}
          >
            {selected.length === 0
              ? '生成对比图'
              : pendingCount > 0 ? `生成对比图 · ${pendingCount} 张` : '对比图已齐全'}
          </Button>
        </div>
      </aside>
    </div>
  )
}
