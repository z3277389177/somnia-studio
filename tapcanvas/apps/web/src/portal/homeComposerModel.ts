import type { PublicRunTaskRequestDto } from '../api/server'
import {
  constrainVideoModelCatalogConfigByPricing,
  parseVideoModelCatalogConfig,
} from '../config/modelCatalogMeta'
import type { ModelOption } from '../config/models'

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
] as const

export const HOME_IMAGE_ASPECT_RATIOS = ['16:9', '1:1', '9:16', '4:3', '3:4'] as const
export const HOME_VIDEO_ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'] as const
// 目录不可用时的兜底时长，与首页兜底视频模型的能力一致。
export const FALLBACK_HOME_VIDEO_DURATIONS = [6, 10, 15] as const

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

export function isHttpAssetUrl(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (/^(?:data:|blob:)/i.test(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function extractUploadedAssetUrl(data: unknown): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const record = data as Record<string, unknown>
  const candidates = [record.url, record.imageUrl, record.assetUrl, record.publicUrl]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && isHttpAssetUrl(candidate)) {
      return candidate.trim()
    }
  }
  return null
}

/**
 * 严格校验参考图 URL 列表，禁止 data: Base64 / blob: 临时地址进入生图与图生视频请求，
 * 避免上游接口（如 muse-video-2.0 / openai-video）因 Base64 负载返回 422。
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
    if (!isHttpAssetUrl(trimmed)) {
      throw new Error('参考图地址无效，仅支持可访问的 HTTP(S) 图片链接')
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      result.push(trimmed)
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
