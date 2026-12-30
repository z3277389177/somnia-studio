// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MantineProvider } from '@mantine/core'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SubtitleStyleControls } from './SubtitleStyleControls'
import type { SubtitleStyle } from './types'
import { SUBTITLE_STYLE_PRESETS } from './subtitleStyle'
afterEach(cleanup)

function ControlledStyleEditor({ onChange }: { onChange: (style: SubtitleStyle) => void }) {
  const [style, setStyle] = useState<SubtitleStyle>({ color: '#FFFFFF', strokeColor: '#000000', backgroundColor: '#112233', backgroundOpacity: 0.4 })
  return <MantineProvider><SubtitleStyleControls fontTier="md" style={style} onChange={(next) => { setStyle(next); onChange(next) }} /></MantineProvider>
}
describe('subtitle style editor', () => {
  it('keeps incomplete color input local and persists only a valid color', () => {
    const change = vi.fn()
    render(<MantineProvider><SubtitleStyleControls fontTier="md" onChange={change} /></MantineProvider>)
    const input = screen.getByLabelText('文字颜色')
    fireEvent.change(input, { target: { value: '#' } })
    expect(change).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(screen.getByText('请输入 #RGB 或 #RRGGBB 颜色')).toBeTruthy()
    fireEvent.change(input, { target: { value: '#FF5500' } })
    expect(change).toHaveBeenCalledWith({ color: '#FF5500' })
    expect(screen.queryByText('请输入 #RGB 或 #RRGGBB 颜色')).toBeNull()
  })

  it('shows a color panel immediately and writes a chosen swatch only to the selected target', () => {
    const change = vi.fn()
    render(<ControlledStyleEditor onChange={change} />)
    expect(screen.getByLabelText('文字颜色饱和度与明度')).toBeTruthy()
    expect(screen.getByLabelText('文字颜色色相')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '#FFD43B' }))
    expect(change).toHaveBeenLastCalledWith({ color: '#FFD43B', strokeColor: '#000000', backgroundColor: '#112233', backgroundOpacity: 0.4 })
    fireEvent.click(screen.getByLabelText('描边'))
    fireEvent.click(screen.getByRole('button', { name: '#4DABF7' }))
    expect(change).toHaveBeenLastCalledWith({ color: '#FFD43B', strokeColor: '#4DABF7', backgroundColor: '#112233', backgroundOpacity: 0.4 })
    fireEvent.click(screen.getByLabelText('背景'))
    fireEvent.click(screen.getByRole('button', { name: '#FF6B6B' }))
    expect(change).toHaveBeenLastCalledWith({ color: '#FFD43B', strokeColor: '#4DABF7', backgroundColor: '#FF6B6B', backgroundOpacity: 0.4 })
    fireEvent.click(screen.getByLabelText('文字'))
    expect((screen.getByLabelText('文字颜色') as HTMLInputElement).value).toBe('#FFD43B')
  })

  it('preserves each unfinished HEX draft when switching targets and can recover using the palette', () => {
    const change = vi.fn()
    render(<ControlledStyleEditor onChange={change} />)
    fireEvent.change(screen.getByLabelText('文字颜色'), { target: { value: '#GG' } })
    fireEvent.blur(screen.getByLabelText('文字颜色'))
    fireEvent.click(screen.getByLabelText('背景'))
    expect((screen.getByLabelText('背景颜色') as HTMLInputElement).value).toBe('#112233')
    fireEvent.change(screen.getByLabelText('背景颜色'), { target: { value: '#ABC' } })
    expect(change).toHaveBeenLastCalledWith({ color: '#FFFFFF', strokeColor: '#000000', backgroundColor: '#ABC', backgroundOpacity: 0.4 })
    fireEvent.click(screen.getByLabelText('文字'))
    expect((screen.getByLabelText('文字颜色') as HTMLInputElement).value).toBe('#GG')
    expect(screen.getByText('请输入 #RGB 或 #RRGGBB 颜色')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '#FFFFFF' }))
    expect((screen.getByLabelText('文字颜色') as HTMLInputElement).value).toBe('#FFFFFF')
    expect(screen.queryByText('请输入 #RGB 或 #RRGGBB 颜色')).toBeNull()
  })

  it('allows keyboard color adjustment without persisting invalid colors', () => {
    const change = vi.fn()
    render(<ControlledStyleEditor onChange={change} />)
    fireEvent.keyDown(screen.getByLabelText('文字颜色饱和度与明度'), { key: 'ArrowLeft' })
    expect(change).toHaveBeenCalled()
    expect(change.mock.lastCall?.[0].color).toMatch(/^#[\da-f]{6}$/i)
  })

  it('renders font options above the editor modal and applies the chosen font', () => {
    const change = vi.fn()
    render(<ControlledStyleEditor onChange={change} />)
    fireEvent.click(screen.getByLabelText('字幕字体', { selector: 'input' }))
    const option = screen.getByRole('option', { name: '衬线' })
    expect((option.closest('.mantine-Select-dropdown') as HTMLElement).style.zIndex).toBe('8400')
    fireEvent.click(option)
    expect(change.mock.lastCall?.[0].fontFamily).toBe('serif')
  })
})

describe('extended subtitle style editor', () => {
  it('applies a style preset in one click and marks it active', () => {
    const change = vi.fn()
    render(<ControlledStyleEditor onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: '双语剧场' }))
    expect(change).toHaveBeenLastCalledWith(SUBTITLE_STYLE_PRESETS.find((item) => item.id === 'cinema-bilingual')!.style)
    expect(screen.getByRole('button', { name: '双语剧场' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '清晰描边' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByLabelText('双语字幕')).toBeChecked()
    expect(screen.getByLabelText('第二轨字号')).toHaveValue('78%')
    expect(screen.getByLabelText('第二轨')).toBeTruthy()
  })

  it('hides the stroke colour while auto stroke is on and restores it when off', () => {
    const change = vi.fn()
    render(<ControlledStyleEditor onChange={change} />)
    fireEvent.click(screen.getByLabelText('自动描边'))
    expect(change.mock.lastCall?.[0]).toEqual({ color: '#FFFFFF', strokeColor: '#000000', backgroundColor: '#112233', backgroundOpacity: 0.4, autoStroke: true })
    expect(screen.queryByLabelText('描边')).toBeNull()
    expect(screen.getByLabelText('阴影')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('自动描边'))
    expect(screen.getByLabelText('描边')).toBeTruthy()
    expect(change.mock.lastCall?.[0].autoStroke).toBe(false)
  })

  it('writes shadow numbers within their ranges only', () => {
    const change = vi.fn()
    render(<ControlledStyleEditor onChange={change} />)
    fireEvent.change(screen.getByLabelText('阴影模糊'), { target: { value: '9' } })
    expect(change.mock.lastCall?.[0]).toMatchObject({ shadowBlur: 9 })
    fireEvent.change(screen.getByLabelText('阴影偏移'), { target: { value: '3' } })
    expect(change.mock.lastCall?.[0]).toMatchObject({ shadowBlur: 9, shadowOffset: 3 })
    fireEvent.change(screen.getByLabelText('阴影模糊'), { target: { value: '99' } })
    expect(change.mock.lastCall?.[0].shadowBlur).toBe(9)
  })

  it('toggles the second track, picks a platform safe zone and switches its guides', () => {
    const change = vi.fn()
    const guides = vi.fn()
    function SafeZoneHarness() {
      const [style, setStyle] = useState<SubtitleStyle>({})
      return <MantineProvider><SubtitleStyleControls fontTier="md" style={style} safeAreaGuides
        onChange={(next) => { setStyle(next); change(next) }} onChangeSafeAreaGuides={guides} /></MantineProvider>
    }
    render(<SafeZoneHarness />)
    expect(screen.queryByLabelText('安全区参考线')).toBeNull()
    fireEvent.click(screen.getByLabelText('双语字幕'))
    expect(change.mock.lastCall?.[0]).toEqual({ secondary: { color: '#7FE3C6', fontScale: 0.8 } })
    fireEvent.click(screen.getByLabelText('第二轨'))
    expect(screen.getByLabelText('第二轨颜色')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('第二轨字号'), { target: { value: '60' } })
    expect(change.mock.lastCall?.[0]).toEqual({ secondary: { color: '#7FE3C6', fontScale: 0.6 } })
    fireEvent.click(screen.getByLabelText('双语字幕'))
    expect(change.mock.lastCall?.[0]).toEqual({})
    expect(screen.queryByLabelText('第二轨')).toBeNull()
    fireEvent.click(screen.getByLabelText('平台安全区', { selector: 'input' }))
    fireEvent.click(screen.getByRole('option', { name: '抖音/小红书 · 9:16' }))
    expect(change.mock.lastCall?.[0]).toEqual({ platformSafeZone: 'douyin' })
    expect(screen.getByLabelText('安全区参考线')).toBeChecked()
    fireEvent.click(screen.getByLabelText('安全区参考线'))
    expect(guides).toHaveBeenLastCalledWith(false)
  })
})
