export type SubtitleFontSizeTier = 'sm' | 'md' | 'lg'
export type SubtitlePlatformSafeZone = 'none' | 'douyin' | 'landscape'
/** 双语第二轨；字段缺省即关闭。 */
export type SubtitleSecondaryStyle = { color?: string; fontScale?: number }
export type SubtitleStyle = {
  fontFamily?: 'sans-serif' | 'serif' | 'monospace'
  /** Fraction of video height; when present, overrides the fontSize shortcut. */
  fontSizeRatio?: number
  color?: string
  bold?: boolean
  strokeColor?: string
  /** Reference pixels at 1080 video height, scaled with the output resolution. */
  strokeWidth?: number
  backgroundColor?: string
  backgroundOpacity?: number
  position?: 'top' | 'center' | 'bottom'
  verticalMarginRatio?: number
  alignment?: 'left' | 'center' | 'right'
  /** 自动描边：描边色按文字亮度取对比最强的黑/白，宽度未指定时随字号。 */
  autoStroke?: boolean
  shadowColor?: string
  /** 1080 画面高度参考像素；模糊与偏移任一大于 0 即启用阴影。 */
  shadowBlur?: number
  shadowOffset?: number
  secondary?: SubtitleSecondaryStyle
  /** 平台安全区：字幕的边距与换行宽度被限制在平台 UI 遮挡区之外。 */
  platformSafeZone?: SubtitlePlatformSafeZone
}

export const SUBTITLE_FONT_RATIO: Record<SubtitleFontSizeTier, number> = { sm: 0.035, md: 0.045, lg: 0.06 }
export const SUBTITLE_BOTTOM_OFFSET_RATIO = 0.06
export const SUBTITLE_MIN_FONT_PX = 12
export const DEFAULT_SUBTITLE_STYLE = {
  fontFamily: 'sans-serif', color: '#FFFFFF', bold: false, strokeColor: '#000000',
  backgroundColor: '#000000', backgroundOpacity: 0, position: 'bottom',
  verticalMarginRatio: SUBTITLE_BOTTOM_OFFSET_RATIO, alignment: 'center',
  autoStroke: false, shadowColor: '#000000', shadowBlur: 0, shadowOffset: 0,
  platformSafeZone: 'none',
} as const
export const DEFAULT_SUBTITLE_SECONDARY = { color: '#7FE3C6', fontScale: 0.8 } as const
export const SUBTITLE_SECONDARY_FONT_SCALE_RANGE = [0.5, 1] as const

/** 各边占画面宽/高的比例；9:16 以抖音/小红书的顶栏、文案区与右侧互动栏为准，16:9 以底部进度条与标题为准。 */
export const SUBTITLE_SAFE_ZONES = {
  douyin: { label: '抖音/小红书 · 9:16', top: 0.12, bottom: 0.2, left: 0.06, right: 0.12 },
  landscape: { label: '横屏长视频 · 16:9', top: 0.05, bottom: 0.12, left: 0.05, right: 0.05 },
} as const

export type SubtitleStylePreset = { id: string; label: string; style: SubtitleStyle }
/** 常用风格预设只描述观感，不含字号，应用后沿用当前字号档位。 */
export const SUBTITLE_STYLE_PRESETS: readonly SubtitleStylePreset[] = [
  { id: 'crisp-outline', label: '清晰描边', style: { color: '#FFFFFF', strokeColor: '#000000', strokeWidth: 3, bold: true } },
  { id: 'cinema-minimal', label: '极简电影', style: { color: '#F8FAFC', strokeWidth: 0, shadowBlur: 6 } },
  { id: 'cinema-bilingual', label: '双语剧场', style: { color: '#FFFFFF', strokeWidth: 0, shadowBlur: 6, shadowOffset: 1, secondary: { color: '#7FE3C6', fontScale: 0.78 } } },
  { id: 'warm-film', label: '暖金胶片', style: { fontFamily: 'serif', color: '#FFF4DC', strokeColor: '#3A2A14', strokeWidth: 2, shadowBlur: 8, shadowOffset: 2, secondary: { color: '#F6C945', fontScale: 0.75 } } },
  { id: 'variety', label: '综艺花字', style: { color: '#FFD43B', strokeColor: '#000000', strokeWidth: 4, bold: true, backgroundColor: '#000000', backgroundOpacity: 0.35, verticalMarginRatio: 0.08 } },
  { id: 'vertical-talking', label: '竖屏口播', style: { color: '#FFFFFF', bold: true, autoStroke: true, shadowBlur: 4, platformSafeZone: 'douyin' } },
]

const STYLE_KEYS = ['fontFamily', 'fontSizeRatio', 'color', 'bold', 'strokeColor', 'strokeWidth', 'backgroundColor', 'backgroundOpacity', 'position', 'verticalMarginRatio', 'alignment',
  'autoStroke', 'shadowColor', 'shadowBlur', 'shadowOffset', 'secondary', 'platformSafeZone'] as const
const COLOR_KEYS = ['color', 'strokeColor', 'backgroundColor', 'shadowColor'] as const
const NUMERIC_RANGES = [['fontSizeRatio', 0.015, 0.15], ['strokeWidth', 0, 12], ['backgroundOpacity', 0, 1], ['verticalMarginRatio', 0, 0.4],
  ['shadowBlur', 0, 24], ['shadowOffset', 0, 20]] as const

function parseHexColor(key: string, value: unknown): string {
  if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) throw new Error(`字幕 ${key} 必须是 #RGB 或 #RRGGBB 颜色`)
  return value.toUpperCase()
}

function parseNumber(key: string, value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error(`字幕 ${key} 必须在 ${min}–${max} 范围内`)
  return value
}

/** Restrict colours to hex, so persisted input is safe in both Canvas and HTML. */
export function parseSubtitleStyle(value: unknown): SubtitleStyle | undefined {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('字幕样式必须是对象')
  const raw = value as Record<string, unknown>
  const result: SubtitleStyle = {}
  for (const key of Object.keys(raw)) if (!(STYLE_KEYS as readonly string[]).includes(key)) throw new Error(`不支持的字幕样式字段：${key}`)
  for (const key of COLOR_KEYS) {
    const color = raw[key]
    if (color !== undefined) result[key] = parseHexColor(key, color)
  }
  for (const [key, min, max] of NUMERIC_RANGES) {
    const numeric = raw[key]
    if (numeric !== undefined) result[key] = parseNumber(key, numeric, min, max)
  }
  if (raw.bold !== undefined) {
    if (typeof raw.bold !== 'boolean') throw new Error('字幕 bold 必须是布尔值')
    result.bold = raw.bold
  }
  if (raw.autoStroke !== undefined) {
    if (typeof raw.autoStroke !== 'boolean') throw new Error('字幕 autoStroke 必须是布尔值')
    result.autoStroke = raw.autoStroke
  }
  if (raw.fontFamily !== undefined) {
    if (raw.fontFamily !== 'sans-serif' && raw.fontFamily !== 'serif' && raw.fontFamily !== 'monospace') throw new Error('不支持的字幕字体')
    result.fontFamily = raw.fontFamily
  }
  if (raw.position !== undefined) {
    if (raw.position !== 'top' && raw.position !== 'center' && raw.position !== 'bottom') throw new Error('字幕位置无效')
    result.position = raw.position
  }
  if (raw.alignment !== undefined) {
    if (raw.alignment !== 'left' && raw.alignment !== 'center' && raw.alignment !== 'right') throw new Error('字幕对齐方式无效')
    result.alignment = raw.alignment
  }
  if (raw.platformSafeZone !== undefined) {
    if (raw.platformSafeZone !== 'none' && raw.platformSafeZone !== 'douyin' && raw.platformSafeZone !== 'landscape') throw new Error('字幕平台安全区无效')
    result.platformSafeZone = raw.platformSafeZone
  }
  if (raw.secondary !== undefined) {
    if (!raw.secondary || typeof raw.secondary !== 'object' || Array.isArray(raw.secondary)) throw new Error('字幕 secondary 必须是对象')
    const secondary = raw.secondary as Record<string, unknown>
    for (const key of Object.keys(secondary)) if (key !== 'color' && key !== 'fontScale') throw new Error(`不支持的字幕样式字段：secondary.${key}`)
    result.secondary = {
      ...(secondary.color !== undefined ? { color: parseHexColor('secondary.color', secondary.color) } : {}),
      ...(secondary.fontScale !== undefined ? { fontScale: parseNumber('secondary.fontScale', secondary.fontScale, ...SUBTITLE_SECONDARY_FONT_SCALE_RANGE) } : {}),
    }
  }
  return result
}

export function resolveSubtitleStyle(tier: SubtitleFontSizeTier, value?: SubtitleStyle) {
  if (tier !== 'sm' && tier !== 'md' && tier !== 'lg') throw new Error('字幕字号无效')
  const { secondary: secondarySpec, ...rest } = parseSubtitleStyle(value) ?? {}
  return {
    ...DEFAULT_SUBTITLE_STYLE, fontSizeRatio: SUBTITLE_FONT_RATIO[tier], ...rest,
    ...(secondarySpec ? { secondary: { color: secondarySpec.color ?? DEFAULT_SUBTITLE_SECONDARY.color, fontScale: secondarySpec.fontScale ?? DEFAULT_SUBTITLE_SECONDARY.fontScale } } : {}),
  }
}

export type ResolvedSubtitleStyle = ReturnType<typeof resolveSubtitleStyle>

/** 当前样式与某套预设完全一致时返回该预设，否则为 null。 */
export function matchSubtitleStylePreset(value?: SubtitleStyle): SubtitleStylePreset | null {
  if (!value) return null
  const canonical = (style: SubtitleStyle) => JSON.stringify(Object.keys(style).sort().map((key) => {
    const nested = key === 'secondary' ? style.secondary : undefined
    return [key, nested ? Object.keys(nested).sort().map((name) => [name, nested[name as keyof SubtitleSecondaryStyle]]) : style[key as keyof SubtitleStyle]]
  }))
  const target = canonical(parseSubtitleStyle(value)!)
  return SUBTITLE_STYLE_PRESETS.find((preset) => canonical(parseSubtitleStyle(preset.style)!) === target) ?? null
}

export function resolveSubtitleSafeInsets(zone: SubtitlePlatformSafeZone) {
  const spec = zone === 'douyin' || zone === 'landscape' ? SUBTITLE_SAFE_ZONES[zone] : undefined
  return spec ? { top: spec.top, bottom: spec.bottom, left: spec.left, right: spec.right } : { top: 0, bottom: 0, left: 0, right: 0 }
}

/** WCAG 对比度意义下与文字色反差最大的黑或白。 */
export function subtitleContrastStroke(color: string): '#000000' | '#FFFFFF' {
  const hex = color.length === 4 ? color.slice(1).split('').map((digit) => digit + digit).join('') : color.slice(1)
  const channel = (index: number) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
  // 黑色对比度 (L+0.05)/0.05 高于白色 1.05/(L+0.05) 的临界点
  return luminance > 0.179 ? '#000000' : '#FFFFFF'
}

export type SubtitleBounds = { left: number; top: number; width: number; height: number }

type TextRun = {
  font: string
  fontSize: number
  lineHeight: number
  padding: number
  strokeWidth: number
  boundsPadding: number
  lines: string[]
  color: string
}

function wrapLines(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let current = ''
    const cjk = /[\u4e00-\u9fff]/.test(paragraph)
    const units = cjk ? Array.from(paragraph) : paragraph.split(' ')
    for (const unit of units) {
      const next = current ? `${current}${cjk ? '' : ' '}${unit}` : unit
      if (ctx.measureText(next).width <= maxWidth) current = next
      else if (current) { lines.push(current); current = unit }
      else { lines.push(unit); current = '' }
    }
    if (current || paragraph === '') lines.push(current)
  }
  return lines
}

function measureRun(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string, maxWidth: number, height: number, fontSizeRatio: number, strokeSpec: number | undefined,
  style: ResolvedSubtitleStyle, color: string,
): TextRun {
  const fontSize = Math.max(SUBTITLE_MIN_FONT_PX, Math.round(height * fontSizeRatio))
  const font = `${style.bold ? 'bold ' : ''}${fontSize}px ${style.fontFamily}`
  ctx.font = font
  // Canvas ignores a lineWidth assignment of zero; a zero stroke skips strokeText explicitly.
  const strokeWidth = strokeSpec === undefined ? Math.max(2, Math.round(fontSize / 6)) : strokeSpec * height / 1080
  const padding = Math.round(fontSize * 0.2)
  return { font, fontSize, lineHeight: Math.round(fontSize * 1.25), padding, strokeWidth, boundsPadding: Math.max(padding, strokeWidth, 2),
    lines: wrapLines(ctx, text, maxWidth), color }
}

/** Shared by canvas preview and WebAV export, including its Worker execution. */
export function paintSubtitle(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  text: string,
  style: ResolvedSubtitleStyle,
  secondaryText = '',
): SubtitleBounds | undefined {
  if (!text) return undefined
  const insets = resolveSubtitleSafeInsets(style.platformSafeZone)
  const maxWidth = Math.min(width * 0.9, width * (1 - insets.left - insets.right))
  const x = style.alignment === 'left' ? Math.max(width * 0.05, width * insets.left)
    : style.alignment === 'right' ? Math.min(width * 0.95, width * (1 - insets.right))
      : width * (insets.left + (1 - insets.left - insets.right) / 2)
  const scale = height / 1080
  const strokeColor = style.autoStroke ? subtitleContrastStroke(style.color) : style.strokeColor
  const primary = measureRun(ctx, text, maxWidth, height, style.fontSizeRatio, style.strokeWidth, style, style.color)
  const secondary = style.secondary && secondaryText
    ? measureRun(ctx, secondaryText, maxWidth, height, style.fontSizeRatio * style.secondary.fontScale, style.strokeWidth, style, style.secondary.color)
    : undefined
  const primaryBlockHeight = primary.fontSize + Math.max(0, primary.lines.length - 1) * primary.lineHeight
  const gap = Math.round(primary.fontSize * 0.3)
  const groupHeight = primaryBlockHeight + (secondary ? primary.fontSize * 0.35 + gap + secondary.fontSize + Math.max(0, secondary.lines.length - 1) * secondary.lineHeight : 0)
  const marginTop = Math.max(Math.round(height * style.verticalMarginRatio), Math.round(height * insets.top))
  const marginBottom = Math.max(Math.round(height * style.verticalMarginRatio), Math.round(height * insets.bottom))
  // 安全区开启时底部以上沿字母下伸部对齐，保证整块文字落在安全框内；无安全区沿用历史基线位置
  const bottomDescender = insets.bottom > 0 ? (secondary ?? primary).fontSize * 0.35 : 0
  const firstBaseline = style.position === 'top' ? marginTop + primary.fontSize
    : style.position === 'center' ? (height - groupHeight) / 2 + primary.fontSize
      : height - marginBottom - bottomDescender - (groupHeight - primary.fontSize)
  const secondaryBaseline = secondary
    ? firstBaseline + (primary.lines.length - 1) * primary.lineHeight + primary.fontSize * 0.35 + gap + secondary.fontSize
    : 0
  const shadow = style.shadowBlur > 0 || style.shadowOffset > 0
    ? { blur: style.shadowBlur * scale, offset: style.shadowOffset * scale } : undefined
  const boundsPadding = secondary ? Math.max(primary.boundsPadding, secondary.boundsPadding) : primary.boundsPadding
  let boundsLeft = width
  let boundsRight = 0
  const clearShadow = () => { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0 }
  // 阴影只跟随第一道绘制（描边或填充），避免描边与填充各投一层叠加变黑
  const paintText = (line: string, run: TextRun, y: number) => {
    if (shadow) {
      ctx.shadowColor = style.shadowColor
      ctx.shadowBlur = shadow.blur
      ctx.shadowOffsetX = shadow.offset
      ctx.shadowOffsetY = shadow.offset
    }
    if (run.strokeWidth > 0) {
      ctx.lineWidth = run.strokeWidth
      ctx.strokeStyle = strokeColor
      ctx.strokeText(line, x, y, maxWidth)
      if (shadow) clearShadow()
    }
    ctx.fillStyle = run.color
    ctx.fillText(line, x, y, maxWidth)
    if (shadow) clearShadow()
  }
  const runs: Array<[TextRun, number]> = [[primary, firstBaseline]]
  if (secondary) runs.push([secondary, secondaryBaseline])

  ctx.save()
  ctx.textAlign = style.alignment
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  for (const [run, baseline] of runs) {
    ctx.font = run.font
    for (let index = 0; index < run.lines.length; index++) {
      const line = run.lines[index]
      const y = baseline + index * run.lineHeight
      const measuredWidth = Math.min(maxWidth, ctx.measureText(line).width)
      const left = style.alignment === 'left' ? x : style.alignment === 'right' ? x - measuredWidth : x - measuredWidth / 2
      boundsLeft = Math.min(boundsLeft, left - boundsPadding)
      boundsRight = Math.max(boundsRight, left + measuredWidth + boundsPadding)
      if (style.backgroundOpacity > 0) {
        ctx.globalAlpha = style.backgroundOpacity
        ctx.fillStyle = style.backgroundColor
        ctx.fillRect(left - run.padding, y - run.fontSize - run.padding, measuredWidth + run.padding * 2, run.lineHeight)
        ctx.globalAlpha = 1
      }
      paintText(line, run, y)
    }
  }
  ctx.restore()
  const left = Math.max(0, Math.floor(boundsLeft))
  const top = Math.max(0, Math.floor(firstBaseline - primary.fontSize - boundsPadding))
  const last = secondary ?? primary
  const lastBaseline = (secondary ? secondaryBaseline : firstBaseline) + (last.lines.length - 1) * last.lineHeight
  return { left, top, width: Math.max(1, Math.ceil(Math.min(width, boundsRight)) - left),
    height: Math.max(1, Math.ceil(Math.min(height, lastBaseline + last.fontSize * 0.35 + boundsPadding)) - top) }
}

/** 预览专用：安全区参考线只画在编辑器画布上，导出链路绝不调用。 */
export function paintSubtitleSafeAreaGuides(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  zone: Exclude<SubtitlePlatformSafeZone, 'none'>,
): void {
  const spec = SUBTITLE_SAFE_ZONES[zone]
  const scale = height / 1080
  const left = width * spec.left
  const top = height * spec.top
  const right = width * (1 - spec.right)
  const bottom = height * (1 - spec.bottom)
  const labelSize = Math.max(10, Math.round(18 * scale))
  ctx.save()
  ctx.fillStyle = 'rgba(10, 10, 11, 0.5)'
  ctx.fillRect(0, 0, width, top)
  ctx.fillRect(0, top, left, height - top)
  ctx.fillRect(right, top, width - right, height - top)
  ctx.fillRect(left, bottom, right - left, height - bottom)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)'
  ctx.lineWidth = Math.max(1, Math.round(scale))
  ctx.setLineDash([8 * scale, 6 * scale])
  ctx.strokeRect(left, top, right - left, bottom - top)
  ctx.setLineDash([])
  ctx.font = `${labelSize}px ui-monospace, Menlo, monospace`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText(spec.label, left, Math.max(0, top - labelSize - 6 * scale))
  ctx.restore()
}
