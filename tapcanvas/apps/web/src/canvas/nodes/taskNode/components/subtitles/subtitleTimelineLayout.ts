import type { TimelineSubtitle } from './timeline'

export type SubtitleTimingEdit = 'move' | 'start' | 'end'
export type SubtitleTiming = { startUs: number; endUs: number }
export type SubtitleTimelineItem = {
  key: string
  subtitle: TimelineSubtitle
  lane: number
  leftPx: number
  widthPx: number
}
export type SubtitleTimelineLayout = { items: SubtitleTimelineItem[]; laneCount: number }

/** Adjacent intervals share a lane; overlapping intervals occupy separate lanes. */
export function layoutSubtitleTimeline(
  subtitles: TimelineSubtitle[],
  pxPerUs: number,
  totalUs: number,
): SubtitleTimelineLayout {
  if (!Number.isFinite(pxPerUs) || pxPerUs <= 0 || !Number.isFinite(totalUs) || totalUs <= 0) {
    return { items: [], laneCount: 0 }
  }
  const occurrences = new Map<string, number>()
  const ordered = subtitles.map((subtitle, sourceIndex) => {
    if (!Number.isFinite(subtitle.startUs) || !Number.isFinite(subtitle.endUs) || subtitle.endUs <= subtitle.startUs) {
      throw new RangeError(`字幕 ${subtitle.segmentId} 的时间区间无效`)
    }
    const occurrence = occurrences.get(subtitle.segmentId) ?? 0
    occurrences.set(subtitle.segmentId, occurrence + 1)
    return { subtitle, sourceIndex, key: `${subtitle.segmentId}:${occurrence}` }
  }).sort((a, b) => a.subtitle.startUs - b.subtitle.startUs
    || a.subtitle.endUs - b.subtitle.endUs || a.sourceIndex - b.sourceIndex)

  const occupiedUntilUs: number[] = []
  const items = ordered.map(({ subtitle, key }) => {
    let lane = occupiedUntilUs.findIndex((endUs) => endUs <= subtitle.startUs)
    if (lane < 0) lane = occupiedUntilUs.length
    occupiedUntilUs[lane] = subtitle.endUs
    const leftPx = Math.max(0, subtitle.startUs) * pxPerUs
    const visibleEndPx = Math.min(totalUs, subtitle.endUs) * pxPerUs
    return { key, subtitle, lane, leftPx, widthPx: Math.max(0, visibleEndPx - leftPx) }
  })
  return { items, laneCount: occupiedUntilUs.length }
}

/** 磁力吸附目标（片段边界、播放头）与像素阈值换算后的时间阈值。 */
export type SubtitleSnapGuide = { pointsUs: readonly number[]; thresholdUs: number }

/** Edits integer microseconds, preserving duration on moves and one microsecond on trims. */
export function updateSubtitleTiming(
  edit: SubtitleTimingEdit,
  startUs: number,
  endUs: number,
  deltaUs: number,
  totalUs: number,
  snap?: SubtitleSnapGuide,
): SubtitleTiming {
  if (![startUs, endUs, deltaUs, totalUs].every(Number.isFinite)
    || startUs < 0 || endUs <= startUs || endUs > totalUs || totalUs < 1) {
    throw new RangeError('字幕改时需要位于时间线内的有效区间')
  }
  const delta = Math.round(deltaUs)
  const snapTo = (value: number, low: number, high: number) => {
    if (!snap) return value
    let snapped = value
    let distance = snap.thresholdUs
    for (const point of snap.pointsUs) {
      if (point < low || point > high) continue
      const current = Math.abs(point - value)
      if (current <= distance) { snapped = point; distance = current }
    }
    return snapped
  }
  if (edit === 'move') {
    const durationUs = endUs - startUs
    const maxStartUs = totalUs - durationUs
    let nextStartUs = Math.max(0, Math.min(maxStartUs, startUs + delta))
    const byStart = snapTo(nextStartUs, 0, maxStartUs)
    // 起点附近没有吸附点时再看终点：终点贴齐后整段平移
    nextStartUs = byStart !== nextStartUs ? byStart : snapTo(nextStartUs + durationUs, durationUs, totalUs) - durationUs
    return { startUs: nextStartUs, endUs: nextStartUs + durationUs }
  }
  if (edit === 'start') {
    return { startUs: snapTo(Math.max(0, Math.min(endUs - 1, startUs + delta)), 0, endUs - 1), endUs }
  }
  return { startUs, endUs: snapTo(Math.max(startUs + 1, Math.min(totalUs, endUs + delta)), startUs + 1, totalUs) }
}

export function formatSubtitleTimelineTime(timeUs: number): string {
  const hundredths = Math.max(0, Math.floor(timeUs / 10_000))
  const wholeSeconds = Math.floor(hundredths / 100)
  return `${String(Math.floor(wholeSeconds / 60)).padStart(2, '0')}:${String(wholeSeconds % 60).padStart(2, '0')}.${String(hundredths % 100).padStart(2, '0')}`
}
