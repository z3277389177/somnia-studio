import type { SeedAudioVoice } from '../../canvas/nodes/seedAudioVoiceService'

export type VoiceGender = 'female' | 'male'

export type VoiceCatalogFilters = Readonly<{
  scene: string
  gender: VoiceGender | ''
  style: string
  keyword: string
}>

export const EMPTY_VOICE_CATALOG_FILTERS: VoiceCatalogFilters = { scene: '', gender: '', style: '', keyword: '' }

/**
 * 风格标签按名称/描述关键词推导：火山音色目录没有风格字段，静态回落库更是只有名字。
 * 一个音色可以命中多个风格，筛选项之间是「或」关系。
 */
export const VOICE_STYLES: ReadonlyArray<{ key: string; label: string; keywords: readonly string[] }> = [
  { key: 'gentle', label: '温柔', keywords: ['温柔', '暖', '知性', '儒雅', '文静', '文雅', '温润', '贴心', '亲切', '淑女', '和蔼', '优雅', '清新'] },
  { key: 'sweet', label: '甜美', keywords: ['甜美', '可爱', '软萌', '萝莉', '元气', '清甜', '清冷', '萌'] },
  { key: 'lively', label: '活泼', keywords: ['活泼', '开朗', '爽朗', '爽快', '活力', '阳光', '灵动', '俏皮', '直率', '机灵', '快乐', '率真'] },
  { key: 'domineering', label: '霸气', keywords: ['霸气', '霸道', '傲娇', '傲慢', '高冷', '御姐', '女王', '凌人', '邪魅', '冷', '魅惑', '性感', '深沉'] },
  { key: 'narration', label: '解说', keywords: ['解说', '播客', '配音', '新闻', '广告', '有声'] },
  { key: 'character', label: '角色', keywords: ['猴哥', '熊二', '唐僧', '猪八戒', '雷神', '庄周', '鲁班', '法师', '魂师', '侦探', '公主', '公子', '总裁', '霸总', '少爷', '侠客', '君子', '奶奶', '阿姨', '叔叔', '大爷', '妈妈', '女友', '男友'] },
  { key: 'child', label: '童声', keywords: ['童', '萌娃', '学弟', '弟弟', '妹妹', '少年'] },
]

function normalizeGender(raw: string): VoiceGender | '' {
  const text = raw.trim().toLowerCase()
  if (!text) return ''
  if (text.includes('女') || text.startsWith('female') || text === 'f') return 'female'
  if (text.includes('男') || text.startsWith('male') || text === 'm') return 'male'
  return ''
}

/** 富目录带 gender 字段；静态回落库从 voice_type 里解出性别。 */
export function inferVoiceGender(voice: Pick<SeedAudioVoice, 'id' | 'gender'>): VoiceGender | '' {
  const fromField = normalizeGender(voice.gender)
  if (fromField) return fromField
  const id = voice.id.toLowerCase()
  if (id.includes('_female_') || id.includes('_女')) return 'female'
  if (id.includes('_male_') || id.includes('_男')) return 'male'
  return ''
}

export function inferVoiceStyles(voice: Pick<SeedAudioVoice, 'name' | 'description' | 'scene'>): string[] {
  const haystack = `${voice.name} ${voice.description}`
  return VOICE_STYLES.filter((style) => style.keywords.some((keyword) => haystack.includes(keyword))).map((style) => style.key)
}

/** 场景列表按目录实际取值去重保序，避免筛选芯片与数据脱节。 */
export function listVoiceScenes(voices: readonly Pick<SeedAudioVoice, 'scene'>[]): string[] {
  const seen = new Set<string>()
  for (const voice of voices) {
    const scene = voice.scene.trim()
    if (scene) seen.add(scene)
  }
  return Array.from(seen)
}

export function hasActiveVoiceFilters(filters: VoiceCatalogFilters): boolean {
  return Boolean(filters.scene || filters.gender || filters.style || filters.keyword.trim())
}

export function filterVoices(voices: readonly SeedAudioVoice[], filters: VoiceCatalogFilters): SeedAudioVoice[] {
  const keyword = filters.keyword.trim().toLowerCase()
  return voices.filter((voice) => {
    if (filters.scene && voice.scene !== filters.scene) return false
    if (filters.gender && inferVoiceGender(voice) !== filters.gender) return false
    if (filters.style && !inferVoiceStyles(voice).includes(filters.style)) return false
    if (!keyword) return true
    return `${voice.name} ${voice.id} ${voice.scene} ${voice.description} ${voice.gender} ${voice.age}`.toLowerCase().includes(keyword)
  })
}

export function voiceStyleLabel(styleKey: string): string {
  return VOICE_STYLES.find((style) => style.key === styleKey)?.label ?? styleKey
}

export function voiceGenderLabel(gender: VoiceGender | ''): string {
  if (gender === 'female') return '女声'
  if (gender === 'male') return '男声'
  return ''
}

/** 门户音色库「去画布配音」：让画布 Agent 落一个带指定 speaker 的音频节点。 */
export function buildVoiceCanvasPrompt(voice: Pick<SeedAudioVoice, 'id' | 'name'>): string {
  return [
    '请帮我在画布上新建一个豆包语音音频节点：',
    `- 音色：「${voice.name}」（speaker id：${voice.id}）`,
    '- 语速、音调、响度保持默认',
    '- 配音文案：「在这里填写配音文案」',
    '节点建好后先不要运行，等我改完文案再合成。',
  ].join('\n')
}

/** 门户「克隆我的声音」：参考音频已托管，让画布 Agent 建音频节点并连到 in-audio。 */
export function buildVoiceCloneCanvasPrompt(url: string, fileName: string, assetId?: string): string {
  const assetLine = assetId?.trim() ? [`- 资产 ID：${assetId.trim()}`] : []
  return [
    '我想用自己的声音做配音，请帮我在画布上新建一个豆包语音音频节点，并把这段参考音频作为音色克隆参考连到它的 in-audio：',
    `- 参考音频：${url}（${fileName}）`,
    ...assetLine,
    '- 配音文案：「在这里填写配音文案」',
    '节点和参考连好后先不要运行，等我改完文案再合成。',
  ].join('\n')
}
