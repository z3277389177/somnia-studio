import { describe, expect, it } from 'vitest'
import type { MaterialAssetDto } from '../../api/server'
import type { LockedStyle } from '../../canvas/projectImageSettingsStore'
import { buildLockedAssetSummary, isLockedCharacterAsset } from './lockedAssetSummaryModel'

function materialAsset(input: {
  id: string
  kind: MaterialAssetDto['kind']
  name: string
  data: Record<string, unknown>
}): MaterialAssetDto {
  return {
    id: input.id,
    projectId: '',
    scope: 'personal',
    kind: input.kind,
    name: input.name,
    currentVersion: 1,
    latestVersion: {
      id: `v-${input.id}`,
      assetId: input.id,
      projectId: '',
      version: 1,
      data: input.data,
      note: null,
      createdAt: '2026-12-24T03:00:00.000Z',
    },
    createdAt: '2026-12-24T03:00:00.000Z',
    updatedAt: '2026-12-24T03:00:00.000Z',
  }
}

describe('buildLockedAssetSummary', () => {
  const assets: MaterialAssetDto[] = [
    materialAsset({
      id: 'char-anchor',
      kind: 'character',
      name: '夜班女刑警',
      data: { imageUrl: 'https://cdn.example.com/anchor.png', characterAssetRole: 'identity_anchor', approvalStatus: 'approved', identityAnchors: ['短发', '长风衣'] },
    }),
    materialAsset({
      id: 'char-draft',
      kind: 'character',
      name: '路人甲',
      data: { imageUrl: 'https://cdn.example.com/extra.png', characterAssetRole: 'state_variant' },
    }),
    materialAsset({
      id: 'style-1',
      kind: 'style',
      name: '冷色胶片',
      data: { imageUrl: 'https://cdn.example.com/style.png', approvalStatus: 'approved' },
    }),
  ]

  it('picks identity anchors and approved character cards with Chinese labels', () => {
    expect(assets.filter(isLockedCharacterAsset).map((asset) => asset.id)).toEqual(['char-anchor'])
    const summary = buildLockedAssetSummary({
      style: { styleId: 'material:style-1', styleName: '冷色胶片', referenceImageUrl: null, stylePrompt: '' },
      assets,
    })
    expect(summary.style).toEqual({
      name: '冷色胶片',
      imageUrl: 'https://cdn.example.com/style.png',
      label: '风格 · 已确认',
    })
    expect(summary.characters).toEqual([{
      id: 'char-anchor',
      name: '夜班女刑警',
      imageUrl: 'https://cdn.example.com/anchor.png',
      label: '主身份锚 · 已确认',
      identityAnchors: ['短发', '长风衣'],
    }])
  })

  it('keeps preset styles without a material asset and returns empty when nothing is locked', () => {
    const summary = buildLockedAssetSummary({
      style: { styleId: 'preset-1', styleName: '胶片预设', referenceImageUrl: 'https://cdn.example.com/preset.png', stylePrompt: '' },
      assets,
    })
    expect(summary.style).toEqual({
      name: '胶片预设',
      imageUrl: 'https://cdn.example.com/preset.png',
      label: '已锁定风格',
    })
    expect(buildLockedAssetSummary({ style: null, assets: [] })).toEqual({ style: null, characters: [] })
  })
})
