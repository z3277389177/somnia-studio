// @vitest-environment jsdom
import React from 'react'
import { MantineProvider } from '@mantine/core'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const previewChapterFilmPlan = vi.hoisted(() => vi.fn())
vi.mock('../../../api/server', () => ({ previewChapterFilmPlan }))
vi.mock('../../film/FilmSkillLoadoutModal', () => ({
  FilmSkillLoadoutModal: ({ opened, onConfirm }: { opened: boolean; onConfirm: (keys: string[]) => void }) =>
    opened ? (
      <div role="dialog" aria-label="成片技能装配">
        <button type="button" onClick={() => onConfirm(['tapcanvas-screenwriter', 'tapcanvas-dramatic-adapter'])}>保存装配</button>
      </div>
    ) : null,
}))

import { ChapterFilmSpecModal } from './ChapterFilmSpecModal'

const overflowPlan = {
  protocolVersion: '1' as const,
  planHash: 'plan-overflow',
  overflow: true,
  singlePlanMaxClips: 64,
  totalClips: 130,
  videoModelKey: 'seedance-2.0',
  resolution: '1080p',
  durationOptions: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  segments: [
    { index: 1, targetDurationSeconds: 660, clipDurations: Array.from({ length: 44 }, () => 15), clipCount: 44, estimatedCredits: 528 },
    { index: 2, targetDurationSeconds: 660, clipDurations: Array.from({ length: 44 }, () => 15), clipCount: 44, estimatedCredits: 528 },
    { index: 3, targetDurationSeconds: 630, clipDurations: Array.from({ length: 42 }, () => 15), clipCount: 42, estimatedCredits: 504 },
  ],
  totalEstimatedCredits: 1560,
  creditsChargedSoFar: 0 as const,
}

function renderModal(props: Partial<React.ComponentProps<typeof ChapterFilmSpecModal>> = {}) {
  const onConfirm = vi.fn()
  const utils = render(
    <MantineProvider env="test">
      <ChapterFilmSpecModal opened chapterId="ch-1" projectId="proj-1" onCancel={vi.fn()} onConfirm={onConfirm} {...props} />
    </MantineProvider>,
  )
  return { ...utils, onConfirm }
}

describe('chapter film delivery scope', () => {
  beforeEach(() => {
    localStorage.clear()
    previewChapterFilmPlan.mockReset()
  })

  it('explains the final video delivery and submits the selected scope with the frozen film mode', () => {
    const { onConfirm } = renderModal()
    expect(screen.getByText('从当前章节到最终视频')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '精品' })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))
    expect(onConfirm).toHaveBeenCalledWith({ deliveryScope: 'full_chapter', adaptationMode: 'faithful', filmMode: 'premium', notes: '', onlyVideoNodes: false })
    // 整章成片不做分段预览
    expect(previewChapterFilmPlan).not.toHaveBeenCalled()
  })

  it('makes an invalid duration visible and enables submission when corrected', async () => {
    const { onConfirm } = renderModal()
    fireEvent.click(screen.getByLabelText('开头片段'))
    const duration = screen.getByRole('textbox', { name: '目标时长（秒）' })
    fireEvent.change(duration, { target: { value: '' } })
    expect(screen.getByText('请输入 1–86400 之间的整数秒数')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '开始成片' })).toBeDisabled()
    expect(onConfirm).not.toHaveBeenCalled()
    previewChapterFilmPlan.mockResolvedValue({ ...overflowPlan, overflow: false, planHash: 'plan-single', segments: [overflowPlan.segments[0]!], totalClips: 44 })
    fireEvent.change(duration, { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1))
    expect(previewChapterFilmPlan).toHaveBeenCalledWith('ch-1', { deliveryScope: 'opening_duration', targetDurationSeconds: 15 })
    // 未超限：直接派发，不带分段凭据
    expect(onConfirm.mock.calls[0]).toHaveLength(1)
    expect(onConfirm).toHaveBeenCalledWith({ deliveryScope: 'opening_duration', targetDurationSeconds: 15, adaptationMode: 'faithful', filmMode: 'premium', notes: '', onlyVideoNodes: false })
  })

  it('freezes quick mode and the shot duration strategy with the spec', async () => {
    previewChapterFilmPlan.mockResolvedValue({ ...overflowPlan, overflow: false, planHash: 'plan-single', segments: [overflowPlan.segments[0]!], totalClips: 6 })
    const { onConfirm } = renderModal()
    fireEvent.click(screen.getByLabelText('快速'))
    fireEvent.click(screen.getByLabelText('开头片段'))
    fireEvent.change(screen.getByRole('textbox', { name: '目标时长（秒）' }), { target: { value: '60' } })
    expect(screen.getByLabelText('镜头时长策略')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('均匀'))
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    expect(onConfirm).toHaveBeenCalledWith({ deliveryScope: 'opening_duration', targetDurationSeconds: 60, adaptationMode: 'faithful', filmMode: 'quick', shotDurationStrategy: 'uniform', notes: '', onlyVideoNodes: false })
    expect(previewChapterFilmPlan).toHaveBeenCalledWith('ch-1', { deliveryScope: 'opening_duration', targetDurationSeconds: 60, shotDurationStrategy: 'uniform' })
    // 冻结的档位会被记住，下次打开沿用
    expect(JSON.parse(localStorage.getItem('tc_chapter_film_spec_last') ?? '{}')).toMatchObject({ filmMode: 'quick', shotDurationStrategy: 'uniform', deliveryScope: 'opening_duration' })
  })

  it('custom strategy requires per-shot seconds and sends them with the spec', async () => {
    previewChapterFilmPlan.mockResolvedValue({ ...overflowPlan, overflow: false, planHash: 'plan-custom', shotDurationStrategy: 'custom', customShotSeconds: 10, segments: [overflowPlan.segments[0]!], totalClips: 6 })
    const { onConfirm } = renderModal()
    fireEvent.click(screen.getByLabelText('开头片段'))
    fireEvent.change(screen.getByRole('textbox', { name: '目标时长（秒）' }), { target: { value: '60' } })
    fireEvent.click(screen.getByLabelText('自定义'))
    const custom = screen.getByRole('textbox', { name: '每镜秒数' })
    fireEvent.change(custom, { target: { value: '' } })
    expect(screen.getByText('请输入 1–86400 之间的整数秒数')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '开始成片' })).toBeDisabled()
    fireEvent.change(custom, { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ shotDurationStrategy: 'custom', customShotSeconds: 10 }))
    expect(previewChapterFilmPlan).toHaveBeenCalledWith('ch-1', { deliveryScope: 'opening_duration', targetDurationSeconds: 60, shotDurationStrategy: 'custom', customShotSeconds: 10 })
  })

  it('整章成片不展示镜头时长策略（后端会拒绝该组合）', () => {
    renderModal()
    expect(screen.queryByLabelText('镜头时长策略')).not.toBeInTheDocument()
  })
})

describe('时长超限分段确认（T21）', () => {
  beforeEach(() => {
    localStorage.clear()
    previewChapterFilmPlan.mockReset()
  })

  it('超限时先弹分段方案并标注尚未消耗积分；取消后不派发、不写入', async () => {
    previewChapterFilmPlan.mockResolvedValue(overflowPlan)
    const { onConfirm } = renderModal()
    fireEvent.click(screen.getByLabelText('开头片段'))
    fireEvent.change(screen.getByRole('textbox', { name: '目标时长（秒）' }), { target: { value: '1950' } })
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))
    const dialog = await screen.findByRole('dialog', { name: '目标时长超出单次规划上限' })
    expect(dialog).toBeInTheDocument()
    expect(screen.getByText(/拆成 3 段依次生成/)).toBeInTheDocument()
    expect(screen.getByText('当前尚未消耗生图与视频积分；取消不会产生任何扣费。')).toBeInTheDocument()
    expect(screen.getByText('视频生成 约 1,560 积分')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '目标时长超出单次规划上限' })).not.toBeInTheDocument())
    expect(onConfirm).not.toHaveBeenCalled()
    expect(localStorage.getItem('tc_chapter_film_spec_last')).toBeNull()
  })

  it('确认后才把 planHash 交给派发，且只从第 1 段开始', async () => {
    previewChapterFilmPlan.mockResolvedValue(overflowPlan)
    const { onConfirm } = renderModal()
    fireEvent.click(screen.getByLabelText('开头片段'))
    fireEvent.change(screen.getByRole('textbox', { name: '目标时长（秒）' }), { target: { value: '1950' } })
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))
    fireEvent.click(await screen.findByRole('button', { name: '确认分段并开始第 1 段' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    const [spec, options] = onConfirm.mock.calls[0] as [Record<string, unknown>, { segmentPlan: Record<string, unknown> }]
    expect(spec).toMatchObject({ deliveryScope: 'opening_duration', targetDurationSeconds: 1950, filmMode: 'premium' })
    expect(options.segmentPlan).toMatchObject({ planHash: 'plan-overflow', nextSegmentIndex: 0, videoModelKey: 'seedance-2.0' })
    expect((options.segmentPlan.segments as unknown[]).map((segment) => (segment as { targetDurationSeconds: number }).targetDurationSeconds)).toEqual([660, 660, 630])
  })

  it('预览报错时留在弹窗并显示中文原因，不派发', async () => {
    previewChapterFilmPlan.mockRejectedValue(new Error('目标时长无法用当前视频模型的时长档位精确拼出'))
    const { onConfirm } = renderModal()
    fireEvent.click(screen.getByLabelText('开头片段'))
    fireEvent.change(screen.getByRole('textbox', { name: '目标时长（秒）' }), { target: { value: '61' } })
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('目标时长无法用当前视频模型的时长档位精确拼出')
    expect(onConfirm).not.toHaveBeenCalled()
  })
})

describe('成片技能装配（T23）', () => {
  beforeEach(() => {
    localStorage.clear()
    previewChapterFilmPlan.mockReset()
  })

  it('装配技能随规格一起提交并记住选择', async () => {
    const { onConfirm } = renderModal()
    fireEvent.click(screen.getByRole('button', { name: '选择项目 / 全局技能' }))
    fireEvent.click(await screen.findByRole('button', { name: '保存装配' }))
    expect(screen.getByRole('button', { name: '已装配 2 个技能' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ skillKeys: ['tapcanvas-screenwriter', 'tapcanvas-dramatic-adapter'] }))
    expect(JSON.parse(localStorage.getItem('tc_chapter_film_skill_loadout_last') ?? '[]')).toEqual(['tapcanvas-screenwriter', 'tapcanvas-dramatic-adapter'])
  })
})

it('only creates video nodes when the explicit switch is enabled', async () => {
  localStorage.clear()
  const { onConfirm } = renderModal()
  fireEvent.click(await screen.findByRole('switch', { name: /只生成视频节点/ }))
  fireEvent.click(screen.getByRole('button', { name: '生成视频节点' }))
  expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ onlyVideoNodes: true }))
})
