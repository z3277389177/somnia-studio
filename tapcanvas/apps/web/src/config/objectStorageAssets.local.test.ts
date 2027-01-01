import { afterEach, describe, expect, it, vi } from 'vitest'

// 模块在 import 时读取 VITE_* 并做校验，这里按场景 stub 环境后重新加载。
describe('VITE_OBJECT_STORAGE_PROVIDER=local', () => {
  afterEach(() => { vi.unstubAllEnvs() })

  it('零云存储域名也能通过构建期校验，图片变体与托管 host 列表保持空', async () => {
    vi.stubEnv('VITE_OBJECT_STORAGE_PROVIDER', 'local')
    vi.stubEnv('VITE_TOS_PUBLIC_BASE_URL', '')
    vi.stubEnv('VITE_R2_PUBLIC_BASE_URL', '')
    vi.resetModules()
    const assets = await import('./objectStorageAssets')
    expect(assets.OBJECT_STORAGE_PROVIDER).toBe('local')
    expect(assets.OBJECT_STORAGE_PUBLIC_BASES).toEqual({ tos: '', r2: '' })
    expect([...assets.OBJECT_STORAGE_HOSTS]).toEqual([])

    const transform = await import('../domain/resource-runtime/services/imageUrlTransform')
    expect([...transform.HOSTED_IMAGE_HOSTS]).toEqual([])
    expect(transform.buildImageDeliveryUrl('https://images.example.com/a.png', { width: 512 }))
      .toBe('https://images.example.com/a.png')
  })

  it('local 下可选填写 https 域名，用于识别历史持久化的云存储地址', async () => {
    vi.stubEnv('VITE_OBJECT_STORAGE_PROVIDER', 'local')
    vi.stubEnv('VITE_TOS_PUBLIC_BASE_URL', 'https://legacy.example.invalid/')
    vi.stubEnv('VITE_R2_PUBLIC_BASE_URL', '')
    vi.resetModules()
    const assets = await import('./objectStorageAssets')
    expect(assets.OBJECT_STORAGE_PUBLIC_BASES.tos).toBe('https://legacy.example.invalid')
    expect([...assets.OBJECT_STORAGE_HOSTS]).toEqual(['legacy.example.invalid'])
  })

  it('local 下填写了非 https 域名仍拒绝', async () => {
    vi.stubEnv('VITE_OBJECT_STORAGE_PROVIDER', 'local')
    vi.stubEnv('VITE_TOS_PUBLIC_BASE_URL', 'http://legacy.example.invalid')
    vi.resetModules()
    await expect(import('./objectStorageAssets')).rejects.toThrow(/must use https/)
  })

  it('tos / r2 仍要求两套域名齐全', async () => {
    vi.stubEnv('VITE_OBJECT_STORAGE_PROVIDER', 'tos')
    vi.stubEnv('VITE_R2_PUBLIC_BASE_URL', '')
    vi.resetModules()
    await expect(import('./objectStorageAssets')).rejects.toThrow(/VITE_R2_PUBLIC_BASE_URL is required/)
  })

  it('未知取值仍拒绝', async () => {
    vi.stubEnv('VITE_OBJECT_STORAGE_PROVIDER', 'oss')
    vi.resetModules()
    await expect(import('./objectStorageAssets')).rejects.toThrow(/must be one of local, tos or r2/)
  })
})
