import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listPendingDirectorDeskCalls: vi.fn(async () => []),
  claimDirectorDeskCall: vi.fn(),
  reportDirectorDeskCall: vi.fn(),
  uploadDirectorDeskVideo: vi.fn(),
  addDirectorDeskVideoNode: vi.fn(() => 'video-node-1'),
}))

vi.mock('../../../api/directorDeskRelay', () => ({
  listPendingDirectorDeskCalls: mocks.listPendingDirectorDeskCalls,
  claimDirectorDeskCall: mocks.claimDirectorDeskCall,
  reportDirectorDeskCall: mocks.reportDirectorDeskCall,
}))

vi.mock('./directorDeskCanvasExport', () => ({
  uploadDirectorDeskVideo: mocks.uploadDirectorDeskVideo,
  addDirectorDeskVideoNode: mocks.addDirectorDeskVideoNode,
}))

import { createDirectorDeskHost, describeExportError } from './directorDeskHost'

type Posted = Record<string, unknown> & { kind: string; data?: Record<string, unknown>; id?: number }

function createHarness() {
  const posted: Posted[] = []
  const frame = { contentWindow: { postMessage: vi.fn((message: Posted) => { posted.push(message) }) } } as unknown as HTMLIFrameElement
  const onToolsReady = vi.fn()
  const host = createDirectorDeskHost({
    channels: [],
    resolveModelRequest: () => null,
    runChat: () => () => {},
    canvasNodeId: 'director-1',
    currentProjectId: 'project-1',
    onToolsReady,
  })
  host.attach(frame)

  // 模拟导演台回答一次父 → 子的工具调用（按到达顺序配对）。
  const replyTool = (id: number, result: { ok: boolean; data?: unknown; error?: string }) => {
    const event = new MessageEvent('message', { data: { __tcDirectorDesk: true, kind: 'toolResult', id, result }, origin: window.location.origin })
    Object.defineProperty(event, 'source', { value: frame.contentWindow })
    window.dispatchEvent(event)
  }
  const callFromHost = (method: string, args?: unknown) => {
    const event = new MessageEvent('message', { data: { __tcDirectorDesk: true, kind: 'call', id: 9001, method, args }, origin: window.location.origin })
    Object.defineProperty(event, 'source', { value: frame.contentWindow })
    window.dispatchEvent(event)
  }
  let replied = 0
  /** 按到达顺序回复下一条父 → 子工具调用，并等宿主把后续调用发出来。 */
  const replyNext = async (result: { ok: boolean; data?: unknown; error?: string }) => {
    const call = toolCalls()[replied]
    replied += 1
    replyTool(call.id as number, result)
    await flush()
    await flush()
  }
  const notices = () => posted.filter((m) => m.kind === 'notice').map((m) => m.data)
  const toolCalls = () => posted.filter((m) => m.kind === 'tool').map((m) => ({ ...(m.data as Record<string, unknown>) }))
  const results = () => posted.filter((m) => m.kind === 'result').map((m) => m.result)
  return { host, frame, posted, onToolsReady, replyTool, replyNext, callFromHost, notices, toolCalls, results }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('createDirectorDeskHost · 快捷预设', () => {
  it('toolsReady 只触发一次回调', () => {
    const h = createHarness()
    for (let i = 0; i < 2; i += 1) {
      const event = new MessageEvent('message', { data: { __tcDirectorDesk: true, kind: 'toolsReady' }, origin: window.location.origin })
      Object.defineProperty(event, 'source', { value: h.frame.contentWindow })
      window.dispatchEvent(event)
    }
    expect(h.onToolsReady).toHaveBeenCalledTimes(1)
    h.host.detach()
  })

  it('applyCameraPreset 先读 revision/机位，再提交 camera-motion', async () => {
    const h = createHarness()
    const pending = h.host.applyCameraPreset('arc-push', { amplitude: 3, side: -1 })
    await flush()
    expect(h.toolCalls()[0]).toMatchObject({ name: 'director_read', args: { sections: ['entities'] } })
    await h.replyNext({
      ok: true,
      data: { revision: 77, cameraId: 'program', duration: 12, entities: [{ id: 'actor-1', kind: 'actor' }, { id: 'cam-2', kind: 'camera' }] },
    })
    await h.replyNext({ ok: true, data: { revision: 78 } })
    const result = await pending
    expect(result.ok).toBe(true)
    const apply = h.toolCalls()[1]
    expect(apply.name).toBe('director_apply')
    expect(apply.args).toMatchObject({
      revision: 77,
      operations: [{ operation: 'camera-motion', id: 'cam-2', asset: 'arc-push', time: 0, duration: 5, patch: { amplitude: 3, side: -1 } }],
    })
    expect(String((apply.args as { requestId: string }).requestId)).toMatch(/^tc-camera-arc-push-/)
    h.host.detach()
  })

  it('运镜时长不超过场景时长，且没有机位时如实报错', async () => {
    const h = createHarness()
    const pending = h.host.applyCameraPreset('push')
    await flush()
    await h.replyNext({ ok: true, data: { revision: 1, cameraId: 'cam-1', duration: 2 } })
    await h.replyNext({ ok: true, data: { revision: 2 } })
    expect((await pending).ok).toBe(true)
    expect((h.toolCalls()[1].args as { operations: Array<{ duration: number }> }).operations[0].duration).toBe(2)

    const none = h.host.applyCameraPreset('push')
    await flush()
    await h.replyNext({ ok: true, data: { revision: 3, cameraId: 'program', duration: 5, entities: [] } })
    expect(await none).toEqual({ ok: false, error: '场景里还没有摄影机，请先添加一个机位再套运镜' })
    h.host.detach()
  })

  it('applyLightingPreset 走 lighting-preset 操作', async () => {
    const h = createHarness()
    const pending = h.host.applyLightingPreset('dusk')
    await flush()
    expect(h.toolCalls()[0]).toMatchObject({ name: 'director_read', args: { sections: [] } })
    await h.replyNext({ ok: true, data: { revision: 9 } })
    await h.replyNext({ ok: true, data: { revision: 10 } })
    expect((await pending).ok).toBe(true)
    expect(h.toolCalls()[1]).toMatchObject({
      name: 'director_apply',
      args: { revision: 9, operations: [{ operation: 'lighting-preset', asset: 'dusk' }] },
    })
    h.host.detach()
  })

  it('导演台返回 REVISION_CONFLICT 等错误时原样透出', async () => {
    const h = createHarness()
    const pending = h.host.applyLightingPreset('dusk')
    await flush()
    await h.replyNext({ ok: true, data: { revision: 9 } })
    await h.replyNext({ ok: false, error: 'REVISION_CONFLICT：请求版本 9，当前版本 10；请重新读取工程' })
    expect(await pending).toEqual({ ok: false, error: 'REVISION_CONFLICT：请求版本 9，当前版本 10；请重新读取工程' })
    h.host.detach()
  })
})

describe('createDirectorDeskHost · 交付反馈', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('save-export 把上传进度与落画布结果推给导演台', async () => {
    mocks.uploadDirectorDeskVideo.mockImplementation(async (input: { onProgress?: (f: number) => void }) => {
      input.onProgress?.(0.4)
      input.onProgress?.(0.9)
      return { url: 'https://cdn.example.invalid/out.mp4', assetId: 'asset-1' }
    })
    const h = createHarness()
    h.callFromHost('files', { action: 'save-export', data: { name: 'scene-01.mp4', bytes: new ArrayBuffer(8) } })
    await flush()
    await flush()
    expect(h.notices()).toEqual([
      { phase: 'uploading', name: 'scene-01.mp4', fraction: 0 },
      { phase: 'uploading', name: 'scene-01.mp4', fraction: 0.4 },
      { phase: 'uploading', name: 'scene-01.mp4', fraction: 0.9 },
      { phase: 'hosted', name: 'scene-01.mp4' },
    ])
    expect(mocks.addDirectorDeskVideoNode).toHaveBeenCalledWith({ url: 'https://cdn.example.invalid/out.mp4', assetId: 'asset-1', name: 'scene-01.mp4', directorNodeId: 'director-1' })
    expect(h.results()).toEqual([{ ok: true, data: { saved: true, filename: 'scene-01.mp4' } }])
    h.host.detach()
  })

  it('save-export 上传失败时错误被翻译成可行动说明并推 failed', async () => {
    mocks.uploadDirectorDeskVideo.mockRejectedValue(new Error('OSS PUT failed (413): '))
    const h = createHarness()
    h.callFromHost('files', { action: 'save-export', data: { name: 'big.mp4', bytes: new ArrayBuffer(2 * 1024 * 1024) } })
    await flush()
    await flush()
    expect(h.results()[0]).toEqual({ ok: false, error: '成片超过了存储上限，请缩短时长或降低分辨率后重新导出' })
    expect(h.notices().at(-1)).toEqual({ phase: 'failed', name: 'big.mp4', error: '成片超过了存储上限，请缩短时长或降低分辨率后重新导出（2.0 MB）' })
    h.host.detach()
  })

  it('save-project 发起浏览器下载时推 downloading，仍如实返回未确认', async () => {
    Object.defineProperty(window.URL, 'createObjectURL', { value: vi.fn(() => 'blob:mock'), configurable: true })
    Object.defineProperty(window.URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const h = createHarness()
    h.callFromHost('files', { action: 'save-project', data: { name: 'demo.director', content: '{"scenes":[]}' } })
    await flush()
    await flush()
    expect(h.notices()).toEqual([{ phase: 'downloading', name: 'demo.director' }])
    expect(h.results()[0]).toEqual({ ok: true, data: { saved: false } })
    expect(click).toHaveBeenCalled()
    click.mockRestore()
    h.host.detach()
  })
})

describe('describeExportError', () => {
  it('翻译常见底层报错，其余保留原文', () => {
    expect(describeExportError(new Error('OSS PUT failed (413): '))).toContain('存储上限')
    expect(describeExportError(new Error('OSS PUT failed (403): '))).toContain('HTTP 403')
    expect(describeExportError(new Error('network error during direct TOS upload (check TOS CORS)'))).toContain('网络不稳定')
    expect(describeExportError(new Error('upload asset failed: 401'))).toContain('重新登录')
    expect(describeExportError(new Error('upload asset failed: 413'))).toContain('服务端上传上限')
    expect(describeExportError(new Error('upload asset failed: 500'))).toContain('HTTP 500')
    expect(describeExportError(new Error('something else'))).toBe('成片上传失败：something else')
    expect(describeExportError('plain text')).toBe('成片上传失败：plain text')
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})
