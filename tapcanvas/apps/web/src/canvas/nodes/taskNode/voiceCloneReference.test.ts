import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  uploadServerAssetFile: vi.fn(),
  nodes: [] as Array<{ id: string; position: { x: number; y: number } }>,
  addNode: vi.fn(),
  onConnect: vi.fn(),
  clearPendingFocusNodeId: vi.fn(),
  currentProjectId: '',
}))

vi.mock('../../../api/server', () => ({
  uploadServerAssetFile: mocks.uploadServerAssetFile,
}))

vi.mock('../../../ui/uiStore', () => ({
  useUIStore: { getState: () => ({ currentProject: mocks.currentProjectId ? { id: mocks.currentProjectId } : null }) },
}))

vi.mock('../../store', () => ({
  useRFStore: {
    getState: () => ({
      nodes: mocks.nodes,
      addNode: mocks.addNode,
      onConnect: mocks.onConnect,
      clearPendingFocusNodeId: mocks.clearPendingFocusNodeId,
    }),
  },
}))

import { attachVoiceCloneReference, VOICE_CLONE_REFERENCE_PREFIX } from './voiceCloneReference'

const file = new File(['audio-bytes'], 'my-voice.mp3', { type: 'audio/mpeg' })

describe('attachVoiceCloneReference', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.nodes = [{ id: 'audio-1', position: { x: 800, y: 300 } }]
    mocks.currentProjectId = 'project-1'
    mocks.uploadServerAssetFile.mockResolvedValue({
      id: 'asset-9',
      name: 'x',
      data: { url: 'https://cdn.example.invalid/clone.mp3' },
      createdAt: '',
      updatedAt: '',
      userId: 'u',
    })
    mocks.addNode.mockImplementation(() => {
      mocks.nodes = [...mocks.nodes, { id: 'ref-1', position: { x: 280, y: 300 } }]
    })
  })

  it('上传为音频资产后在目标节点左侧落参考节点并连到 in-audio', async () => {
    const result = await attachVoiceCloneReference({ nodeId: 'audio-1', file })

    expect(result).toEqual({ referenceNodeId: 'ref-1', url: 'https://cdn.example.invalid/clone.mp3' })
    expect(mocks.uploadServerAssetFile).toHaveBeenCalledWith(
      file,
      `${VOICE_CLONE_REFERENCE_PREFIX}my-voice.mp3`,
      { taskKind: 'audio', ownerNodeId: 'audio-1', projectId: 'project-1' },
    )
    expect(mocks.addNode).toHaveBeenCalledWith('taskNode', `${VOICE_CLONE_REFERENCE_PREFIX}my-voice.mp3`, {
      kind: 'audio',
      audioUrl: 'https://cdn.example.invalid/clone.mp3',
      assetId: 'asset-9',
      status: 'success',
      position: { x: 280, y: 300 },
    })
    expect(mocks.onConnect).toHaveBeenCalledWith({
      source: 'ref-1',
      sourceHandle: 'out-audio',
      target: 'audio-1',
      targetHandle: 'in-audio',
    })
    expect(mocks.clearPendingFocusNodeId).toHaveBeenCalled()
  })

  it('没有项目作用域时不传 projectId', async () => {
    mocks.currentProjectId = ''
    await attachVoiceCloneReference({ nodeId: 'audio-1', file })
    expect(mocks.uploadServerAssetFile.mock.calls[0]?.[2]).toEqual({ taskKind: 'audio', ownerNodeId: 'audio-1' })
  })

  it('目标节点不存在时直接报错，不上传', async () => {
    mocks.nodes = []
    await expect(attachVoiceCloneReference({ nodeId: 'missing', file })).rejects.toThrow('目标音频节点不存在')
    expect(mocks.uploadServerAssetFile).not.toHaveBeenCalled()
  })

  it('上传结果缺少 URL 时报错且不落节点', async () => {
    mocks.uploadServerAssetFile.mockResolvedValue({ id: 'asset-9', name: 'x', data: {}, createdAt: '', updatedAt: '', userId: 'u' })
    await expect(attachVoiceCloneReference({ nodeId: 'audio-1', file })).rejects.toThrow('上传结果缺少可用 URL')
    expect(mocks.addNode).not.toHaveBeenCalled()
  })
})
