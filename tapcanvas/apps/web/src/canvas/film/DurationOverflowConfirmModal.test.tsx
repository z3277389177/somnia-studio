// @vitest-environment jsdom
import React from 'react'
import { MantineProvider } from '@mantine/core'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { ChapterFilmPlanPreviewDto } from '../../api/server'
import { DurationOverflowConfirmModal } from './DurationOverflowConfirmModal'

const plan: ChapterFilmPlanPreviewDto = {
  protocolVersion: '1',
  planHash: 'plan-overflow',
  overflow: true,
  singlePlanMaxClips: 64,
  totalClips: 130,
  videoModelKey: 'seedance-2.0',
  resolution: '1080p',
  durationOptions: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  segments: [
    { index: 1, targetDurationSeconds: 660, clipDurations: Array.from({ length: 44 }, () => 15), clipCount: 44, estimatedCredits: 528 },
    { index: 2, targetDurationSeconds: 630, clipDurations: Array.from({ length: 42 }, () => 15), clipCount: 42, estimatedCredits: null },
  ],
  totalEstimatedCredits: null,
  creditsChargedSoFar: 0,
}

describe('DurationOverflowConfirmModal', () => {
  it('摊开分段方案、每段时长与预计积分，并明确尚未消耗积分', () => {
    render(
      <MantineProvider env="test">
        <DurationOverflowConfirmModal opened plan={plan} onCancel={vi.fn()} onConfirm={vi.fn()} />
      </MantineProvider>,
    )
    expect(screen.getByRole('dialog', { name: '目标时长超出单次规划上限' })).toBeInTheDocument()
    expect(screen.getByText('21 分 30 秒 · 130 镜 → 拆成 2 段依次生成')).toBeInTheDocument()
    expect(screen.getByText('11 分钟')).toBeInTheDocument()
    expect(screen.getByText('10 分 30 秒')).toBeInTheDocument()
    expect(screen.getByText('44 镜 × 15s')).toBeInTheDocument()
    expect(screen.getByText('约 528 积分')).toBeInTheDocument()
    expect(screen.getByText('按实际生成结算')).toBeInTheDocument()
    expect(screen.getByText('当前尚未消耗生图与视频积分；取消不会产生任何扣费。')).toBeInTheDocument()
  })

  it('取消与确认分别回调，互不触发', () => {
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(
      <MantineProvider env="test">
        <DurationOverflowConfirmModal opened plan={plan} onCancel={onCancel} onConfirm={onConfirm} />
      </MantineProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '确认分段并开始第 1 段' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('没有计划时不渲染', () => {
    const { container } = render(
      <MantineProvider env="test">
        <DurationOverflowConfirmModal opened plan={null} onCancel={vi.fn()} onConfirm={vi.fn()} />
      </MantineProvider>,
    )
    expect(container.querySelector('.tc-film-overflow')).toBeNull()
  })
})
