import { parseImageModelCatalogConfig } from '../../../config/modelCatalogMeta'
import type { ModelOption } from '../../../config/models'

export type IntentImageOption = Readonly<{ value: string; label: string }>

export type IntentImageControls = Readonly<{
  /** Exact executable model key submitted to the agent. */
  modelKey: string
  resolutionOptions: readonly IntentImageOption[]
  aspectRatioOptions: readonly IntentImageOption[]
  defaultResolution: string
  defaultAspectRatio: string
}>

const SHOT_PLACEHOLDER_ASPECT = '16:9'

function formatSizeOptionLabel(value: string, label: string): string {
  const normalizedLabel = label.trim()
  if (!normalizedLabel || normalizedLabel.toLowerCase() === value.toLowerCase()) return value
  if (normalizedLabel.includes(value)) return normalizedLabel
  return `${value} · ${normalizedLabel}`
}

function uniqueOptions(options: readonly IntentImageOption[]): IntentImageOption[] {
  const seen = new Set<string>()
  return options.filter((option) => {
    if (!option.value || seen.has(option.value)) return false
    seen.add(option.value)
    return true
  })
}

export function resolveIntentImageControls(
  option: ModelOption | null | undefined,
  opts?: { intent?: string },
): IntentImageControls {
  const modelKey = (option?.modelKey || option?.value || '').trim()
  const empty: IntentImageControls = {
    modelKey,
    resolutionOptions: [],
    aspectRatioOptions: [],
    defaultResolution: '',
    defaultAspectRatio: '',
  }
  if (!option) return empty
  const config = parseImageModelCatalogConfig(option.meta)
  if (!config) return empty

  const rawSizeOptions = config.imageSizeOptions.length > 0
    ? config.imageSizeOptions
    : config.resolutionOptions
  const resolutionOptions = uniqueOptions(rawSizeOptions.map((item) => ({
    value: item.value,
    label: formatSizeOptionLabel(item.value, item.label),
  })))
  const aspectRatioOptions = uniqueOptions(config.aspectRatioOptions.map((item) => ({
    value: item.value,
    label: item.label || item.value,
  })))

  const preferredResolution = config.defaultImageSize ?? ''
  const defaultResolution = resolutionOptions.some((item) => item.value === preferredResolution)
    ? preferredResolution
    : resolutionOptions[0]?.value ?? ''

  const preferredAspect = opts?.intent === 'generate_shot_placeholders'
    && aspectRatioOptions.some((item) => item.value === SHOT_PLACEHOLDER_ASPECT)
    ? SHOT_PLACEHOLDER_ASPECT
    : config.defaultAspectRatio ?? ''
  const defaultAspectRatio = aspectRatioOptions.some((item) => item.value === preferredAspect)
    ? preferredAspect
    : aspectRatioOptions[0]?.value ?? ''

  return {
    modelKey,
    resolutionOptions,
    aspectRatioOptions,
    defaultResolution,
    defaultAspectRatio,
  }
}
