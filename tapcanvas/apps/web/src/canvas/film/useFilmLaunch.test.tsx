// @vitest-environment jsdom
import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const setChapterFilmSpec = vi.hoisted(() => vi.fn())
vi.mock('../../api/server', () => ({ setChapterFilmSpec }))
vi.mock('../../config/generationPrefs', () => ({ loadGenerationPrefs: vi.fn(async () => undefined) }))
vi.mock('../../ui/toast', () => ({ toast: vi.fn() }))

import { useChatCommandStore } from '../../ui/chat/chatCommandStore'
import { useUIStore } from '../../ui/uiStore'
import { useRFStore } from '../store'
import { useFilmLaunch } from './useFilmLaunch'

const seedNode = {
  id: 'chapter-seed-ch-1',
  type: 'textNode',
  position: { x: 0, y: 0 },
  data: { kind: 'text', preset: 'chapter-info', label: '本章正文' },
} as never

function arrangeScope(): void {
  useUIStore.setState({
    viewOnly: false,
    currentProject: { id: 'proj-1', name: '测试项目' },
    currentChapter: { chapterId: 'ch-1', projectId: 'proj-1', chapterTitle: '第一章' },
    aiChatOpen: false,
  } as never)
  useRFStore.setState({ nodes: [seedNode], edges: [], graphProvenanceKey: 'chapter:ch-1' } as never)
  useChatCommandStore.setState({ pending: null, pendingQueue: [], deferredUntilFlow: [], busy: false })
}

const segmentPlan = {
  planHash: 'plan-overflow',
  singlePlanMaxClips: 64,
  videoModelKey: 'seedance-2.0',
  durationOptions: [15],
  nextSegmentIndex: 0,
  segments: [
    { index: 1, targetDurationSeconds: 660, clipDurations: Array.from({ length: 44 }, () => 15) },
    { index: 2, targetDurationSeconds: 630, clipDurations: Array.from({ length: 42 }, () => 15) },
  ],
}

describe('useFilmLaunch.launchChapterFilm · 治理合同随派发冻结', () => {
  beforeEach(() => {
    setChapterFilmSpec.mockReset()
    setChapterFilmSpec.mockResolvedValue({ ok: true, spec: {} })
    arrangeScope()
  })

  it('PUT film-spec 携带规格与已确认的分段凭据；派发词带上模式/策略/分段/技能，requiredSkills 透传装配技能', async () => {
    const { result } = renderHook(() => useFilmLaunch('chapter-seed-ch-1'))
    let ok = false
    await act(async () => {
      ok = await result.current.launchChapterFilm(
        {
          deliveryScope: 'opening_duration', targetDurationSeconds: 1290, adaptationMode: 'faithful', filmMode: 'quick',
          shotDurationStrategy: 'slow_narrative', skillKeys: ['tapcanvas-screenwriter'], notes: '结尾留悬念', onlyVideoNodes: false,
        },
        { segmentPlan },
      )
    })
    expect(ok).toBe(true)
    expect(setChapterFilmSpec).toHaveBeenCalledTimes(1)
    expect(setChapterFilmSpec.mock.calls[0]![0]).toBe('ch-1')
    const body = setChapterFilmSpec.mock.calls[0]![1]
    expect(body).toMatchObject({
      deliveryScope: 'opening_duration', targetDurationSeconds: 1290, filmMode: 'quick', shotDurationStrategy: 'slow_narrative',
      skillKeys: ['tapcanvas-screenwriter'], notes: '结尾留悬念', segmentPlan,
    })
    const command = useChatCommandStore.getState().consume()
    expect(command?.requiredSkills).toEqual(['tapcanvas-video-workflow', 'tapcanvas-screenwriter'])
    expect(command?.text).toContain('成片模式为「快速」')
    expect(command?.text).toContain('triggerPayload.shotDurationStrategy')
    expect(command?.text).toContain('本轮已按用户装配预读技能：tapcanvas-screenwriter')
    expect(command?.text).toContain('共 2 段，本次只执行第 1 段')
    expect(command?.requestedWorkflowExecutionVariant).toBe('full_video')
  })

  it('未带分段凭据时 PUT 显式清空分段计划；整章成片剥离时长字段', async () => {
    const { result } = renderHook(() => useFilmLaunch('chapter-seed-ch-1'))
    await act(async () => {
      await result.current.launchChapterFilm(
        { deliveryScope: 'full_chapter', adaptationMode: 'creative', notes: '', targetDurationSeconds: 60, shotDurationStrategy: 'custom', customShotSeconds: 10 },
      )
    })
    const body = setChapterFilmSpec.mock.calls[0]![1]
    expect(body.segmentPlan).toBeNull()
    expect(body.targetDurationSeconds).toBeUndefined()
    expect(body.shotDurationStrategy).toBeUndefined()
    expect(body.customShotSeconds).toBeUndefined()
    expect(useChatCommandStore.getState().consume()?.requiredSkills).toEqual(['tapcanvas-video-workflow'])
  })

  it('服务端返回 409（超限未确认）→ 不派发、不扣费，并透传中文原因', async () => {
    const error = Object.assign(new Error('目标时长超出单次规划上限，请先确认分段方案后再派发'), { status: 409, code: 'chapter_film_plan_confirmation_required' })
    setChapterFilmSpec.mockRejectedValue(error)
    const { result } = renderHook(() => useFilmLaunch('chapter-seed-ch-1'))
    let ok = true
    await act(async () => {
      ok = await result.current.launchChapterFilm({ deliveryScope: 'opening_duration', targetDurationSeconds: 1950, adaptationMode: 'faithful', notes: '' })
    })
    expect(ok).toBe(false)
    expect(result.current.error).toContain('目标时长超出单次规划上限，请先确认分段方案后再派发')
    expect(useChatCommandStore.getState().pending).toBeNull()
    expect(useUIStore.getState().aiChatOpen).toBe(false)
  })

  it('重复点击在首个请求完成前不会二次写入（接口幂等的前端一侧）', async () => {
    let release: (value: { ok: true; spec: Record<string, never> }) => void = () => undefined
    setChapterFilmSpec.mockImplementation(() => new Promise((resolve) => { release = resolve }))
    const { result } = renderHook(() => useFilmLaunch('chapter-seed-ch-1'))
    let first: Promise<boolean> | null = null
    let second: Promise<boolean> | null = null
    act(() => {
      first = result.current.launchChapterFilm({ deliveryScope: 'full_chapter', adaptationMode: 'faithful', notes: '' })
      second = result.current.launchChapterFilm({ deliveryScope: 'full_chapter', adaptationMode: 'faithful', notes: '' })
    })
    expect(await second).toBe(false)
    await act(async () => { release({ ok: true, spec: {} }) })
    await waitFor(async () => expect(await first).toBe(true))
    expect(setChapterFilmSpec).toHaveBeenCalledTimes(1)
  })
})
