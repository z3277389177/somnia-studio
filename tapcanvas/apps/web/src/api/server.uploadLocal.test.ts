import { afterEach, describe, expect, it, vi } from 'vitest'

// local 构建没有对象存储：视频/音频不再先打一次注定失败的 presign，直接走服务端上传。
describe('uploadServerAssetFile（VITE_OBJECT_STORAGE_PROVIDER=local）', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('skips presign for video/audio and streams straight to /assets/upload', async () => {
    vi.stubEnv('VITE_OBJECT_STORAGE_PROVIDER', 'local')
    vi.resetModules()
    const fetchMock = vi.fn(async (_endpoint: string, _init: RequestInit) => new Response(JSON.stringify({ data: { url: 'http://localhost:41000/assets/local/clip.mp4' } })))
    vi.stubGlobal('fetch', fetchMock)
    const { uploadServerAssetFile } = await import('./server')

    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
    const uploaded = await uploadServerAssetFile(file, '视频', { taskKind: 'image_to_video' })

    expect(uploaded.data?.url).toBe('http://localhost:41000/assets/local/clip.mp4')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/assets\/upload$/)
  })
})
