import { API_BASE, type PublicAssetDto } from '../api/server'
import type { Product } from '../billing/billingApi'
import { productKind } from '../billing/presentation'
import { buildNeoTvWatchPath } from './neoTvNavigation'

const ASSET_BASE = `${import.meta.env.BASE_URL}`

/** 首屏交互演示与「核心能力」区共用的四项能力。 */
export const LANDING_FEATURES = [
  {
    key: 'chat',
    label: '对话',
    title: '用对话推进创作',
    description: '把想法、小说或剧本聊成分镜，上下文与角色设定全程在线。',
    prompt: '把第三章拆成 8 个镜头的分镜脚本，保持冷峻的低饱和色调',
    image: `${ASSET_BASE}theme-assets/skill-screenplay.webp`,
    meta: '剧本 · 分镜',
  },
  {
    key: 'image',
    label: '生图',
    title: '一句话出图，角色不走样',
    description: '定妆板锁定角色视觉，关键帧、姿态与场景按同一套设定生成。',
    prompt: '雨夜天台，她攥着没寄出的信，逆光，电影感',
    image: `${ASSET_BASE}theme-assets/empty-text-to-image.webp`,
    meta: '关键帧 · 定妆',
  },
  {
    key: 'video',
    label: '生视频',
    title: '首尾帧衔接的连续镜头',
    description: '指定首帧与尾帧生成镜头，分镜之间自然承接。',
    prompt: '镜头缓慢推近，她抬头望向远处的灯海',
    image: `${ASSET_BASE}theme-assets/skill-storyboard.webp`,
    meta: '图生视频 · 首尾帧',
  },
  {
    key: 'film',
    label: '一键成片',
    title: '剧本自动拆镜，直接成片',
    description: '快速 / 精品双模式，超长内容自动分段确认，字幕与配乐一并合成。',
    prompt: '按本章生成 60 秒成片，自动对齐字幕与配乐',
    image: `${ASSET_BASE}theme-assets/empty-novel-to-film.webp`,
    meta: '快速 / 精品模式',
  },
] as const

export type LandingFeatureKey = typeof LANDING_FEATURES[number]['key']

export type LandingShowcaseItem = {
  id: string
  title: string
  /** 没有封面时用视频首帧代替。 */
  coverUrl: string | null
  videoUrl: string
  durationLabel: string
  badge: string
  /** 作品广场的观看地址；本地演示片与官方精选没有对应作品。 */
  watchHref: string | null
}

/** 精选成片区最多展示的作品数：1 张主卡 + 5 张关键帧缩略。 */
export const LANDING_SHOWCASE_COUNT = 6

/** 官网核心优势。 */
export const LANDING_STRENGTHS = [
  { title: '一条流水线走完', description: '剧本、角色、分镜、镜头、字幕与合片在同一块画布上衔接，不用来回搬素材。' },
  { title: '角色与世界保持一致', description: '定妆板与世界观设定随项目复用，镜头之间不「换脸」，长片也不跑偏。' },
  { title: '快速与精品双模式', description: '按场景选择出片速度与镜头时长策略，超限自动分段，先出草稿再精修。' },
  { title: '积分透明可预期', description: '每一步消耗公开可查，按量计费，不为闲置额度买单。' },
] as const

const DEMO_FILM_URL = `${ASSET_BASE}brand/auth-stage/tide-loop.mp4`
const DEMO_FILM_SECONDS = 5.75

/** 远端没有任何公开作品时展示的本地演示片：主海报 + 四张关键帧，点击均可试看。 */
export const LANDING_SHOWCASE_FALLBACK: readonly LandingShowcaseItem[] = [
  ['tide-poster', '银环海岸 · 演示片'],
  ['tide-reference', '潮滩足迹'],
  ['tide-shot-1', '断崖与光环'],
  ['tide-shot-2', '镜面潮汐'],
  ['tide-shot-3', '落日入海'],
].map(([frame, title]) => ({
  id: `demo-${frame}`,
  title,
  coverUrl: `${ASSET_BASE}brand/auth-stage/${frame}.webp`,
  videoUrl: DEMO_FILM_URL,
  durationLabel: formatLandingDuration(DEMO_FILM_SECONDS),
  badge: '演示片',
  watchHref: null,
}))

/** 门面官方精选（GET /site/showcase?slot=home-showcase）里的单个素材。 */
export type OfficialShowcaseAsset = {
  id: string
  name: string
  url: string
  posterUrl: string | null
  caption: string | null
}

export function formatLandingDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function isOfficialShowcaseAsset(value: unknown): value is OfficialShowcaseAsset {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  const poster = candidate.posterUrl
  return typeof candidate.id === 'string' && typeof candidate.name === 'string' && typeof candidate.url === 'string'
    && (poster === null || typeof poster === 'string')
}

/** 读取门面官方精选；未配置或请求失败时按「没有官方精选」处理。 */
export async function fetchLandingOfficialShowcase(): Promise<OfficialShowcaseAsset[]> {
  const response = await fetch(`${API_BASE}/site/showcase?slot=home-showcase`, { cache: 'no-store' })
  if (!response.ok) return []
  const data = await response.json() as { items?: Record<string, { assets?: unknown } | undefined> }
  const assets = data.items?.['home-showcase']?.assets
  return Array.isArray(assets) ? assets.filter(isOfficialShowcaseAsset) : []
}

/** 官方精选优先，已发布的公开作品补足，两者皆无时落到本地演示片。 */
export function buildLandingShowcase(
  official: readonly OfficialShowcaseAsset[],
  published: readonly PublicAssetDto[],
): LandingShowcaseItem[] {
  const items: LandingShowcaseItem[] = []
  const seen = new Set<string>()
  const push = (item: LandingShowcaseItem): void => {
    if (seen.has(item.id) || items.length >= LANDING_SHOWCASE_COUNT) return
    seen.add(item.id)
    items.push(item)
  }

  for (const asset of official) {
    if (!asset.url.trim()) continue
    push({
      id: asset.id,
      title: asset.caption?.trim() || asset.name,
      coverUrl: asset.posterUrl?.trim() || null,
      videoUrl: asset.url,
      durationLabel: '',
      badge: '官方精选',
      watchHref: null,
    })
  }
  for (const asset of published) {
    if (asset.type !== 'video' || !asset.url) continue
    push({
      id: asset.id,
      title: asset.name || '未命名作品',
      coverUrl: asset.thumbnailUrl?.trim() || null,
      videoUrl: asset.url,
      durationLabel: formatLandingDuration(asset.duration),
      badge: asset.ownerName?.trim() || '',
      watchHref: buildNeoTvWatchPath(asset.id),
    })
  }
  return items.length > 0 ? items : [...LANDING_SHOWCASE_FALLBACK]
}

export type LandingPlanSummary = { pack: Product | null; member: Product | null }

/** 各取价格最低的在售积分包与会员，作为计费区的起步价。 */
export function pickLandingPlanSummary(products: readonly Product[]): LandingPlanSummary {
  const cheapest = (kind: 'PACK' | 'MEMBER'): Product | null => {
    let best: Product | null = null
    for (const product of products) {
      if (productKind(product) !== kind) continue
      if (!best || product.priceFen < best.priceFen) best = product
    }
    return best
  }
  return { pack: cheapest('PACK'), member: cheapest('MEMBER') }
}
