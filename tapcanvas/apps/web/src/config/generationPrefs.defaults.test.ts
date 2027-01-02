import { describe, expect, it } from 'vitest'
import { DEFAULT_GENERATION_PREFS } from './generationPrefs'

describe('DEFAULT_GENERATION_PREFS', () => {
  it('新账号初始偏好与号池默认模型对齐：muse-image / muse-video / 720p', () => {
    expect(DEFAULT_GENERATION_PREFS).toEqual({
      imageModel: 'muse-image',
      imageSize: '1K',
      videoModel: 'muse-video',
      videoResolution: '720p',
      videoAspect: '16:9',
    })
  })
})
