import type { CarouselSlide, PublicAssetDto, PublicRunTaskRequestDto, ShowcaseSlotContent } from '../api/server'
import {
  constrainVideoModelCatalogConfigByPricing,
  parseVideoModelCatalogConfig,
} from '../config/modelCatalogMeta'
import type { ModelOption } from '../config/models'
import { buildNeoTvWatchPath } from './neoTvNavigation'

export type HomeCreationMode = 'chat' | 'image' | 'video' | 'canvas'

export type HomeModeDefinition = Readonly<{
  key: HomeCreationMode
  label: string
  placeholder: string
  preferredModelKeys: readonly string[]
  fallbackModel: Readonly<{ value: string; label: string }>
}>

export type HomeQuickChip = Readonly<{
  id: string
  label: string
  mode: HomeCreationMode
  prompt: string
  aspectRatio?: string
  durationSeconds?: number
  highlightUpload?: boolean
}>

export const HOME_CREATION_MODES: readonly HomeModeDefinition[] = [
  {
    key: 'chat',
    label: '对话',
    placeholder: '描述你的创意、分镜构思或提问，也可添加参考图一起分析…',
    preferredModelKeys: ['muse-spark'],
    fallbackModel: { value: 'muse-spark', label: 'muse-spark' },
  },
  {
    key: 'image',
    label: '生图',
    placeholder: '描述画面主体、光影、材质与构图，添加参考图可保持风格或角色一致…',
    preferredModelKeys: ['muse-image-2.0', 'muse-image'],
    fallbackModel: { value: 'muse-image-2.0', label: 'muse-image-2.0' },
  },
  {
    key: 'video',
    label: '生视频',
    placeholder: '描述镜头运动、角色动作与氛围音效，添加参考图即可发起图生视频…',
    preferredModelKeys: ['muse-video-2.0', 'muse-video'],
    fallbackModel: { value: 'muse-video-2.0', label: 'muse-video-2.0' },
  },
  {
    key: 'canvas',
    label: '进画布',
    placeholder: '输入故事梗概或视觉目标，直接创建无限画布并启动 Agent 协作…',
    preferredModelKeys: ['muse-spark'],
    fallbackModel: { value: 'muse-spark', label: 'muse-spark' },
  },
] as const

// 「影游互动·文学创作」入口：复用「进画布」模式，把小说导入 / 故事板向导的意图交给画布 Agent，不新造路由。
export const HOME_LITERATURE_SEED_PROMPT = '我想创作一部影游互动·文学作品：先和我确定世界观、主角与核心冲突，再导入小说或从故事板开始，按章节推进分镜与成片。'

export const HOME_QUICK_CHIPS: readonly HomeQuickChip[] = [
  {
    id: 'short-film-15s',
    label: '一句话 15s 短片',
    mode: 'video',
    aspectRatio: '16:9',
    durationSeconds: 15,
    prompt: '雨夜赛博朋克老城巷口，霓虹倒映在湿漉石板上，穿风衣的女侦探回头望向镜头，推镜特写，电影级胶片光影与雨声环境音',
  },
  {
    id: 'text-to-image',
    label: '文生原图',
    mode: 'image',
    aspectRatio: '16:9',
    prompt: '极简建筑美术馆内的孤身旅人，午后斜射丁达尔光线落在清水混凝土墙面，细腻体积雾与柔和胶片颗粒，构图克制高级',
  },
  {
    id: 'image-to-video',
    label: '图生视频',
    mode: 'video',
    aspectRatio: '16:9',
    durationSeconds: 6,
    highlightUpload: true,
    prompt: '以参考图为首帧，镜头缓慢推进，衣袂与光影随微风自然流动，保持主体外观与色彩高度一致',
  },
  {
    id: 'manga-storyboard',
    label: '漫剧分镜',
    mode: 'canvas',
    prompt: '帮我创作一部 3 分钟国风奇幻 AI 漫剧：先输出角色设定与世界观，再拆解 8 个高张力分镜并生成首幕关键帧',
  },
  {
    id: 'interactive-literature',
    label: '影游互动·文学',
    mode: 'canvas',
    prompt: HOME_LITERATURE_SEED_PROMPT,
  },
] as const

export const HOME_IMAGE_ASPECT_RATIOS = ['16:9', '1:1', '9:16', '4:3', '3:4'] as const
export const HOME_VIDEO_ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'] as const
// 目录不可用时的兜底时长，与首页兜底视频模型的能力一致。
export const FALLBACK_HOME_VIDEO_DURATIONS = [6, 10, 15] as const

// 首页「一键成片」四来源，与画布一键成片工作台的 Tab 语义一致。
export const HOME_FILM_SOURCES = [
  { key: 'idea', label: '一句话' },
  { key: 'novel', label: '小说按章' },
  { key: 'script', label: '画布剧本' },
  { key: 'chapter', label: '当前章节' },
] as const
export type HomeFilmSource = (typeof HOME_FILM_SOURCES)[number]['key']

export const HOME_FILM_ASPECT_RATIOS = ['16:9', '9:16', '3:4'] as const
export const HOME_FILM_WORKFLOW_SKILL = 'tapcanvas-video-workflow'

// 沿用画布文本节点一键成片的忠实输入契约：目标是一张新建的空画布，
// 由画布小 T 先落剧本与分镜节点，再按已装载 Skill 推进成片。
export function buildHomeOneLineFilmCommand(idea: string, aspectRatio: string): string {
  const text = idea.trim()
  return [
    '完成用户刚刚在首页发起的「一句话成片」任务。固定忠实输入文本：完整保留输入事实和逐字台词；动作、神态与画面描述只作为视觉指令，禁止改成旁白。当前是一张新建的空画布，请先据此创建剧本与分镜节点，再依据已加载 Skill 自主判断内容领域、证据计划和执行步骤；不得采用本地默认模型、创作路线或工具顺序。只有真实成片 URL 构成交付证据，失败必须显式报告。',
    `入口事实：${JSON.stringify({ source: 'home-one-line-film', aspectRatio, text })}`,
  ].join('\n')
}

export type HomeShowcaseCard = Readonly<{
  id: string
  title: string
  coverUrl: string
  tag: '视频' | '图片' | '画布模板' | '精选'
  durationSeconds: number | null
  href: string
}>

export const HOME_SHOWCASE_LIMIT = 8

export function formatShowcaseDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

// 精选横滑卡片：门面「首页精选成片」位优先，其次首页精选成片与轮播图；没有封面的条目跳过。
export function buildHomeShowcaseCards(input: Readonly<{
  slot: ShowcaseSlotContent | null
  published: readonly PublicAssetDto[]
  slides: readonly CarouselSlide[]
  limit?: number
}>): HomeShowcaseCard[] {
  const limit = input.limit ?? HOME_SHOWCASE_LIMIT
  const cards: HomeShowcaseCard[] = []
  const seen = new Set<string>()
  const push = (card: HomeShowcaseCard): void => {
    if (cards.length >= limit || !card.coverUrl.trim() || seen.has(card.id)) return
    seen.add(card.id)
    cards.push(card)
  }
  for (const asset of input.slot?.assets ?? []) {
    push({ id: `showcase-asset:${asset.id}`, title: asset.caption || asset.name, coverUrl: asset.posterUrl || '', tag: '视频', durationSeconds: null, href: buildNeoTvWatchPath(asset.id) })
  }
  for (const project of input.slot?.projects ?? []) {
    push({ id: `showcase-project:${project.id}`, title: project.name, coverUrl: project.coverUrl || '', tag: '画布模板', durationSeconds: null, href: '/canvas' })
  }
  for (const asset of input.published) {
    push({
      id: `published:${asset.id}`,
      title: asset.name || '作品预览',
      coverUrl: asset.thumbnailUrl?.trim() || '',
      tag: asset.type === 'video' ? '视频' : '图片',
      durationSeconds: typeof asset.duration === 'number' && Number.isFinite(asset.duration) ? asset.duration : null,
      href: buildNeoTvWatchPath(asset.id),
    })
  }
  input.slides.forEach((slide, index) => {
    push({ id: `slide:${index}`, title: slide.title || '精选作品', coverUrl: slide.imageUrl, tag: '精选', durationSeconds: null, href: slide.linkUrl || '/neo-tv' })
  })
  return cards
}

function findHomeModelOption(options: readonly ModelOption[], selectedValue: string | null | undefined): ModelOption | null {
  const target = typeof selectedValue === 'string' ? selectedValue.trim().toLowerCase() : ''
  if (!target) return null
  return options.find((option) => (
    [option.value, option.modelKey, option.modelAlias]
      .some((candidate) => typeof candidate === 'string' && candidate.trim().toLowerCase() === target)
  )) ?? null
}

// 首页视频时长以模型目录为唯一事实源；目录不可用时回落到兜底档位。
export function resolveHomeVideoDurations(
  options: readonly ModelOption[],
  selectedValue?: string | null,
): number[] {
  const selected = findHomeModelOption(options, selectedValue)
  const config = selected
    ? constrainVideoModelCatalogConfigByPricing(parseVideoModelCatalogConfig(selected.meta), selected.pricing)
    : null
  const durations = Array.from(new Set(
    (config?.durationOptions ?? [])
      .map((option) => Number(option.value))
      .filter((value) => Number.isFinite(value) && value > 0)
      .map((value) => Math.trunc(value)),
  )).sort((a, b) => a - b)
  return durations.length ? durations : [...FALLBACK_HOME_VIDEO_DURATIONS]
}

export function getHomeModeDefinition(mode: HomeCreationMode): HomeModeDefinition {
  return HOME_CREATION_MODES.find((item) => item.key === mode) ?? HOME_CREATION_MODES[0]
}

/** 绝对 HTTP(S) 地址原样返回；站内根路径（/assets/muse/*）补当前站点 origin；data:/blob:/非 HTTP 返回 null。 */
export function resolveHttpAssetUrl(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed || /^(?:data:|blob:)/i.test(trimmed)) return null
  const isRootRelative = trimmed.startsWith('/')
  try {
    const parsed = new URL(trimmed, isRootRelative ? window.location.origin : undefined)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return isRootRelative ? parsed.toString() : trimmed
  } catch {
    return null
  }
}

export function isHttpAssetUrl(value: string): boolean {
  return resolveHttpAssetUrl(value) !== null
}

export function extractUploadedAssetUrl(data: unknown): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const record = data as Record<string, unknown>
  const candidates = [record.url, record.imageUrl, record.assetUrl, record.publicUrl]
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const resolved = resolveHttpAssetUrl(candidate)
      if (resolved) return resolved
    }
  }
  return null
}

/**
 * 严格校验参考图 URL 列表，禁止 data: Base64 / blob: 临时地址进入生图与图生视频请求，
 * 避免上游接口（如 muse-video-2.0 / openai-video）因 Base64 负载返回 422。
 * 站内根路径统一补成绝对地址后再交给服务端。
 */
export function sanitizeReferenceImageUrls(urls: readonly string[]): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const raw of urls) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (/^data:/i.test(trimmed)) {
      throw new Error('参考图不支持 Base64 数据格式，请通过上传获取托管 URL 后再试')
    }
    const resolved = resolveHttpAssetUrl(trimmed)
    if (!resolved) {
      throw new Error('参考图地址无效，仅支持可访问的 HTTP(S) 图片链接')
    }
    if (!seen.has(resolved)) {
      seen.add(resolved)
      result.push(resolved)
    }
  }
  return result
}

function normalizeModelToken(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function selectPreferredModelOption(
  options: readonly ModelOption[],
  mode: HomeCreationMode,
): ModelOption | null {
  if (options.length === 0) return null
  const preferredKeys = getHomeModeDefinition(mode).preferredModelKeys
  for (const preferred of preferredKeys) {
    const normalizedPreferred = preferred.toLowerCase()
    const exactMatch = options.find((option) => (
      normalizeModelToken(option.value) === normalizedPreferred
      || normalizeModelToken(option.modelKey) === normalizedPreferred
      || normalizeModelToken(option.modelAlias) === normalizedPreferred
    ))
    if (exactMatch) return exactMatch
  }
  for (const preferred of preferredKeys) {
    const normalizedPreferred = preferred.toLowerCase()
    const partialMatch = options.find((option) => (
      normalizeModelToken(option.value).includes(normalizedPreferred)
      || normalizeModelToken(option.label).includes(normalizedPreferred)
    ))
    if (partialMatch) return partialMatch
  }
  return options[0] ?? null
}

export function buildHomeGenerationTaskPayload(input: Readonly<{
  mode: 'image' | 'video'
  prompt: string
  modelKey: string
  aspectRatio: string
  durationSeconds?: number
  referenceImageUrls: readonly string[]
}>): PublicRunTaskRequestDto {
  const prompt = input.prompt.trim()
  const modelKey = input.modelKey.trim()
  const referenceUrls = sanitizeReferenceImageUrls(input.referenceImageUrls)

  if (input.mode === 'image') {
    const hasRefs = referenceUrls.length > 0
    return {
      request: {
        kind: hasRefs ? 'image_edit' : 'text_to_image',
        prompt,
        extras: {
          modelKey,
          awaitResult: false,
          persistAssets: true,
          ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
          ...(hasRefs ? { referenceImages: referenceUrls } : {}),
        },
      },
    }
  }

  const hasRefs = referenceUrls.length > 0
  const durationSeconds = typeof input.durationSeconds === 'number' && Number.isFinite(input.durationSeconds) && input.durationSeconds > 0
    ? input.durationSeconds
    : 6

  return {
    request: {
      kind: hasRefs ? 'image_to_video' : 'text_to_video',
      prompt,
      extras: {
        modelKey,
        awaitResult: false,
        persistAssets: true,
        durationSeconds,
        ...(input.aspectRatio ? { aspectRatio: input.aspectRatio, size: input.aspectRatio } : {}),
        ...(hasRefs ? { firstFrameUrl: referenceUrls[0] } : {}),
        ...(referenceUrls.length > 1 ? { referenceImages: referenceUrls } : {}),
      },
    },
  }
}

export function buildCanvasPromptWithReferences(prompt: string, referenceUrls: readonly string[]): string {
  const trimmed = prompt.trim()
  const safeUrls = sanitizeReferenceImageUrls(referenceUrls)
  if (safeUrls.length === 0) return trimmed
  return `${trimmed}\n\n参考图：\n${safeUrls.join('\n')}`
}
