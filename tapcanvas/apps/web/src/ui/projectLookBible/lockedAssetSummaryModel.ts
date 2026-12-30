import type { MaterialAssetDto } from '../../api/server'
import type { LockedStyle } from '../../canvas/projectImageSettingsStore'
import { formatMaterialAssetLabel, getMaterialAssetPresentation } from '../materialAssetPresentation'

export type LockedCharacterSummary = Readonly<{
  id: string
  name: string
  imageUrl: string
  label: string
  identityAnchors: readonly string[]
}>

export type LockedStyleSummary = Readonly<{
  name: string
  imageUrl: string | null
  label: string
}>

export type LockedAssetSummary = Readonly<{
  style: LockedStyleSummary | null
  characters: readonly LockedCharacterSummary[]
}>

const MATERIAL_STYLE_PREFIX = 'material:'

export function isLockedCharacterAsset(asset: MaterialAssetDto): boolean {
  if (asset.kind !== 'character') return false
  const presentation = getMaterialAssetPresentation(asset)
  return presentation.characterAssetRole === 'identity_anchor' || presentation.approvalLabel === '已确认'
}

export function buildLockedAssetSummary(input: {
  style: LockedStyle | null
  assets: readonly MaterialAssetDto[]
  maxCharacters?: number
}): LockedAssetSummary {
  const materialId = input.style?.styleId.startsWith(MATERIAL_STYLE_PREFIX)
    ? input.style.styleId.slice(MATERIAL_STYLE_PREFIX.length)
    : ''
  const styleAsset = materialId
    ? input.assets.find((asset) => asset.id === materialId) ?? null
    : null
  const stylePresentation = styleAsset ? getMaterialAssetPresentation(styleAsset) : null
  const style: LockedStyleSummary | null = input.style
    ? {
      name: input.style.styleName || styleAsset?.name || '已锁定风格',
      imageUrl: input.style.referenceImageUrl || stylePresentation?.imageUrl || null,
      label: stylePresentation ? formatMaterialAssetLabel(stylePresentation) : '已锁定风格',
    }
    : null
  const maxCharacters = input.maxCharacters ?? 4
  const characters = input.assets
    .filter(isLockedCharacterAsset)
    .slice(0, maxCharacters)
    .map((asset): LockedCharacterSummary => {
      const presentation = getMaterialAssetPresentation(asset)
      return {
        id: asset.id,
        name: asset.name,
        imageUrl: presentation.imageUrl,
        label: formatMaterialAssetLabel(presentation),
        identityAnchors: presentation.identityAnchors,
      }
    })
  return { style, characters }
}
