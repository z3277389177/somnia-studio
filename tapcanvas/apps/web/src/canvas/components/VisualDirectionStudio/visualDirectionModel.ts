import type { Node } from '@xyflow/react'
import type { LlmNodePresetDto, MaterialAssetDto } from '../../../api/server'
import {
  getMaterialAssetPresentation,
  type CharacterAssetRole,
} from '../../../ui/materialAssetPresentation'
import { listCanvasStyleReferenceCandidates } from '../../../ui/styleReference'
import { resolveCoarseStyleCategories } from '../../../ui/styleLibrary/coarseCategory'
import type { LockedStyle } from '../../projectImageSettingsStore'

// ── 定妆板：角色多状态分组 ─────────────────────────────────────────────────

export type CastingBoardGroupId = 'default' | 'costume' | 'pose' | 'ensemble' | 'voice'

export const CASTING_BOARD_GROUPS: ReadonlyArray<{
  id: CastingBoardGroupId
  label: string
  roles: readonly CharacterAssetRole[]
}> = [
  { id: 'default', label: '默认', roles: ['identity_anchor'] },
  { id: 'costume', label: '变装', roles: ['state_variant'] },
  { id: 'pose', label: '神态 / 姿态', roles: ['pose'] },
  { id: 'ensemble', label: '群像', roles: ['ensemble'] },
  { id: 'voice', label: '声音锚', roles: ['voice'] },
]

export type IdentityBoardReadout = Readonly<{
  layout: 'identity_board_four_view'
  faceViews: readonly ['front', 'profile']
  fullBodyViews: readonly ['front', 'back']
  flags: ReadonlyArray<{ key: string; label: string; value: boolean }>
}>

export type CastingBoardAsset = Readonly<{
  asset: MaterialAssetDto
  imageUrl: string
  groupId: CastingBoardGroupId
  roleLabel: string
  approved: boolean
  approvalLabel?: string
  stateLabel?: string
  identityAnchors: readonly string[]
  prohibitedDrift: readonly string[]
  identityBoard: IdentityBoardReadout | null
}>

export type CharacterCastingBoard = Readonly<{
  key: string
  name: string
  anchor: CastingBoardAsset | null
  groups: Record<CastingBoardGroupId, CastingBoardAsset[]>
  coverUrl: string
  assetCount: number
}>

const GROUP_ID_BY_ROLE: Record<CharacterAssetRole, CastingBoardGroupId> = {
  identity_anchor: 'default',
  state_variant: 'costume',
  pose: 'pose',
  ensemble: 'ensemble',
  voice: 'voice',
}

const GROUP_ID_BY_KIND: Partial<Record<MaterialAssetDto['kind'], CastingBoardGroupId>> = {
  pose: 'pose',
  ensemble: 'ensemble',
  voice: 'voice',
}

const BOARD_FLAG_LABELS = [
  ['crossViewConsistency', '跨视图一致'],
  ['referenceRoleIsolation', '参考角色隔离'],
  ['neutralReferenceBackground', '中性参考背景'],
  ['readableTextVisible', '可读文字可见'],
  ['brandingVisible', '无品牌标识'],
  ['neutralBaseState', '中性基态'],
  ['canonicalNameVisible', '不显示正典名'],
  ['ipSafeOriginal', 'IP 安全原创'],
] as const

const EMPTY_GROUPS = (): Record<CastingBoardGroupId, CastingBoardAsset[]> => ({
  default: [],
  costume: [],
  pose: [],
  ensemble: [],
  voice: [],
})

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * 只读镜像后端 `CHARACTER_IDENTITY_BOARD_SPEC`：结构齐全才认定为四视图定妆合同，
 * 任一字段不符即视为未携带，由展示层提示「未携带四视图合同」而不是猜测补齐。
 */
export function readIdentityBoardReadout(data: Record<string, unknown> | undefined): IdentityBoardReadout | null {
  const spec = readRecord(data?.identityBoardSpec)
  if (!spec || spec.layout !== 'identity_board_four_view') return null
  const faceViews = Array.isArray(spec.faceViews) ? spec.faceViews : []
  const fullBodyViews = Array.isArray(spec.fullBodyViews) ? spec.fullBodyViews : []
  if (faceViews[0] !== 'front' || faceViews[1] !== 'profile') return null
  if (fullBodyViews[0] !== 'front' || fullBodyViews[1] !== 'back') return null
  return {
    layout: 'identity_board_four_view',
    faceViews: ['front', 'profile'],
    fullBodyViews: ['front', 'back'],
    flags: BOARD_FLAG_LABELS.map(([key, label]) => ({ key, label, value: spec[key] === true })),
  }
}

function resolveGroupId(asset: MaterialAssetDto, role: CharacterAssetRole | undefined): CastingBoardGroupId {
  if (role) return GROUP_ID_BY_ROLE[role]
  if (asset.kind !== 'character') return GROUP_ID_BY_KIND[asset.kind] ?? 'default'
  return 'default'
}

/** 同一角色的身份锚与各状态版本共用 roleName；缺省回落到资产名。 */
export function resolveCharacterBoardKey(asset: MaterialAssetDto): string {
  const data = readRecord(asset.latestVersion?.data)
  return readText(data?.roleName)
    || readText(data?.characterName)
    || readText(data?.displayName)
    || asset.name.trim()
}

function resolveStateLabel(data: Record<string, unknown> | null): string | undefined {
  const description = readText(data?.stateDescription)
  const key = readText(data?.stateKey)
  if (description && key && !description.includes(key)) return `${key} · ${description}`
  return description || key || undefined
}

function buildBoardAsset(asset: MaterialAssetDto): CastingBoardAsset {
  const presentation = getMaterialAssetPresentation(asset)
  const data = readRecord(asset.latestVersion?.data)
  return {
    asset,
    imageUrl: presentation.imageUrl,
    groupId: resolveGroupId(asset, presentation.characterAssetRole),
    roleLabel: presentation.roleLabel ?? presentation.kindLabel,
    approved: readText(data?.approvalStatus) === 'approved',
    approvalLabel: presentation.approvalLabel,
    stateLabel: resolveStateLabel(data),
    identityAnchors: presentation.identityAnchors,
    prohibitedDrift: presentation.prohibitedDrift,
    identityBoard: readIdentityBoardReadout(data ?? undefined),
  }
}

/**
 * 项目素材按角色聚合为定妆板：默认（身份锚）/ 变装 / 神态姿态 / 群像 / 声音锚。
 * 身份锚优先取「已确认」的那一张，其余按更新时间倒序。
 */
export function buildCharacterCastingBoards(assets: readonly MaterialAssetDto[]): CharacterCastingBoard[] {
  const boards = new Map<string, { name: string; items: CastingBoardAsset[] }>()
  for (const asset of assets) {
    if (!['character', 'pose', 'ensemble', 'voice'].includes(asset.kind)) continue
    const key = resolveCharacterBoardKey(asset)
    if (!key) continue
    const entry = boards.get(key) ?? { name: key, items: [] }
    entry.items.push(buildBoardAsset(asset))
    boards.set(key, entry)
  }
  return Array.from(boards.entries()).map(([key, entry]) => {
    const groups = EMPTY_GROUPS()
    const sorted = [...entry.items].sort((left, right) => right.asset.updatedAt.localeCompare(left.asset.updatedAt))
    for (const item of sorted) groups[item.groupId].push(item)
    const anchor = groups.default.find((item) => item.approved) ?? groups.default[0] ?? null
    return {
      key,
      name: entry.name,
      anchor,
      groups,
      coverUrl: anchor?.imageUrl || sorted.find((item) => item.imageUrl)?.imageUrl || '',
      assetCount: sorted.length,
    }
  }).sort((left, right) => {
    // 有身份锚的角色优先，其次资产更全的角色在前，方便一眼找到正在打磨的主角。
    if (Boolean(left.anchor) !== Boolean(right.anchor)) return left.anchor ? -1 : 1
    if (left.assetCount !== right.assetCount) return right.assetCount - left.assetCount
    return left.name.localeCompare(right.name, 'zh-CN')
  })
}

// ── 视觉方向候选 ───────────────────────────────────────────────────────────

export type VisualDirectionCandidateSource = 'generated' | 'canvas' | 'material' | 'preset'

export type VisualDirectionCandidate = Readonly<{
  id: string
  source: VisualDirectionCandidateSource
  title: string
  imageUrl: string
  stylePrompt: string
  category?: string
  nodeId?: string
  /** 已生成的对比图：该候选本身即对比结果，附带所属角色 key。 */
  characterKey?: string
  directionTitle?: string
}>

export const MAX_COMPARE_CANDIDATES = 4

export const VISUAL_DIRECTION_SOURCE_LABELS: Record<VisualDirectionCandidateSource, string> = {
  generated: '对比生成',
  canvas: '画布出图',
  material: '项目风格',
  preset: '风格预设',
}

export type VisualDirectionCompareMarker = Readonly<{
  version: 'visual-direction-compare/v1'
  candidateId: string
  directionTitle: string
  characterKey: string
}>

export function readVisualDirectionCompareMarker(value: unknown): VisualDirectionCompareMarker | null {
  const record = readRecord(value)
  if (!record || record.version !== 'visual-direction-compare/v1') return null
  const candidateId = readText(record.candidateId)
  const directionTitle = readText(record.directionTitle)
  const characterKey = readText(record.characterKey)
  if (!candidateId || !characterKey) return null
  return { version: 'visual-direction-compare/v1', candidateId, directionTitle, characterKey }
}

function readNodeResultUrls(data: Record<string, unknown>): string[] {
  const urls: string[] = []
  const results = Array.isArray(data.imageResults) ? data.imageResults : []
  for (const item of results) {
    const url = readText(readRecord(item)?.url) || readText(readRecord(item)?.imageUrl)
    if (url && !urls.includes(url)) urls.push(url)
  }
  const primary = readText(data.imageUrl)
  if (primary && !urls.includes(primary)) urls.unshift(primary)
  return urls
}

/**
 * 视觉方向候选来源：画布已有出图、项目风格素材、风格预设，以及此前受控对比生成的结果。
 * 同一张图只保留优先级最高的来源（对比生成 > 画布 > 项目风格 > 预设）。
 */
export function collectVisualDirectionCandidates(input: {
  nodes: readonly Node[]
  styleAssets: readonly MaterialAssetDto[]
  presets: readonly LlmNodePresetDto[]
}): VisualDirectionCandidate[] {
  const seen = new Set<string>()
  const output: VisualDirectionCandidate[] = []
  const push = (candidate: VisualDirectionCandidate, limit: number) => {
    if (!candidate.imageUrl || seen.has(candidate.imageUrl) || output.length >= limit) return
    seen.add(candidate.imageUrl)
    output.push(candidate)
  }

  for (const node of input.nodes) {
    const data = readRecord(node.data)
    if (!data || data.status !== 'success') continue
    const marker = readVisualDirectionCompareMarker(data.visualDirectionCompare)
    if (!marker) continue
    const url = readNodeResultUrls(data)[0]
    push({
      id: `generated:${node.id}`,
      source: 'generated',
      title: `${marker.directionTitle} · 对比图`,
      imageUrl: url,
      stylePrompt: readText(data.visualDirectionStylePrompt),
      category: 'generated',
      nodeId: node.id,
      characterKey: marker.characterKey,
      directionTitle: marker.directionTitle,
    }, 24)
  }

  const canvasLimit = output.length + 24
  for (const item of listCanvasStyleReferenceCandidates(input.nodes)) {
    push({ id: `canvas:${item.url}`, source: 'canvas', title: item.label, imageUrl: item.url, stylePrompt: '' }, canvasLimit)
  }

  const materialLimit = output.length + 24
  for (const asset of input.styleAssets) {
    if (asset.kind !== 'style') continue
    const data = readRecord(asset.latestVersion?.data)
    const url = getMaterialAssetPresentation(asset).imageUrl
    push({
      id: `material:${asset.id}`,
      source: 'material',
      title: asset.name.trim() || '项目风格',
      imageUrl: url,
      stylePrompt: readText(data?.prompt) || readText(data?.description),
      category: readText(data?.category) || undefined,
    }, materialLimit)
  }

  const presetLimit = output.length + 24
  for (const preset of input.presets) {
    push({
      id: `preset:${preset.id}`,
      source: 'preset',
      title: preset.title.trim() || '风格预设',
      imageUrl: readText(preset.referenceImageUrl),
      stylePrompt: preset.prompt.trim(),
      category: resolveCoarseStyleCategories(preset)[0],
    }, presetLimit)
  }
  return output
}

export function filterVisualDirectionCandidates(
  candidates: readonly VisualDirectionCandidate[],
  source: VisualDirectionCandidateSource | 'all',
): VisualDirectionCandidate[] {
  if (source === 'all') return [...candidates]
  return candidates.filter((candidate) => candidate.source === source)
}

/** 受控对比生成：锁定身份锚，只切换视觉方向。 */
export function buildVisualDirectionComparePrompt(input: {
  characterName: string
  directionTitle: string
  stylePrompt: string
}): string {
  return [
    `视觉方向对比：以参考图中的「${input.characterName}」作为唯一身份锚，生成该角色在「${input.directionTitle}」视觉方向下的定妆图。`,
    '只改变画风、影调、色调、灯光、材质与摄影质感；面部身份、发型、服装、体型与核心识别物严格保持不变。',
    input.stylePrompt
      ? `视觉方向说明：${input.stylePrompt}`
      : '视觉方向以方案参考图呈现的影调、色调、灯光、材质与摄影质感为准。',
    '使用正面自然站姿、中性表情、纯净中性背景和完整全身构图，便于与其他方向横向比较。',
    '每次只输出一个候选，不做拼图、不做多视图，不显示文字、标签、UI、品牌或水印。',
  ].join('\n')
}

/**
 * 对比节点沿用既有 imageEdit 节点合同（与角色裂变同构），只附加展示用标记，
 * 不新增生成协议；候选不进入生产层，需人工确认后才可复用。
 */
export function buildVisualDirectionCompareNodeDraft(input: {
  sourceNodeId: string
  anchorImageUrl: string
  characterName: string
  characterKey: string
  candidate: VisualDirectionCandidate
  imageModel: string
}): { label: string; data: Record<string, unknown> } {
  const sourceNodeId = input.sourceNodeId.trim()
  const anchorImageUrl = input.anchorImageUrl.trim()
  const imageModel = input.imageModel.trim()
  if (!sourceNodeId) throw new Error('对比生成缺少身份锚节点')
  if (!anchorImageUrl) throw new Error('对比生成需要身份锚的真实参考图')
  if (!imageModel) throw new Error('对比生成尚未选择可用的图片编辑模型')
  const directionTitle = input.candidate.title.trim() || '视觉方向'
  return {
    label: `${input.characterName}·视觉方向·${directionTitle}`,
    data: {
      kind: 'imageEdit',
      prompt: buildVisualDirectionComparePrompt({
        characterName: input.characterName,
        directionTitle,
        stylePrompt: input.candidate.stylePrompt,
      }),
      aspect: '3:4',
      sampleCount: 1,
      imageModel,
      imageModelVendor: null,
      referenceImages: [anchorImageUrl],
      referenceImageNodeIds: [sourceNodeId],
      suppressUpstreamPrompts: true,
      referenceType: 'character',
      roleName: input.characterName,
      characterAssetRole: 'design_candidate',
      parentCharacterNodeId: sourceNodeId,
      approvalStatus: 'needs_confirmation',
      productionEligible: false,
      skipCanvasIndexSync: true,
      visualDirectionCompare: {
        version: 'visual-direction-compare/v1',
        candidateId: input.candidate.id,
        directionTitle,
        characterKey: input.characterKey,
      } satisfies VisualDirectionCompareMarker,
      visualDirectionStylePrompt: input.candidate.stylePrompt,
      visualDirectionCandidateImage: input.candidate.imageUrl,
    },
  }
}

// ── 锁定到项目 ─────────────────────────────────────────────────────────────

export type VisualDirectionLockTarget = 'project' | 'chapter' | 'lookBible'

/** 风格锁预设：与风格库共用同一 LockedStyle 合同，仅作用于当前项目 / 章节。 */
export function buildVisualDirectionLockedStyle(candidate: VisualDirectionCandidate): LockedStyle {
  return {
    styleId: `visual-direction:${candidate.id}`,
    styleName: candidate.title.trim() || '视觉方向',
    referenceImageUrl: candidate.imageUrl,
    stylePrompt: candidate.stylePrompt.trim(),
    ...(candidate.category ? { category: candidate.category } : {}),
  }
}

/**
 * 交给小T 编译为 Project Look Bible 新版本的第一方视觉规范原文。
 * 只描述视觉方向本身，不把具体角色、地点或剧情提升为项目全局规则。
 */
export function buildVisualDirectionLookBibleDocument(input: {
  candidate: VisualDirectionCandidate
}): string {
  const title = input.candidate.title.trim() || '视觉方向'
  return [
    `# 项目视觉方向｜${title}`,
    '',
    '## 风格基底',
    `- 风格名称：${title}`,
    `- 画风参考图（仅供风格理解与来源证据，不作为独立风格图提交生成模型）：${input.candidate.imageUrl}`,
    `- 视觉指令：${input.candidate.stylePrompt.trim() || '以参考图呈现的影调、色调、灯光、材质与摄影质感为准。'}`,
    '',
    '## 适用口径',
    '- 本轮只新增或更新影调、色调、灯光、材质与摄影质感相关维度；未覆盖的维度沿用当前激活版本。',
    '- 角色身份、场景布局与首尾帧等内容参考继续按各自资产与生成合同执行，本视觉方向不覆盖这些内容。',
  ].join('\n')
}
