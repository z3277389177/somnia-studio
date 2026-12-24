export type ImageEditSizeOption = {
  value: string
  label: string
  width: number
  height: number
}

export const IMAGE_EDIT_SIZE_OPTIONS: readonly ImageEditSizeOption[] = [
  {
    value: '1280x720',
    label: '1280x720 · 720P横屏',
    width: 1280,
    height: 720,
  },
  {
    value: '720x1280',
    label: '720x1280 · 720P竖屏',
    width: 720,
    height: 1280,
  },
  {
    value: '1792x1024',
    label: '1792x1024 · 宽画幅大图',
    width: 1792,
    height: 1024,
  },
  {
    value: '1024x1792',
    label: '1024x1792 · 竖画幅大图',
    width: 1024,
    height: 1792,
  },
] as const

export const DEFAULT_IMAGE_EDIT_SIZE = '1280x720'

export function normalizeImageEditSize(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim().replace(/\s+/g, '') : ''
  const matched = IMAGE_EDIT_SIZE_OPTIONS.find((option) => option.value === raw)
  return matched?.value || DEFAULT_IMAGE_EDIT_SIZE
}

export function resolveImageEditSizeOption(value: unknown): ImageEditSizeOption {
  const normalized = normalizeImageEditSize(value)
  return IMAGE_EDIT_SIZE_OPTIONS.find((option) => option.value === normalized) || IMAGE_EDIT_SIZE_OPTIONS[0]
}

export function toAspectRatioFromImageEditSize(value: unknown): string {
  const option = resolveImageEditSizeOption(value)
  return option.width >= option.height ? '16:9' : '9:16'
}

export function parseImageEditSizeDimensions(
  value: unknown,
): { width: number; height: number } {
  const option = resolveImageEditSizeOption(value)
  return {
    width: option.width,
    height: option.height,
  }
}
