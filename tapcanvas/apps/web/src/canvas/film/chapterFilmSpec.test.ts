import { describe, expect, it } from 'vitest'

import type { ChapterFilmPlanPreviewDto } from '../../api/server'
import {
  buildConfirmedSegmentPlan,
  buildSegmentDirective,
  chapterFilmSpecFromDto,
  formatClipDurations,
  formatCredits,
  formatDurationSeconds,
  isFilmPlanConfirmationRequired,
  normalizeChapterFilmSpec,
} from './chapterFilmSpec'

const preview: ChapterFilmPlanPreviewDto = {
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
    { index: 2, targetDurationSeconds: 660, clipDurations: Array.from({ length: 44 }, () => 15), clipCount: 44, estimatedCredits: 528 },
  ],
  totalEstimatedCredits: 1056,
  creditsChargedSoFar: 0,
}

describe('chapterFilmSpec 纯函数', () => {
  it('normalizeChapterFilmSpec：整章成片剥离时长相关字段；非自定义策略剥离自定义秒数', () => {
    const fullChapter = normalizeChapterFilmSpec({
      deliveryScope: 'full_chapter', adaptationMode: 'faithful', notes: '', targetDurationSeconds: 60, shotDurationStrategy: 'custom', customShotSeconds: 10,
    })
    expect(fullChapter.targetDurationSeconds).toBeUndefined()
    expect(fullChapter.shotDurationStrategy).toBeUndefined()
    expect(fullChapter.customShotSeconds).toBeUndefined()
    const uniform = normalizeChapterFilmSpec({
      deliveryScope: 'opening_duration', adaptationMode: 'faithful', notes: '', targetDurationSeconds: 60, shotDurationStrategy: 'uniform', customShotSeconds: 10,
    })
    expect(uniform).toMatchObject({ deliveryScope: 'opening_duration', targetDurationSeconds: 60, shotDurationStrategy: 'uniform' })
    expect(uniform.customShotSeconds).toBeUndefined()
  })

  it('buildConfirmedSegmentPlan：只带 planHash、档位与分段事实，nextSegmentIndex 从 0 起', () => {
    const plan = buildConfirmedSegmentPlan(preview)
    expect(plan).toMatchObject({ planHash: 'plan-overflow', singlePlanMaxClips: 64, videoModelKey: 'seedance-2.0', nextSegmentIndex: 0 })
    expect(plan.segments.map((segment) => segment.targetDurationSeconds)).toEqual([660, 660])
    expect(buildConfirmedSegmentPlan(preview, 1).nextSegmentIndex).toBe(1)
  })

  it('buildSegmentDirective：告诉小T本次只执行当前段并给出逐镜参考', () => {
    const directive = buildSegmentDirective(
      { deliveryScope: 'opening_duration', adaptationMode: 'faithful', notes: '' },
      { ...buildConfirmedSegmentPlan(preview, 1), nextSegmentIndex: 1 },
    )
    expect(directive).toContain('共 2 段，本次只执行第 2 段')
    expect(directive).toContain('targetDurationSeconds 必须等于 660')
    expect(directive).toContain('这是最后一段')
    expect(buildSegmentDirective({ deliveryScope: 'full_chapter', adaptationMode: 'faithful', notes: '' }, null)).toBe('')
  })

  it('格式化：时长 / 镜头 / 积分', () => {
    expect(formatDurationSeconds(60)).toBe('1 分钟')
    expect(formatDurationSeconds(90)).toBe('1 分 30 秒')
    expect(formatDurationSeconds(45)).toBe('45 秒')
    expect(formatClipDurations([10, 10])).toBe('10s · 10s')
    expect(formatClipDurations(Array.from({ length: 20 }, () => 15))).toBe('20 镜 × 15s')
    expect(formatCredits(1560)).toBe('约 1,560 积分')
    expect(formatCredits(null)).toBe('按实际生成结算')
  })

  it('识别服务端的 409 超限未确认错误', () => {
    expect(isFilmPlanConfirmationRequired({ code: 'chapter_film_plan_confirmation_required' })).toBe(true)
    expect(isFilmPlanConfirmationRequired({ code: 'other' })).toBe(false)
    expect(isFilmPlanConfirmationRequired(null)).toBe(false)
  })

  it('chapterFilmSpecFromDto：把服务端规格还原成可再次派发的规格', () => {
    expect(chapterFilmSpecFromDto(null)).toBeNull()
    expect(chapterFilmSpecFromDto({
      deliveryScope: 'opening_duration', targetDurationSeconds: 1950, adaptationMode: 'creative', filmMode: 'quick',
      shotDurationStrategy: 'custom', customShotSeconds: 15, skillKeys: ['a'], onlyVideoNodes: true,
    })).toEqual({
      deliveryScope: 'opening_duration', targetDurationSeconds: 1950, adaptationMode: 'creative', notes: '', filmMode: 'quick',
      shotDurationStrategy: 'custom', customShotSeconds: 15, skillKeys: ['a'], onlyVideoNodes: true,
    })
    expect(chapterFilmSpecFromDto({ deliveryScope: 'full_chapter' })).toEqual({ deliveryScope: 'full_chapter', adaptationMode: 'faithful', notes: '', onlyVideoNodes: false })
  })
})
