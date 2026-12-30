import type { Node } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import type { LlmNodePresetDto, MaterialAssetDto } from '../../../api/server'
import {
  buildCharacterCastingBoards,
  buildVisualDirectionCompareNodeDraft,
  buildVisualDirectionLockedStyle,
  buildVisualDirectionLookBibleDocument,
  collectVisualDirectionCandidates,
  readIdentityBoardReadout,
  type VisualDirectionCandidate,
} from './visualDirectionModel'

const IDENTITY_BOARD_SPEC = {
  layout: 'identity_board_four_view',
  faceViews: ['front', 'profile'],
  fullBodyViews: ['front', 'back'],
  crossViewConsistency: true,
  referenceRoleIsolation: true,
  neutralReferenceBackground: true,
  readableTextVisible: true,
  brandingVisible: false,
  neutralBaseState: true,
  canonicalNameVisible: false,
  ipSafeOriginal: true,
}

function asset(
  id: string,
  kind: MaterialAssetDto['kind'],
  name: string,
  data: Record<string, unknown>,
  updatedAt = '2026-12-30T00:00:00.000Z',
): MaterialAssetDto {
  return {
    id,
    projectId: 'project-1',
    scope: 'project',
    kind,
    name,
    currentVersion: 1,
    latestVersion: {
      id: `${id}-v1`,
      assetId: id,
      projectId: 'project-1',
      version: 1,
      data,
      note: null,
      createdAt: updatedAt,
    },
    createdAt: updatedAt,
    updatedAt,
  }
}

describe('readIdentityBoardReadout', () => {
  it('mirrors the four-view contract only when every structural field matches', () => {
    const readout = readIdentityBoardReadout({ identityBoardSpec: IDENTITY_BOARD_SPEC })
    expect(readout?.faceViews).toEqual(['front', 'profile'])
    expect(readout?.fullBodyViews).toEqual(['front', 'back'])
    expect(readout?.flags.find((flag) => flag.key === 'crossViewConsistency')?.value).toBe(true)
    expect(readout?.flags.find((flag) => flag.key === 'brandingVisible')?.value).toBe(false)
    expect(readout?.flags.find((flag) => flag.key === 'brandingVisible')?.label).toBe('无品牌标识')
  })

  it('rejects boards that are not the four-view layout instead of guessing', () => {
    expect(readIdentityBoardReadout({})).toBeNull()
    expect(readIdentityBoardReadout({ identityBoardSpec: { ...IDENTITY_BOARD_SPEC, layout: 'turnaround' } })).toBeNull()
    expect(readIdentityBoardReadout({ identityBoardSpec: { ...IDENTITY_BOARD_SPEC, faceViews: ['front'] } })).toBeNull()
  })
})

describe('buildCharacterCastingBoards', () => {
  const assets = [
    asset('anchor-pending', 'character', '沈青', {
      imageUrl: 'https://cdn.example.invalid/anchor-pending.png',
      characterAssetRole: 'identity_anchor',
      roleName: '沈青',
      approvalStatus: 'needs_confirmation',
      identityAnchors: ['银色发簪', '左眉浅疤'],
      prohibitedDrift: ['不得改变发色'],
      identityBoardSpec: IDENTITY_BOARD_SPEC,
    }, '2026-12-28T00:00:00.000Z'),
    asset('anchor-approved', 'character', '沈青', {
      imageUrl: 'https://cdn.example.invalid/anchor-approved.png',
      characterAssetRole: 'identity_anchor',
      roleName: '沈青',
      approvalStatus: 'approved',
      identityAnchors: ['银色发簪'],
      prohibitedDrift: [],
    }, '2026-12-29T00:00:00.000Z'),
    asset('variant-1', 'character', '沈青', {
      imageUrl: 'https://cdn.example.invalid/variant-1.png',
      characterAssetRole: 'state_variant',
      roleName: '沈青',
      stateKey: 'rain',
      stateDescription: '雨夜湿发',
    }, '2026-12-30T00:00:00.000Z'),
    asset('pose-1', 'pose', '沈青 侧身', {
      imageUrl: 'https://cdn.example.invalid/pose-1.png',
      roleName: '沈青',
    }, '2026-12-27T00:00:00.000Z'),
    asset('ensemble-1', 'ensemble', '客栈群像', {
      imageUrl: 'https://cdn.example.invalid/ensemble-1.png',
      characterRoleNames: ['沈青', '李长安'],
    }, '2026-12-27T00:00:00.000Z'),
    asset('voice-1', 'voice', '沈青 声音', {
      voiceCharacter: '低沉女声',
      characterAssetRole: 'voice',
      roleName: '沈青',
    }, '2026-12-27T00:00:00.000Z'),
    asset('scene-1', 'scene', '山门', { imageUrl: 'https://cdn.example.invalid/scene.png' }),
  ]

  it('groups a character into default / costume / pose / ensemble / voice boards', () => {
    const boards = buildCharacterCastingBoards(assets)
    const shenQing = boards.find((board) => board.key === '沈青')
    expect(shenQing).toBeDefined()
    expect(shenQing?.groups.default.map((item) => item.asset.id)).toEqual(['anchor-approved', 'anchor-pending'])
    expect(shenQing?.groups.costume.map((item) => item.asset.id)).toEqual(['variant-1'])
    expect(shenQing?.groups.pose.map((item) => item.asset.id)).toEqual(['pose-1'])
    expect(shenQing?.groups.voice.map((item) => item.asset.id)).toEqual(['voice-1'])
    expect(boards.find((board) => board.key === '客栈群像')?.groups.ensemble.map((item) => item.asset.id)).toEqual(['ensemble-1'])
    expect(boards.some((board) => board.key === '山门')).toBe(false)
  })

  it('prefers the approved identity anchor and keeps identity facts for the board', () => {
    const board = buildCharacterCastingBoards(assets).find((item) => item.key === '沈青')
    expect(board?.anchor?.asset.id).toBe('anchor-approved')
    expect(board?.coverUrl).toBe('https://cdn.example.invalid/anchor-approved.png')
    expect(board?.groups.default[0].approved).toBe(true)
    const pending = board?.groups.default[1]
    expect(pending?.approvalLabel).toBe('待确认')
    expect(pending?.identityBoard?.layout).toBe('identity_board_four_view')
    expect(pending?.identityAnchors).toEqual(['银色发簪', '左眉浅疤'])
    expect(pending?.prohibitedDrift).toEqual(['不得改变发色'])
    expect(board?.groups.costume[0].stateLabel).toBe('rain · 雨夜湿发')
  })
})

function node(id: string, data: Record<string, unknown>): Node {
  return { id, type: 'taskNode', position: { x: 0, y: 0 }, data }
}

const PRESET: LlmNodePresetDto = {
  id: 'preset-ink',
  title: '水墨淡彩',
  type: 'image',
  prompt: '低饱和水墨质感，宣纸颗粒',
  referenceImageUrl: 'https://cdn.example.invalid/preset-ink.png',
  scope: 'base',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}

describe('collectVisualDirectionCandidates', () => {
  it('collects generated comparisons, canvas results, project styles and presets, deduped by image', () => {
    const candidates = collectVisualDirectionCandidates({
      nodes: [
        node('img-1', { kind: 'image', status: 'success', imageUrl: 'https://cdn.example.invalid/canvas-a.png' }),
        node('cmp-1', {
          kind: 'imageEdit',
          status: 'success',
          imageUrl: 'https://cdn.example.invalid/cmp-1.png',
          visualDirectionCompare: { version: 'visual-direction-compare/v1', candidateId: 'preset:preset-ink', directionTitle: '水墨淡彩', characterKey: '沈青' },
          visualDirectionStylePrompt: '低饱和水墨质感',
        }),
      ],
      styleAssets: [
        asset('style-1', 'style', '低饱和胶片', { imageUrl: 'https://cdn.example.invalid/canvas-a.png', prompt: '低饱和胶片颗粒' }),
        asset('style-2', 'style', '霓虹夜景', { imageUrl: 'https://cdn.example.invalid/neon.png' }),
      ],
      presets: [PRESET, { ...PRESET, id: 'preset-none', title: '无封面预设', referenceImageUrl: undefined }],
    })

    expect(candidates.map((candidate) => candidate.id)).toEqual([
      'generated:cmp-1',
      'canvas:https://cdn.example.invalid/canvas-a.png',
      'material:style-2',
      'preset:preset-ink',
    ])
    expect(candidates[0]).toMatchObject({ source: 'generated', characterKey: '沈青', directionTitle: '水墨淡彩', stylePrompt: '低饱和水墨质感' })
    // 画布已有出图与项目风格素材指向同一张图：只保留先到的画布来源。
    expect(candidates[1]).toMatchObject({ source: 'canvas', imageUrl: 'https://cdn.example.invalid/canvas-a.png' })
    expect(candidates[2]).toMatchObject({ source: 'material', title: '霓虹夜景', stylePrompt: '' })
    expect(candidates[3]).toMatchObject({ source: 'preset', title: '水墨淡彩', stylePrompt: '低饱和水墨质感，宣纸颗粒' })
  })
})

const CANDIDATE: VisualDirectionCandidate = {
  id: 'preset:preset-ink',
  source: 'preset',
  title: '水墨淡彩',
  imageUrl: 'https://cdn.example.invalid/preset-ink.png',
  stylePrompt: '低饱和水墨质感',
}

describe('buildVisualDirectionCompareNodeDraft', () => {
  it('reuses the imageEdit contract, locks identity and marks the node as a non-production design candidate', () => {
    const draft = buildVisualDirectionCompareNodeDraft({
      sourceNodeId: 'anchor-node',
      anchorImageUrl: 'https://cdn.example.invalid/anchor.png',
      characterName: '沈青',
      characterKey: '沈青',
      candidate: CANDIDATE,
      imageModel: 'gpt-image-2',
    })
    expect(draft.label).toBe('沈青·视觉方向·水墨淡彩')
    expect(draft.data).toMatchObject({
      kind: 'imageEdit',
      sampleCount: 1,
      imageModel: 'gpt-image-2',
      referenceImages: ['https://cdn.example.invalid/anchor.png'],
      referenceImageNodeIds: ['anchor-node'],
      suppressUpstreamPrompts: true,
      referenceType: 'character',
      roleName: '沈青',
      characterAssetRole: 'design_candidate',
      approvalStatus: 'needs_confirmation',
      productionEligible: false,
      skipCanvasIndexSync: true,
      visualDirectionCompare: { version: 'visual-direction-compare/v1', candidateId: 'preset:preset-ink', directionTitle: '水墨淡彩', characterKey: '沈青' },
    })
    expect(String(draft.data.prompt)).toContain('「沈青」作为唯一身份锚')
    expect(String(draft.data.prompt)).toContain('面部身份、发型、服装、体型与核心识别物严格保持不变')
    expect(String(draft.data.prompt)).toContain('视觉方向说明：低饱和水墨质感')
  })

  it('refuses to build without an anchor image or an image edit model', () => {
    const base = { sourceNodeId: 'anchor-node', anchorImageUrl: 'https://cdn.example.invalid/anchor.png', characterName: '沈青', characterKey: '沈青', candidate: CANDIDATE, imageModel: 'gpt-image-2' }
    expect(() => buildVisualDirectionCompareNodeDraft({ ...base, anchorImageUrl: ' ' })).toThrow('身份锚')
    expect(() => buildVisualDirectionCompareNodeDraft({ ...base, imageModel: '' })).toThrow('图片编辑模型')
  })
})

describe('lock builders', () => {
  it('builds a project/chapter style lock from the chosen direction without touching system defaults', () => {
    expect(buildVisualDirectionLockedStyle(CANDIDATE)).toEqual({
      styleId: 'visual-direction:preset:preset-ink',
      styleName: '水墨淡彩',
      referenceImageUrl: 'https://cdn.example.invalid/preset-ink.png',
      stylePrompt: '低饱和水墨质感',
    })
  })

  it('writes a first-party visual direction document for the look bible compiler', () => {
    const document = buildVisualDirectionLookBibleDocument({ candidate: CANDIDATE })
    expect(document).toContain('# 项目视觉方向｜水墨淡彩')
    expect(document).toContain('- 风格名称：水墨淡彩')
    expect(document).toContain('https://cdn.example.invalid/preset-ink.png')
    expect(document).toContain('- 视觉指令：低饱和水墨质感')
    expect(document).toContain('未覆盖的维度沿用当前激活版本')
    expect(buildVisualDirectionLookBibleDocument({ candidate: { ...CANDIDATE, stylePrompt: '' } }))
      .toContain('以参考图呈现的影调、色调、灯光、材质与摄影质感为准')
  })
})
