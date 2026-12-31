import React from 'react'
import { Button, Group, Modal, Stack, Table, Text } from '@mantine/core'
import type { ChapterFilmPlanPreviewDto } from '../../api/server'
import { formatClipDurations, formatCredits, formatDurationSeconds } from './chapterFilmSpec'

type Props = Readonly<{
  opened: boolean
  plan: ChapterFilmPlanPreviewDto | null
  onCancel: () => void
  onConfirm: () => void
}>

/**
 * 时长超限分段确认：目标时长超出单次规划上限时，先摊开分段方案（段数 / 每段时长 / 预计积分），
 * 明确「当前尚未消耗生图与视频积分」；确认后才继续派发，取消零扣费。
 */
export function DurationOverflowConfirmModal({ opened, plan, onCancel, onConfirm }: Props) {
  if (!plan) return null
  const totalSeconds = plan.segments.reduce((sum, segment) => sum + segment.targetDurationSeconds, 0)
  return (
    <Modal
      className="tc-film-overflow"
      opened={opened}
      onClose={onCancel}
      title="目标时长超出单次规划上限"
      size="lg"
      centered
      withCloseButton={false}
    >
      <Stack gap="sm">
        <div className="tc-film-overflow__summary" data-ux-panel>
          <Text size="sm" fw={600}>
            {formatDurationSeconds(totalSeconds)} · {plan.totalClips} 镜 → 拆成 {plan.segments.length} 段依次生成
          </Text>
          <Text size="xs" c="dimmed">
            单次最多规划 {plan.singlePlanMaxClips} 镜；本次先派发第 1 段，其余段在成片面板逐段继续。
          </Text>
        </div>
        <Table className="tc-film-overflow__table" withColumnBorders={false} verticalSpacing="xs" horizontalSpacing="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>段</Table.Th>
              <Table.Th>时长</Table.Th>
              <Table.Th>镜头</Table.Th>
              <Table.Th style={{ textAlign: 'right' }}>预计积分</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {plan.segments.map((segment, index) => (
              <Table.Tr key={segment.index} className="tc-film-overflow__row" data-current={index === 0 ? 'true' : 'false'}>
                <Table.Td>
                  <span className="tc-film-overflow__index">{segment.index}</span>
                </Table.Td>
                <Table.Td>{formatDurationSeconds(segment.targetDurationSeconds)}</Table.Td>
                <Table.Td className="tc-film-overflow__clips">{formatClipDurations(segment.clipDurations)}</Table.Td>
                <Table.Td className="tc-film-overflow__credits" style={{ textAlign: 'right' }}>{formatCredits(segment.estimatedCredits)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        <div className="tc-film-overflow__notice" role="note">
          <span className="tc-film-overflow__credits tc-film-overflow__credits--total">视频生成 {formatCredits(plan.totalEstimatedCredits)}</span>
          <span>当前尚未消耗生图与视频积分；取消不会产生任何扣费。</span>
        </div>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" size="xs" onClick={onCancel}>取消</Button>
          <Button className="tc-film-modal-cta" size="xs" onClick={onConfirm}>确认分段并开始第 1 段</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
