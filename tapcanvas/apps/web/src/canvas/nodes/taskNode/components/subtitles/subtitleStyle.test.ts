import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawSubtitleOverlay } from './drawSubtitle'
import { StyledSubtitleClip } from './StyledSubtitleClip'
import {
  SUBTITLE_STYLE_PRESETS, matchSubtitleStylePreset, paintSubtitle, parseSubtitleStyle, resolveSubtitleStyle,
  subtitleContrastStroke, type SubtitleStyle,
} from './subtitleStyle'

type TextCall = { op: 'fillText' | 'strokeText'; args: [text: string, x: number, y: number, maxWidth: number]; font: string; fillStyle: string; strokeStyle: string; lineWidth: number;
  shadowColor: string; shadowBlur: number; shadowOffsetX: number; shadowOffsetY: number }

/** Records every text draw with the context state it ran under, so shadow and style passes can be asserted. */
function drawingContext() {
  const calls: TextCall[] = []
  const ctx = {
    font: '', textAlign: '', textBaseline: '', lineJoin: '', lineWidth: 1,
    globalAlpha: 1, fillStyle: '', strokeStyle: '',
    shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    save: vi.fn(), restore: vi.fn(), clearRect: vi.fn(),
    measureText: (text: string) => ({ width: Array.from(text).length * 10 }),
    fillRect: vi.fn(), strokeRect: vi.fn(), setLineDash: vi.fn(), strokeText: vi.fn(), fillText: vi.fn(),
  }
  const record = (op: TextCall['op']) => (...args: TextCall['args']) => {
    calls.push({ op, args, font: ctx.font, fillStyle: ctx.fillStyle, strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth,
      shadowColor: ctx.shadowColor, shadowBlur: ctx.shadowBlur, shadowOffsetX: ctx.shadowOffsetX, shadowOffsetY: ctx.shadowOffsetY })
  }
  ctx.strokeText = vi.fn(record('strokeText'))
  ctx.fillText = vi.fn(record('fillText'))
  return { ctx, calls, textCalls: (op: TextCall['op']) => calls.filter((call) => call.op === op),
    canvasContext: ctx as unknown as CanvasRenderingContext2D }
}

afterEach(() => { vi.unstubAllGlobals() })

/** 画布几何按比例计算会带浮点尾差，逐项按 1e-6 容差比较。 */
const roughly = (actual: unknown[], expected: number[]) => actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 6))

describe('subtitle style contract', () => {
  it('preserves the Pro fields and normalizes hex colours', () => {
    const style: SubtitleStyle = { fontFamily: 'monospace', fontSizeRatio: 0.08, color: '#acF',
      bold: true, strokeColor: '#0f0', strokeWidth: 3, backgroundColor: '#aabbcc',
      backgroundOpacity: 0.5, position: 'top', verticalMarginRatio: 0.1, alignment: 'left' }
    expect(parseSubtitleStyle(style)).toEqual({ ...style, color: '#ACF', strokeColor: '#0F0', backgroundColor: '#AABBCC' })
    expect(resolveSubtitleStyle('md', style)).toMatchObject({ ...style, color: '#ACF', strokeColor: '#0F0', backgroundColor: '#AABBCC' })
    expect(resolveSubtitleStyle('lg')).toMatchObject({ fontSizeRatio: 0.06, position: 'bottom', color: '#FFFFFF' })
  })

  it('accepts all 17 fields, normalizes nested colours and completes a partial second track', () => {
    const style: SubtitleStyle = {
      fontFamily: 'serif', fontSizeRatio: 0.05, color: '#fff', bold: true, strokeColor: '#000', strokeWidth: 3,
      backgroundColor: '#111111', backgroundOpacity: 0.2, position: 'bottom', verticalMarginRatio: 0.05, alignment: 'center',
      autoStroke: true, shadowColor: '#abc', shadowBlur: 8, shadowOffset: 2,
      secondary: { color: '#5eead4', fontScale: 0.78 }, platformSafeZone: 'douyin',
    }
    const parsed = parseSubtitleStyle(style)!
    expect(Object.keys(parsed)).toHaveLength(17)
    expect(parsed).toMatchObject({ shadowColor: '#ABC', secondary: { color: '#5EEAD4', fontScale: 0.78 }, platformSafeZone: 'douyin', autoStroke: true })
    expect(resolveSubtitleStyle('md', { secondary: { fontScale: 0.6 } }).secondary).toEqual({ color: '#7FE3C6', fontScale: 0.6 })
    expect(resolveSubtitleStyle('md', { secondary: {} }).secondary).toEqual({ color: '#7FE3C6', fontScale: 0.8 })
  })

  it('keeps old drafts free of shadows, second tracks and safe zones', () => {
    const resolved = resolveSubtitleStyle('md', { color: '#FFF', bold: true, strokeWidth: 2 })
    expect(resolved).toMatchObject({ color: '#FFF', bold: true, strokeWidth: 2, autoStroke: false,
      shadowColor: '#000000', shadowBlur: 0, shadowOffset: 0, platformSafeZone: 'none' })
    expect(resolved.secondary).toBeUndefined()
    expect(parseSubtitleStyle({})).toEqual({})
    expect(parseSubtitleStyle(undefined)).toBeUndefined()
  })

  it.each([null, [], { unexpected: true }, { color: 'red' }, { color: 'url(x)' },
    { fontSizeRatio: Number.NaN }, { strokeWidth: -1 }, { backgroundOpacity: 2 },
    { verticalMarginRatio: 0.5 }, { bold: 1 }, { position: 'outside' },
    { alignment: 'justify' }, { fontFamily: 'custom-font' },
    { shadowColor: 'red' }, { shadowBlur: 25 }, { shadowOffset: -1 }, { autoStroke: 'yes' },
    { platformSafeZone: 'tiktok' }, { secondary: [] }, { secondary: { fontScale: 1.2 } },
    { secondary: { color: 'red' } }, { secondary: { unknown: 1 } }])('rejects invalid persisted input %j', value => {
    expect(() => parseSubtitleStyle(value)).toThrow()
  })

  it('matches presets regardless of key order and keeps every preset valid', () => {
    for (const preset of SUBTITLE_STYLE_PRESETS) {
      expect(() => parseSubtitleStyle(preset.style)).not.toThrow()
      expect(matchSubtitleStylePreset(preset.style)?.id).toBe(preset.id)
      expect(preset.style.fontSizeRatio).toBeUndefined()
    }
    expect(matchSubtitleStylePreset({ secondary: { fontScale: 0.78, color: '#7FE3C6' }, shadowOffset: 1, shadowBlur: 6, strokeWidth: 0, color: '#FFFFFF' })?.id)
      .toBe('cinema-bilingual')
    expect(matchSubtitleStylePreset({ color: '#FFFFFF', bold: true })).toBeNull()
    expect(matchSubtitleStylePreset(undefined)).toBeNull()
  })

  it('picks the black or white stroke with the strongest contrast against the text', () => {
    expect(subtitleContrastStroke('#FFFFFF')).toBe('#000000')
    expect(subtitleContrastStroke('#FFD43B')).toBe('#000000')
    expect(subtitleContrastStroke('#FF0000')).toBe('#000000')
    expect(subtitleContrastStroke('#0000FF')).toBe('#FFFFFF')
    expect(subtitleContrastStroke('#123')).toBe('#FFFFFF')
  })
})

describe('shared subtitle painter', () => {
  it('paints bold coloured text, scaled stroke, opacity background and top-left placement', () => {
    const { ctx, canvasContext } = drawingContext()
    const bounds = paintSubtitle(canvasContext, 1920, 1080, 'Title', resolveSubtitleStyle('md', {
      fontSizeRatio: 0.1, fontFamily: 'serif', color: '#00ff00', bold: true, strokeWidth: 4,
      strokeColor: '#ff0000', backgroundColor: '#0000ff', backgroundOpacity: 0.5,
      position: 'top', alignment: 'left', verticalMarginRatio: 0.1,
    }))
    expect(ctx.font).toBe('bold 108px serif')
    expect(ctx.textAlign).toBe('left')
    expect(ctx.lineWidth).toBe(4)
    expect(ctx.fillStyle).toBe('#00FF00')
    expect(ctx.strokeStyle).toBe('#FF0000')
    expect(ctx.fillRect).toHaveBeenCalledOnce()
    expect(ctx.fillText).toHaveBeenCalledWith('Title', 96, 216, 1728)
    expect(bounds).toMatchObject({ left: 74, top: 86 })
    expect(ctx.restore).toHaveBeenCalledOnce()
  })

  it('uses the same minimum font size for preview and export and honours a zero stroke', () => {
    const { ctx, canvasContext } = drawingContext()
    const canvas = { width: 160, height: 90, getContext: () => canvasContext } as unknown as HTMLCanvasElement
    drawSubtitleOverlay(canvas, 'Hi', 'sm', { strokeWidth: 0, alignment: 'right', position: 'center' })
    expect(ctx.font).toBe('12px sans-serif')
    expect(ctx.strokeText).not.toHaveBeenCalled()
    expect(ctx.fillRect).not.toHaveBeenCalled()
    expect(ctx.fillText).toHaveBeenCalledWith('Hi', 152, 51, 144)
  })

  it('preserves explicit line breaks and wraps Chinese and western lines', () => {
    const { ctx, canvasContext } = drawingContext()
    paintSubtitle(canvasContext, 100, 200, '一二三四五六七八九十一\nhello world', resolveSubtitleStyle('md'))
    expect(ctx.fillText.mock.calls.map(call => call[0])).toEqual(['一二三四五六七八九', '十一', 'hello', 'world'])
  })

  it('shadows only the first text pass and clears it before the fill', () => {
    const { textCalls, canvasContext } = drawingContext()
    paintSubtitle(canvasContext, 1920, 1080, 'Shadow', resolveSubtitleStyle('md', { shadowColor: '#123456', shadowBlur: 8, shadowOffset: 2 }))
    expect(textCalls('strokeText')[0]).toMatchObject({ shadowColor: '#123456', shadowBlur: 8, shadowOffsetX: 2, shadowOffsetY: 2, strokeStyle: '#000000' })
    expect(textCalls('fillText')[0]).toMatchObject({ shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 })
    // 无描边时阴影跟随填充
    const plain = drawingContext()
    paintSubtitle(plain.canvasContext, 1920, 1080, 'Shadow', resolveSubtitleStyle('md', { strokeWidth: 0, shadowBlur: 4 }))
    expect(plain.ctx.strokeText).not.toHaveBeenCalled()
    expect(plain.textCalls('fillText')[0]).toMatchObject({ shadowColor: '#000000', shadowBlur: 4, shadowOffsetX: 0 })
  })

  it('leaves shadow state untouched when no shadow is configured', () => {
    const { textCalls, canvasContext } = drawingContext()
    paintSubtitle(canvasContext, 1920, 1080, 'Plain', resolveSubtitleStyle('md'))
    expect(textCalls('fillText')[0]).toMatchObject({ shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0 })
  })

  it('derives the automatic stroke colour from the text and keeps an explicit width', () => {
    const { ctx, canvasContext } = drawingContext()
    paintSubtitle(canvasContext, 1920, 1080, 'Auto', resolveSubtitleStyle('md', { color: '#FFD43B', autoStroke: true }))
    expect(ctx.strokeStyle).toBe('#000000')
    expect(ctx.lineWidth).toBe(8)
    paintSubtitle(canvasContext, 1920, 1080, 'Auto', resolveSubtitleStyle('md', { color: '#112233', autoStroke: true, strokeWidth: 5 }))
    expect(ctx.strokeStyle).toBe('#FFFFFF')
    expect(ctx.lineWidth).toBe(5)
  })

  it('renders the second track beneath the primary block in its own colour and scale', () => {
    const { textCalls, canvasContext } = drawingContext()
    const bounds = paintSubtitle(canvasContext, 1080, 1920, '原句', resolveSubtitleStyle('md', {
      strokeWidth: 0, secondary: { color: '#7FE3C6', fontScale: 0.5 },
    }), 'Line')
    const [primary, secondary] = textCalls('fillText')
    expect([primary.args[0], primary.args[1], primary.args[3], primary.font, primary.fillStyle]).toEqual(['原句', 540, 972, '86px sans-serif', '#FFFFFF'])
    expect(primary.args[2]).toBeCloseTo(1705.9, 6)
    expect([secondary.args[0], secondary.args[1], secondary.args[3], secondary.font, secondary.fillStyle]).toEqual(['Line', 540, 972, '43px sans-serif', '#7FE3C6'])
    expect(secondary.args[2]).toBeCloseTo(1805, 6)
    // 包围盒覆盖两轨：第二轨 "Line" 更宽，左界由它决定
    expect(bounds).toMatchObject({ left: 503, top: 1602, width: 74, height: 236 })
    // 样式未启用第二轨时同一段文本只画主轨
    const off = drawingContext()
    paintSubtitle(off.canvasContext, 1080, 1920, '原句', resolveSubtitleStyle('md', { strokeWidth: 0 }), 'Line')
    expect(off.ctx.fillText).toHaveBeenCalledOnce()
  })

  it('keeps subtitles inside the platform safe zone with the same geometry at export and preview sizes', () => {
    const exportCtx = drawingContext()
    const previewCtx = drawingContext()
    const style: SubtitleStyle = { strokeWidth: 4, shadowBlur: 8, shadowOffset: 2, secondary: { color: '#7FE3C6', fontScale: 0.8 }, platformSafeZone: 'douyin', alignment: 'left' }
    paintSubtitle(exportCtx.canvasContext, 1080, 1920, '主', resolveSubtitleStyle('md', style), '次')
    paintSubtitle(previewCtx.canvasContext, 540, 960, '主', resolveSubtitleStyle('md', style), '次')
    const exported = exportCtx.textCalls('fillText')
    const previewed = previewCtx.textCalls('fillText')
    expect(exported.map(call => call.args[0])).toEqual(['主', '次'])
    roughly(exported[0].args.slice(1), [64.8, 1386.75, 885.6])
    // 安全区把底部边距从 6% 抬到平台下沿 20%（1536），并让第二轨的下伸部停在线内（未启用时基线在 1679.9）
    expect(exported[1].args[2]).toBeCloseTo(1536 - 69 * 0.35, 6)
    for (const [index, call] of previewed.entries()) {
      const reference = exported[index]
      expect(call.args[1]).toBeCloseTo(reference.args[1] / 2, 10)
      expect(call.args[2]).toBeCloseTo(reference.args[2] / 2, -1)
      expect(call.args[3]).toBeCloseTo(reference.args[3] / 2, 10)
      expect(call.shadowBlur).toBeCloseTo(reference.shadowBlur / 2, 10)
      expect(call.shadowOffsetX).toBeCloseTo(reference.shadowOffsetX / 2, 10)
      expect(call.lineWidth).toBeCloseTo(reference.lineWidth / 2, 10)
    }
  })

  it('centres inside an asymmetric zone and raises the top margin for landscape zones', () => {
    const { ctx, canvasContext } = drawingContext()
    paintSubtitle(canvasContext, 1080, 1920, 'Centre', resolveSubtitleStyle('md', { platformSafeZone: 'douyin', strokeWidth: 0 }))
    expect(ctx.fillText.mock.lastCall?.[0]).toBe('Centre')
    roughly(ctx.fillText.mock.lastCall!.slice(1), [1080 * 0.47, 1536 - 86 * 0.35, 885.6])
    paintSubtitle(canvasContext, 1920, 1080, 'Top', resolveSubtitleStyle('md', { platformSafeZone: 'landscape', position: 'top', verticalMarginRatio: 0.02, strokeWidth: 0 }))
    expect(ctx.fillText.mock.lastCall?.[0]).toBe('Top')
    roughly(ctx.fillText.mock.lastCall!.slice(1), [960, 103, 1728])
  })

  it('paints safe-area guides only on the preview canvas and never in the export clip', async () => {
    const { ctx, canvasContext } = drawingContext()
    const canvas = { width: 540, height: 960, getContext: () => canvasContext } as unknown as HTMLCanvasElement
    drawSubtitleOverlay(canvas, 'Safe', 'md', { platformSafeZone: 'douyin' }, { safeAreaGuides: true })
    // 遮罩四条边：顶部、左侧、右侧、底部（安全区之外）
    const mask = [[0, 0, 540, 115.2], [0, 115.2, 32.4, 844.8], [475.2, 115.2, 64.8, 844.8], [32.4, 768, 442.8, 192]]
    expect(ctx.fillRect.mock.calls).toHaveLength(4)
    ctx.fillRect.mock.calls.forEach((call, index) => roughly(call, mask[index]))
    roughly(ctx.strokeRect.mock.calls[0], [32.4, 115.2, 442.8, 652.8])
    expect(ctx.setLineDash).toHaveBeenCalledTimes(2)
    expect(ctx.fillText.mock.lastCall?.[0]).toBe('Safe')
    roughly(ctx.fillText.mock.lastCall!.slice(1), [253.8, 768 - 43 * 0.35, 442.8])
    ctx.strokeRect.mockClear()
    drawSubtitleOverlay(canvas, 'Safe', 'md', { platformSafeZone: 'douyin' }, { safeAreaGuides: false })
    expect(ctx.strokeRect).not.toHaveBeenCalled()
    class TestCanvas {
      constructor(public width: number, public height: number) {}
      getContext() { return canvasContext }
    }
    class TestFrame { close() {} }
    vi.stubGlobal('OffscreenCanvas', TestCanvas)
    vi.stubGlobal('VideoFrame', TestFrame)
    const clip = new StyledSubtitleClip([{ start: 0, end: 1_000_000, text: 'Safe' }], 540, 960, 'md', { platformSafeZone: 'douyin' })
    await clip.tick(0)
    expect(ctx.strokeRect).not.toHaveBeenCalled()
    roughly(ctx.fillText.mock.lastCall!.slice(1), [253.8, 768 - 43 * 0.35, 442.8])
    clip.destroy()
  })
})

describe('StyledSubtitleClip', () => {
  it('draws every overlapping caption and clears ended lines on the next frame', async () => {
    const { ctx, canvasContext } = drawingContext()
    class TestCanvas {
      constructor(public width: number, public height: number) {}
      getContext() { return canvasContext }
    }
    class TestFrame { close() {} }
    vi.stubGlobal('OffscreenCanvas', TestCanvas)
    vi.stubGlobal('VideoFrame', TestFrame)
    const clip = new StyledSubtitleClip([
      { start: 0, end: 2_000_000, text: 'First' },
      { start: 1_000_000, end: 3_000_000, text: 'Second' },
    ], 640, 360, 'md')
    await clip.tick(1_500_000)
    expect(ctx.fillText.mock.calls.map(call => call[0])).toEqual(['First', 'Second'])
    ctx.fillText.mockClear()
    await clip.tick(2_000_000)
    expect(ctx.fillText.mock.calls.map(call => call[0])).toEqual(['Second'])
    clip.destroy()
  })

  it('renders the second track and repaints only when either track changes', async () => {
    const { ctx, canvasContext } = drawingContext()
    class TestCanvas {
      constructor(public width: number, public height: number) {}
      getContext() { return canvasContext }
    }
    class TestFrame { close() {} }
    vi.stubGlobal('OffscreenCanvas', TestCanvas)
    vi.stubGlobal('VideoFrame', TestFrame)
    const clip = new StyledSubtitleClip([
      { start: 0, end: 2_000_000, text: '主句', text2: 'sub' },
      { start: 2_000_000, end: 3_000_000, text: '次句', text2: 'next' },
    ], 640, 360, 'md', { strokeWidth: 0, secondary: { color: '#7FE3C6' } })
    await clip.tick(500_000)
    expect(ctx.fillText.mock.calls.map(call => call[0])).toEqual(['主句', 'sub'])
    ctx.fillText.mockClear()
    await clip.tick(1_000_000)
    expect(ctx.fillText).not.toHaveBeenCalled()
    await clip.tick(2_500_000)
    expect(ctx.fillText.mock.calls.map(call => call[0])).toEqual(['次句', 'next'])
    clip.destroy()
  })

  it('renders the selected style in microsecond intervals, clears gaps and releases frames', async () => {
    const { ctx, canvasContext } = drawingContext()
    class TestCanvas {
      constructor(public width: number, public height: number) {}
      getContext() { return canvasContext }
    }
    const frames: TestFrame[] = []
    class TestFrame {
      close = vi.fn()
      timestamp: number
      constructor(_source: unknown, options: { timestamp: number }) {
        this.timestamp = options.timestamp
        frames.push(this)
      }
    }
    vi.stubGlobal('OffscreenCanvas', TestCanvas)
    vi.stubGlobal('VideoFrame', TestFrame)
    const clip = new StyledSubtitleClip([
      { start: 100_000, end: 500_000, text: 'Hello' },
      { start: 800_000, end: 1_000_000, text: 'End' },
    ], 320, 180, 'md', { color: '#00ff00', position: 'top', strokeWidth: 0 })
    expect(await clip.ready).toEqual({ width: 320, height: 180, duration: 1_000_000 })
    const first = await clip.tick(100_000)
    const second = await clip.tick(200_000)
    expect((first.video as unknown as TestFrame).timestamp).toBe(100_000)
    expect((second.video as unknown as TestFrame).timestamp).toBe(200_000)
    expect(ctx.fillText).toHaveBeenCalledOnce()
    expect(ctx.fillStyle).toBe('#00FF00')
    expect(ctx.strokeText).not.toHaveBeenCalled()
    await clip.tick(600_000)
    expect(ctx.clearRect).toHaveBeenCalledTimes(2)
    expect(frames[0].close).toHaveBeenCalledOnce()
    expect(await clip.tick(1_000_000)).toEqual({ state: 'done' })
    const clone = await clip.clone()
    expect(clone.meta).toEqual(clip.meta)
    clone.destroy()
    clip.destroy()
    await expect(clip.tick(0)).rejects.toThrow('已释放')
  })
})
