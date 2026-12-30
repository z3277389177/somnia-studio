import { describe, expect, it } from 'vitest'
import {
  getVideoFirstLastFrameCapabilityNotice,
  parseVideoModelCatalogConfig,
} from './modelCatalogMeta'

describe('getVideoFirstLastFrameCapabilityNotice', () => {
  it('returns null when the model supports first/last frames or metadata is missing', () => {
    const supported = parseVideoModelCatalogConfig({ supportsFirstLastFrame: true })
    expect(getVideoFirstLastFrameCapabilityNotice(supported)).toBeNull()
    expect(getVideoFirstLastFrameCapabilityNotice(null)).toBeNull()
  })

  it('returns a clear Chinese hint when the model does not support first/last frames', () => {
    const unsupported = parseVideoModelCatalogConfig({ supportsFirstLastFrame: false })
    expect(getVideoFirstLastFrameCapabilityNotice(unsupported)).toBe(
      '当前模型不支持首尾帧输入，首帧/尾帧端口不会生效，请切换支持首尾帧的模型',
    )
    const missingFlag = parseVideoModelCatalogConfig({ durationOptions: [5] })
    expect(getVideoFirstLastFrameCapabilityNotice(missingFlag)).toBe(
      '当前模型不支持首尾帧输入，首帧/尾帧端口不会生效，请切换支持首尾帧的模型',
    )
  })
})
