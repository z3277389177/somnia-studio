import { describe, expect, it } from 'vitest'

import type { SeedAudioVoice } from '../../canvas/nodes/seedAudioVoiceService'
import {
  buildVoiceCanvasPrompt,
  buildVoiceCloneCanvasPrompt,
  EMPTY_VOICE_CATALOG_FILTERS,
  filterVoices,
  hasActiveVoiceFilters,
  inferVoiceGender,
  inferVoiceStyles,
  listVoiceScenes,
} from './voiceCatalogModel'

function voice(id: string, name: string, scene: string, extra: Partial<SeedAudioVoice> = {}): SeedAudioVoice {
  return { id, name, scene, avatar: '', trialUrl: '', gender: '', age: '', description: '', ...extra }
}

const voices: SeedAudioVoice[] = [
  voice('zh_female_cancan_uranus_bigtts', '知性灿灿', '角色扮演'),
  voice('zh_male_aojiaobazong_uranus_bigtts', '傲娇霸总', '通用场景'),
  voice('en_male_tim_uranus_bigtts', 'Tim', '多语种', { gender: '男' }),
  voice('zh_male_xuanyijieshuo_uranus_bigtts', '悬疑解说', '有声阅读'),
  voice('zh_male_naiqimengwa_uranus_bigtts', '奶气萌娃', '通用场景'),
]

describe('inferVoiceGender', () => {
  it('优先使用富目录的 gender 字段，缺失时从 voice_type 推导', () => {
    expect(inferVoiceGender({ id: 'en_male_tim_uranus_bigtts', gender: '男' })).toBe('male')
    expect(inferVoiceGender({ id: 'zh_female_cancan_uranus_bigtts', gender: '' })).toBe('female')
    expect(inferVoiceGender({ id: 'saturn_zh_female_aojiaonvyou_tob', gender: '' })).toBe('female')
    expect(inferVoiceGender({ id: 'zh_male_M100_conversation_wvae_bigtts', gender: '' })).toBe('male')
    expect(inferVoiceGender({ id: 'unknown', gender: '' })).toBe('')
  })
})

describe('inferVoiceStyles', () => {
  it('按名称关键词命中一个或多个风格', () => {
    expect(inferVoiceStyles(voices[0])).toEqual(['gentle'])
    expect(inferVoiceStyles(voices[1])).toEqual(['domineering', 'character'])
    expect(inferVoiceStyles(voices[3])).toEqual(['narration'])
    expect(inferVoiceStyles(voices[4])).toEqual(['sweet', 'child'])
    expect(inferVoiceStyles(voices[2])).toEqual([])
  })
})

describe('listVoiceScenes', () => {
  it('去重并保持首次出现顺序', () => {
    expect(listVoiceScenes(voices)).toEqual(['角色扮演', '通用场景', '多语种', '有声阅读'])
  })
})

describe('filterVoices', () => {  it('无筛选条件时原样返回', () => {
    expect(hasActiveVoiceFilters(EMPTY_VOICE_CATALOG_FILTERS)).toBe(false)
    expect(filterVoices(voices, EMPTY_VOICE_CATALOG_FILTERS)).toEqual(voices)
  })

  it('按场景筛选', () => {
    expect(filterVoices(voices, { ...EMPTY_VOICE_CATALOG_FILTERS, scene: '通用场景' }).map((v) => v.id)).toEqual([
      'zh_male_aojiaobazong_uranus_bigtts',
      'zh_male_naiqimengwa_uranus_bigtts',
    ])
  })

  it('按性别筛选（富字段与 voice_type 两种来源都能命中）', () => {
    expect(filterVoices(voices, { ...EMPTY_VOICE_CATALOG_FILTERS, gender: 'female' }).map((v) => v.id)).toEqual([
      'zh_female_cancan_uranus_bigtts',
    ])
    expect(filterVoices(voices, { ...EMPTY_VOICE_CATALOG_FILTERS, gender: 'male' })).toHaveLength(4)
  })

  it('按风格筛选', () => {
    expect(filterVoices(voices, { ...EMPTY_VOICE_CATALOG_FILTERS, style: 'narration' }).map((v) => v.name)).toEqual(['悬疑解说'])
  })

  it('关键词匹配名称、ID、场景与描述，且大小写不敏感', () => {
    expect(filterVoices(voices, { ...EMPTY_VOICE_CATALOG_FILTERS, keyword: 'TIM' }).map((v) => v.id)).toEqual(['en_male_tim_uranus_bigtts'])
    expect(filterVoices(voices, { ...EMPTY_VOICE_CATALOG_FILTERS, keyword: '有声' }).map((v) => v.name)).toEqual(['悬疑解说'])
    expect(filterVoices(voices, { ...EMPTY_VOICE_CATALOG_FILTERS, keyword: '不存在' })).toEqual([])
  })

  it('多个条件取交集', () => {
    const result = filterVoices(voices, { scene: '通用场景', gender: 'male', style: 'domineering', keyword: '' })
    expect(result.map((v) => v.name)).toEqual(['傲娇霸总'])
  })
})

describe('voice canvas prompts', () => {
  it('创建配音节点后要求先不运行，避免误触发合成', () => {
    const prompt = buildVoiceCanvasPrompt({ id: 'zh_female_tianmeitaozi_uranus_bigtts', name: '甜美桃子' })
    expect(prompt).toContain('zh_female_tianmeitaozi_uranus_bigtts')
    expect(prompt).toContain('甜美桃子')
    expect(prompt).toContain('在这里填写配音文案')
    expect(prompt).toContain('先不要运行')
  })

  it('声音克隆提示词携带托管资产 ID 以便画布直接绑定参考', () => {
    const prompt = buildVoiceCloneCanvasPrompt('https://cdn.example.com/ref.mp3', 'me.mp3', 'asset-123')
    expect(prompt).toContain('https://cdn.example.com/ref.mp3')
    expect(prompt).toContain('asset-123')
    expect(prompt).toContain('in-audio')
    expect(prompt).toContain('先不要运行')
  })
})
