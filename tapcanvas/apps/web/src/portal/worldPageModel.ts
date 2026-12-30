import type { AiCharacterLibraryCharacterDto } from '@tapcanvas/character-bible-protocol'
import type { MaterialAssetDto, WorldInfoPromptDto } from '../api/server'

export type WorldInfoEntryKind = 'character' | 'scene' | 'prop' | 'style' | 'text'
export type WorldInfoKindFilter = 'all' | WorldInfoEntryKind | 'other'

export const WORLD_KIND_OPTIONS: readonly { key: WorldInfoEntryKind; label: string }[] = [
  { key: 'character', label: '角色' },
  { key: 'scene', label: '场景' },
  { key: 'prop', label: '道具' },
  { key: 'style', label: '风格' },
  { key: 'text', label: '文本' },
]

export const WORLD_KIND_FILTERS: readonly { key: WorldInfoKindFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  ...WORLD_KIND_OPTIONS.map((option) => ({ key: option.key as WorldInfoKindFilter, label: option.label })),
  { key: 'other', label: '其他' },
]

const KIND_LABELS: Record<string, string> = {
  character: '角色',
  scene: '场景',
  prop: '道具',
  style: '风格',
  text: '文本',
  ensemble: '群像',
  pose: '姿态',
  voice: '音色',
}

export function worldKindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? '其他'
}

export function worldKindGroup(kind: string): WorldInfoKindFilter {
  return kind === 'character' || kind === 'scene' || kind === 'prop' || kind === 'style' || kind === 'text'
    ? kind
    : 'other'
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return Array.from(new Set(
    value.map((item) => readString(item)).filter(Boolean),
  ))
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

export function readWorldInfoPrompt(data: unknown): WorldInfoPromptDto {
  const wi = readRecord(readRecord(data).wi)
  const prompt: WorldInfoPromptDto = {}
  const triggerKeys = readStringArray(wi.triggerKeys)
  if (triggerKeys.length) prompt.triggerKeys = triggerKeys
  const lockText = readString(wi.lockText)
  if (lockText) prompt.lockText = lockText
  const negativeText = readString(wi.negativeText)
  if (negativeText) prompt.negativeText = negativeText
  if (typeof wi.constant === 'boolean') prompt.constant = wi.constant
  if (typeof wi.tailReinforce === 'boolean') prompt.tailReinforce = wi.tailReinforce
  if (typeof wi.priority === 'number' && Number.isFinite(wi.priority)) {
    prompt.priority = clampPriority(wi.priority)
  }
  return prompt
}

export function readWorldEntryImageUrl(asset: MaterialAssetDto): string {
  const data = readRecord(asset.latestVersion?.data)
  return readString(data.imageUrl) || readString(data.url) || readString(data.thumbnailUrl)
}

export function clampPriority(value: number): number {
  if (!Number.isFinite(value)) return 100
  return Math.max(0, Math.min(1000, Math.round(value)))
}

export type WorldInfoFormValues = {
  name: string
  kind: string
  imageUrl: string
  triggerKeysText: string
  lockText: string
  negativeText: string
  constant: boolean
  tailReinforce: boolean
  priority: number
}

export function entryToFormValues(asset: MaterialAssetDto): WorldInfoFormValues {
  const prompt = readWorldInfoPrompt(asset.latestVersion?.data)
  return {
    name: asset.name,
    kind: asset.kind,
    imageUrl: readWorldEntryImageUrl(asset),
    triggerKeysText: (prompt.triggerKeys ?? []).join('，'),
    lockText: prompt.lockText ?? '',
    negativeText: prompt.negativeText ?? '',
    constant: prompt.constant === true,
    tailReinforce: prompt.tailReinforce === true,
    priority: prompt.priority ?? 100,
  }
}

export function splitTriggerKeys(text: string): string[] {
  return Array.from(new Set(
    text.split(/[,，、\n]/).map((item) => item.trim()).filter(Boolean),
  ))
}

export type WorldInfoSavePayload = {
  name: string
  imageUrl: string | null
  wi: WorldInfoPromptDto | null
}

export function formValuesToSavePayload(values: WorldInfoFormValues): WorldInfoSavePayload {
  const triggerKeys = splitTriggerKeys(values.triggerKeysText)
  const lockText = values.lockText.trim()
  const negativeText = values.negativeText.trim()
  const priority = clampPriority(values.priority)
  const hasContent = triggerKeys.length > 0 || Boolean(lockText) || Boolean(negativeText) || values.constant || values.tailReinforce
  const wi: WorldInfoPromptDto | null = hasContent
    ? {
        ...(triggerKeys.length ? { triggerKeys } : {}),
        ...(lockText ? { lockText } : {}),
        ...(negativeText ? { negativeText } : {}),
        constant: values.constant,
        tailReinforce: values.tailReinforce,
        priority,
      }
    : null
  return {
    name: values.name.trim(),
    imageUrl: values.imageUrl.trim() || null,
    wi,
  }
}

export function filterWorldEntries(input: {
  entries: readonly MaterialAssetDto[]
  kind: WorldInfoKindFilter
  query: string
}): MaterialAssetDto[] {
  const query = input.query.trim().toLocaleLowerCase()
  return input.entries.filter((entry) => {
    if (input.kind !== 'all' && worldKindGroup(entry.kind) !== input.kind) return false
    if (!query) return true
    const prompt = readWorldInfoPrompt(entry.latestVersion?.data)
    const text = [
      entry.name,
      worldKindLabel(entry.kind),
      ...(prompt.triggerKeys ?? []),
      prompt.lockText ?? '',
      prompt.negativeText ?? '',
    ].join(' ').toLocaleLowerCase()
    return text.includes(query)
  })
}

export function buildCharacterImportPayload(character: AiCharacterLibraryCharacterDto): {
  name: string
  imageUrl?: string
  wi: WorldInfoPromptDto
} {
  const identityHint = readString(character.identity_hint)
  const rawName = readString(character.name)
  const name = identityHint || rawName || readString(character.character_id) || '未命名角色'
  const triggerKeys = Array.from(new Set([name, rawName].filter(Boolean)))
  const lockParts = [
    identityHint,
    readString(character.outfit),
    readString(character.distinctive_features),
    readString(character.era),
    readString(character.scene),
  ].filter(Boolean)
  const imageUrl = [
    character.full_body_image_url,
    character.three_view_image_url,
    character.closeup_image_url,
    character.expression_image_url,
  ].map((value) => readString(value)).find(Boolean) || ''
  return {
    name,
    ...(imageUrl ? { imageUrl } : {}),
    wi: {
      triggerKeys,
      ...(lockParts.length ? { lockText: lockParts.join(' · ') } : {}),
      tailReinforce: true,
      priority: 100,
    },
  }
}
