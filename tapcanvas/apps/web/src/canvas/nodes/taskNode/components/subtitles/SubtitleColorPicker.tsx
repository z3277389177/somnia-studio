import { useEffect, useState } from 'react'
import { ColorPicker, ColorSwatch, Group, SegmentedControl, Stack, Text, TextInput } from '@mantine/core'
import './SubtitleColorPicker.css'

export type SubtitleColorTarget = 'color' | 'strokeColor' | 'shadowColor' | 'backgroundColor' | 'secondaryColor'
export type SubtitleColors = Record<SubtitleColorTarget, string>
type Props = {
  className?: string
  colors: SubtitleColors
  /** 当前可见的取色目标：自动描边时隐藏描边色，双语关闭时隐藏第二轨。 */
  targets: readonly SubtitleColorTarget[]
  onChange: (patch: Partial<SubtitleColors>) => void
}

const targetOptions: Record<SubtitleColorTarget, { label: string; inputLabel: string }> = {
  color: { label: '文字', inputLabel: '文字颜色' },
  strokeColor: { label: '描边', inputLabel: '描边颜色' },
  shadowColor: { label: '阴影', inputLabel: '阴影颜色' },
  backgroundColor: { label: '背景', inputLabel: '背景颜色' },
  secondaryColor: { label: '第二轨', inputLabel: '第二轨颜色' },
}
const swatches = ['#FFFFFF', '#000000', '#F1F3F5', '#868E96', '#FF6B6B', '#FF922B', '#FFD43B', '#69DB7C', '#38D9A9', '#4DABF7', '#748FFC', '#DA77F2']
const isHexColor = (value: string) => /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)

function useHexDraft(value: string, onChange: (color: string) => void) {
  const [input, setInput] = useState(value)
  const [error, setError] = useState<string>()
  useEffect(() => { setInput(value); setError(undefined) }, [value])
  return {
    input,
    error,
    update(color: string) {
      setInput(color)
      setError(undefined)
      if (isHexColor(color)) onChange(color)
    },
    validate() {
      if (!isHexColor(input)) setError('请输入 #RGB 或 #RRGGBB 颜色')
    },
  }
}

export function SubtitleColorPicker({ className, colors, targets, onChange }: Props) {
  const [target, setTarget] = useState<SubtitleColorTarget>('color')
  const drafts = {
    color: useHexDraft(colors.color, (color) => onChange({ color })),
    strokeColor: useHexDraft(colors.strokeColor, (strokeColor) => onChange({ strokeColor })),
    shadowColor: useHexDraft(colors.shadowColor, (shadowColor) => onChange({ shadowColor })),
    backgroundColor: useHexDraft(colors.backgroundColor, (backgroundColor) => onChange({ backgroundColor })),
    secondaryColor: useHexDraft(colors.secondaryColor, (secondaryColor) => onChange({ secondaryColor })),
  }
  const activeTarget = targets.includes(target) ? target : targets[0]
  const active = targetOptions[activeTarget]
  const draft = drafts[activeTarget]
  return <Stack className={`subtitle-color-picker ${className ?? ''}`} gap={8}>
    <SegmentedControl className="subtitle-color-picker__targets" fullWidth size="xs" radius="sm" value={activeTarget}
      aria-label="选择字幕颜色目标"
      data={targets.map((value) => ({ value, label: <Group className="subtitle-color-picker__target-label" gap={4} justify="center" wrap="nowrap">
        <ColorSwatch className="subtitle-color-picker__target-swatch" color={colors[value]} size={12} radius={2} />
        <span className="subtitle-color-picker__target-name">{targetOptions[value].label}</span>
      </Group> }))}
      onChange={(value) => { if ((targets as readonly string[]).includes(value)) setTarget(value as SubtitleColorTarget) }} />
    <Text className="subtitle-color-picker__label" size="xs">{active.inputLabel} · 拖动选色或选择常用色</Text>
    <ColorPicker className="subtitle-color-picker__palette" key={activeTarget} fullWidth format="hex" size="sm" value={colors[activeTarget]}
      saturationLabel={`${active.inputLabel}饱和度与明度`} hueLabel={`${active.inputLabel}色相`}
      swatches={swatches} swatchesPerRow={6} onChange={draft.update} />
    <TextInput className="subtitle-color-picker__hex" label={active.inputLabel} description="HEX · #RGB / #RRGGBB" size="xs"
      value={draft.input} error={draft.error} spellCheck={false} onChange={(event) => draft.update(event.currentTarget.value)} onBlur={draft.validate} />
  </Stack>
}
