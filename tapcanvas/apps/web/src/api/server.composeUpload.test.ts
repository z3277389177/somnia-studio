import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadServerAssetFile } from './server'

describe('最终成片上传', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('服务端可接收的成片走本地兼容接口，保留项目和任务类型', async () => {
    const url = 'http://localhost:41000/assets/local/clip.mp4'
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ data: { url } })))
    vi.stubGlobal('fetch', fetchMock)
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
    const uploaded = await uploadServerAssetFile(file, '最终成片', { projectId: 'p', taskKind: 'composeVideo' })
    expect(uploaded.data?.url).toBe(url)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [endpoint, init] = fetchMock.mock.calls[0]!
    expect(endpoint).toMatch(/\/assets\/upload$/)
    expect(init.method).toBe('POST')
    const form = init.body as FormData
    expect(form.get('taskKind')).toBe('composeVideo')
    expect(form.get('projectId')).toBe('p')
    expect(form.get('name')).toBe('最终成片')
    expect((form.get('file') as File).name).toBe('clip.mp4')
  })

  it.each([['composeVideo', 30 * 1024 * 1024 + 1], ['other', 100]] as const)(
    '超限成片和普通视频沿用预签名上传（%s）', async (taskKind, size) => {
      const fetchMock = vi.fn(async () => new Response('{}', { status: 413 }))
      vi.stubGlobal('fetch', fetchMock)
      const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
      Object.defineProperty(file, 'size', { value: size })
      await expect(uploadServerAssetFile(file, '视频', { taskKind })).rejects.toThrow()
      expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/assets\/upload\/presign$/), expect.anything())
    },
  )
})
