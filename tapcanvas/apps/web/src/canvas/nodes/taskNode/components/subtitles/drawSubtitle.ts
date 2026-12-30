import { paintSubtitle, paintSubtitleSafeAreaGuides, resolveSubtitleStyle, type SubtitleFontSizeTier, type SubtitleStyle } from './subtitleStyle'

export type SubtitleOverlayOptions = {
  /** 双语第二轨文本；仅在样式启用 secondary 时参与绘制。 */
  text2?: string
  /** 只在编辑器预览上叠加平台安全区参考线，导出不传。 */
  safeAreaGuides?: boolean
}

/** Preview and WebAV export share the same painter and resolution ratios. */
export function drawSubtitleOverlay(
  canvas: HTMLCanvasElement,
  text: string,
  tier: SubtitleFontSizeTier,
  style?: SubtitleStyle,
  options: SubtitleOverlayOptions = {},
): void {
  const resolvedStyle = resolveSubtitleStyle(tier, style)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法初始化字幕预览画布')
  if (options.safeAreaGuides && resolvedStyle.platformSafeZone !== 'none') {
    paintSubtitleSafeAreaGuides(ctx, canvas.width, canvas.height, resolvedStyle.platformSafeZone)
  }
  if (!text) return
  paintSubtitle(ctx, canvas.width, canvas.height, text, resolvedStyle, options.text2)
}
