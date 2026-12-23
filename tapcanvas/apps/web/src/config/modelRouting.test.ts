import { describe, expect, it } from 'vitest'
import { MUSE_POOL_VENDOR, resolveCatalogVideoVendor } from './modelRouting'

describe('catalog model routing', () => {
  it('routes a catalog video model through the Muse pool', () => {
    expect(resolveCatalogVideoVendor({ modelKey: 'muse-video' })).toBe(MUSE_POOL_VENDOR)
  })

  it('preserves an explicit vendor on an existing node', () => {
    expect(
      resolveCatalogVideoVendor({ explicitVendor: 'VEO', modelKey: 'veo-3.1' }),
    ).toBe('veo')
  })

  it('rejects a node without a model instead of inventing one', () => {
    expect(() => resolveCatalogVideoVendor({ modelKey: '  ' })).toThrow('视频模型未配置')
  })
})
