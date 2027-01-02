import { afterEach, describe, expect, it, vi } from 'vitest'

describe('fetchClip（local 存储模式）', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('第三方片段直接读原地址，不再经过注定 500 的 storage-stream 代理', async () => {
    vi.stubEnv('VITE_OBJECT_STORAGE_PROVIDER', 'local')
    vi.resetModules()
    const fetchMock = vi.fn(async (_endpoint: string, _init: RequestInit) => new Response('binary', { status: 200, headers: { 'content-type': 'video/mp4' } }))
    vi.stubGlobal('fetch', fetchMock)
    const { objectStorageStreamUrl, fetchClip } = await import('./reliableClipFetch')

    expect(objectStorageStreamUrl('https://provider.example.com/x.mp4')).toBeNull()
    const res = await fetchClip('https://provider.example.com/x.mp4')
    expect(res.ok).toBe(true)
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual(['https://provider.example.com/x.mp4'])
  })
})
