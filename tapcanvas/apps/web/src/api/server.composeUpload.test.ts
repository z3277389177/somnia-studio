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

  it('presign 返回 500（后端未配置对象存储）时回退 /assets/upload，保留元数据', async () => {
    const url = 'http://localhost:41000/assets/local/clip.mp4'
    const fetchMock = vi.fn(async (endpoint: string, _init: RequestInit) => (
      String(endpoint).endsWith('/assets/upload/presign')
        ? new Response(JSON.stringify({ error: 'Object storage is not configured' }), { status: 500 })
        : new Response(JSON.stringify({ data: { url } }))
    ))
    vi.stubGlobal('fetch', fetchMock)
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
    const uploaded = await uploadServerAssetFile(file, '参考视频', { taskKind: 'image_to_video', prompt: '一段镜头' })
    expect(uploaded.data?.url).toBe(url)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/assets\/upload\/presign$/)
    const [endpoint, init] = fetchMock.mock.calls[1]!
    expect(endpoint).toMatch(/\/assets\/upload$/)
    const form = init.body as FormData
    expect(form.get('taskKind')).toBe('image_to_video')
    expect(form.get('prompt')).toBe('一段镜头')
    expect(form.get('name')).toBe('参考视频')
    expect((form.get('file') as File).name).toBe('clip.mp4')
  })

  it('presign 500 且无元数据时以原始流式 body 回退 /assets/upload', async () => {
    const fetchMock = vi.fn(async (endpoint: string, _init: RequestInit) => (
      String(endpoint).endsWith('/assets/upload/presign')
        ? new Response('{}', { status: 500 })
        : new Response(JSON.stringify({ data: { url: 'http://localhost:41000/assets/local/clip.mp4' } }))
    ))
    vi.stubGlobal('fetch', fetchMock)
    const file = new File(['audio'], 'bgm.mp3', { type: 'audio/mpeg' })
    await uploadServerAssetFile(file, '配乐')
    const [endpoint, init] = fetchMock.mock.calls[1]!
    expect(endpoint).toMatch(/^.*\/assets\/upload\?name=/)
    expect(init.body).toBe(file)
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('audio/mpeg')
  })

  it('回退后服务端仍拒绝时抛出服务端状态码，而非直接抛 presign 的 500', async () => {
    const fetchMock = vi.fn(async (endpoint: string, _init: RequestInit) => (
      String(endpoint).endsWith('/assets/upload/presign')
        ? new Response('{}', { status: 500 })
        : new Response(JSON.stringify({ error: 'file is too large (max 30MB)' }), { status: 413 })
    ))
    vi.stubGlobal('fetch', fetchMock)
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
    await expect(uploadServerAssetFile(file, '视频', { taskKind: 'image_to_video' })).rejects.toThrow('upload asset failed: 413')
  })
})
