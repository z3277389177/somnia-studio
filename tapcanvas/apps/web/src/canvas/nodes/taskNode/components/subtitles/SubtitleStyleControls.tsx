import { Button, Divider, Group, NumberInput, Select, Stack, Switch } from '@mantine/core'
import {
  DEFAULT_SUBTITLE_SECONDARY, SUBTITLE_SAFE_ZONES, SUBTITLE_STYLE_PRESETS, matchSubtitleStylePreset, resolveSubtitleStyle,
  subtitleContrastStroke, type SubtitleFontSizeTier, type SubtitleStyle,
} from './subtitleStyle'
import { SubtitleColorPicker, type SubtitleColorTarget, type SubtitleColors } from './SubtitleColorPicker'
import './SubtitleStyleControls.css'

type Props = {
  style?: SubtitleStyle
  fontTier: SubtitleFontSizeTier
  onChange: (style: SubtitleStyle) => void
  safeAreaGuides?: boolean
  onChangeSafeAreaGuides?: (enabled: boolean) => void
}

/** Mantine NumberInput 在清空或越界时给出非数字，统一在入口处拦一次。 */
const onNumber = (min: number, max: number, apply: (value: number) => void) => (value: number | string) => {
  if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) apply(value)
}

export function SubtitleStyleControls({ style, fontTier, onChange, safeAreaGuides, onChangeSafeAreaGuides }: Props) {
  const resolved = resolveSubtitleStyle(fontTier, style)
  const patch = (next: Partial<SubtitleStyle>) => onChange({ ...style, ...next })
  const secondary = resolved.secondary
  const colors: SubtitleColors = {
    color: resolved.color,
    strokeColor: resolved.autoStroke ? subtitleContrastStroke(resolved.color) : resolved.strokeColor,
    shadowColor: resolved.shadowColor,
    backgroundColor: resolved.backgroundColor,
    secondaryColor: secondary?.color ?? DEFAULT_SUBTITLE_SECONDARY.color,
  }
  const targets: SubtitleColorTarget[] = [
    'color', ...(resolved.autoStroke ? [] : ['strokeColor' as const]), 'shadowColor', 'backgroundColor', ...(secondary ? ['secondaryColor' as const] : []),
  ]
  const patchColors = ({ secondaryColor, ...rest }: Partial<SubtitleColors>) => patch({
    ...rest,
    ...(secondaryColor !== undefined ? { secondary: { ...DEFAULT_SUBTITLE_SECONDARY, ...secondary, color: secondaryColor } } : {}),
  })
  const activePreset = matchSubtitleStylePreset(style)
  return <Stack className="subtitle-style-controls" gap={12}>
    <Group className="subtitle-style-controls__presets" role="group" aria-label="字幕风格预设" gap={6}>
      {SUBTITLE_STYLE_PRESETS.map((preset) => (
        <Button key={preset.id} size="compact-xs" radius="sm" variant={activePreset?.id === preset.id ? 'filled' : 'default'}
          aria-pressed={activePreset?.id === preset.id} onClick={() => onChange(preset.style)}>{preset.label}</Button>
      ))}
    </Group>
    <SubtitleColorPicker className="subtitle-style-controls__colors" colors={colors} targets={targets} onChange={patchColors} />
    <Select className="subtitle-style-controls__font" label="字幕字体" size="xs" value={resolved.fontFamily} allowDeselect={false} comboboxProps={{ zIndex: 8400 }}
      data={[{ value: 'sans-serif', label: '无衬线' }, { value: 'serif', label: '衬线' }, { value: 'monospace', label: '等宽' }]}
      onChange={(value) => { if (value === 'sans-serif' || value === 'serif' || value === 'monospace') patch({ fontFamily: value }) }} />
    <NumberInput className="subtitle-style-controls__font-size" label="字号（画面高度百分比）" size="xs" value={resolved.fontSizeRatio * 100} min={1.5} max={15} step={0.1} decimalScale={1} suffix="%" onChange={onNumber(1.5, 15, (value) => patch({ fontSizeRatio: value / 100 }))} />
    <Group className="subtitle-style-controls__stroke" grow><NumberInput className="subtitle-style-controls__stroke-width" label="描边宽度" size="xs" value={resolved.strokeWidth} min={0} max={12} step={0.5} onChange={onNumber(0, 12, (value) => patch({ strokeWidth: value }))} /><Switch className="subtitle-style-controls__bold" label="粗体" checked={resolved.bold} onChange={(event) => patch({ bold: event.currentTarget.checked })} /></Group>
    <Switch className="subtitle-style-controls__auto-stroke" label="自动描边" checked={resolved.autoStroke} onChange={(event) => patch({ autoStroke: event.currentTarget.checked })} />
    <Divider className="subtitle-style-controls__section" label="阴影" labelPosition="left" size="xs" />
    <Group className="subtitle-style-controls__shadow" grow>
      <NumberInput className="subtitle-style-controls__shadow-blur" label="阴影模糊" size="xs" value={resolved.shadowBlur} min={0} max={24} step={1} onChange={onNumber(0, 24, (value) => patch({ shadowBlur: value }))} />
      <NumberInput className="subtitle-style-controls__shadow-offset" label="阴影偏移" size="xs" value={resolved.shadowOffset} min={0} max={20} step={1} onChange={onNumber(0, 20, (value) => patch({ shadowOffset: value }))} />
    </Group>
    <NumberInput className="subtitle-style-controls__opacity" label="背景不透明度" size="xs" value={resolved.backgroundOpacity} min={0} max={1} step={0.1} decimalScale={2} onChange={onNumber(0, 1, (value) => patch({ backgroundOpacity: value }))} />
    <Select className="subtitle-style-controls__position" label="字幕位置" size="xs" value={resolved.position} allowDeselect={false} comboboxProps={{ zIndex: 8400 }} data={[{ value: 'top', label: '顶部' }, { value: 'center', label: '居中' }, { value: 'bottom', label: '底部' }]} onChange={(value) => { if (value === 'top' || value === 'center' || value === 'bottom') patch({ position: value }) }} />
    <Select className="subtitle-style-controls__alignment" label="文字对齐" size="xs" value={resolved.alignment} allowDeselect={false} comboboxProps={{ zIndex: 8400 }} data={[{ value: 'left', label: '左对齐' }, { value: 'center', label: '居中' }, { value: 'right', label: '右对齐' }]} onChange={(value) => { if (value === 'left' || value === 'center' || value === 'right') patch({ alignment: value }) }} />
    <NumberInput className="subtitle-style-controls__margin" label="上下边距（画面高度百分比）" size="xs" value={resolved.verticalMarginRatio * 100} min={0} max={40} step={1} suffix="%" onChange={onNumber(0, 40, (value) => patch({ verticalMarginRatio: value / 100 }))} />
    <Divider className="subtitle-style-controls__section" label="双语第二轨" labelPosition="left" size="xs" />
    <Switch className="subtitle-style-controls__secondary" label="双语字幕" checked={Boolean(secondary)} onChange={(event) => {
      if (!event.currentTarget.checked) { const { secondary: _removed, ...rest } = style ?? {}; onChange(rest) }
      else patch({ secondary: { ...DEFAULT_SUBTITLE_SECONDARY } })
    }} />
    {secondary && <NumberInput className="subtitle-style-controls__secondary-scale" label="第二轨字号" size="xs" value={Math.round(secondary.fontScale * 100)} min={50} max={100} step={1} suffix="%" onChange={onNumber(50, 100, (value) => patch({ secondary: { ...secondary, fontScale: value / 100 } }))} />}
    <Divider className="subtitle-style-controls__section" label="平台安全区" labelPosition="left" size="xs" />
    <Select className="subtitle-style-controls__safe-zone" aria-label="平台安全区" size="xs" value={resolved.platformSafeZone} allowDeselect={false} comboboxProps={{ zIndex: 8400 }}
      data={[{ value: 'none', label: '不启用' }, { value: 'douyin', label: SUBTITLE_SAFE_ZONES.douyin.label }, { value: 'landscape', label: SUBTITLE_SAFE_ZONES.landscape.label }]}
      onChange={(value) => { if (value === 'none' || value === 'douyin' || value === 'landscape') patch({ platformSafeZone: value }) }} />
    {resolved.platformSafeZone !== 'none' && onChangeSafeAreaGuides ? (
      <Switch className="subtitle-style-controls__safe-guides" label="安全区参考线" checked={Boolean(safeAreaGuides)} onChange={(event) => onChangeSafeAreaGuides(event.currentTarget.checked)} />
    ) : null}
  </Stack>
}
