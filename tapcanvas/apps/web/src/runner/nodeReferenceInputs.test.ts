import { describe, expect, it } from 'vitest'
import type { Edge, Node } from '@xyflow/react'
import { resolveVideoFramePortUrls } from './nodeReferenceInputs'
import { buildVeoTaskExtras } from './remoteRunner'

const imageNode = (id: string, url: string): Node => ({
  id,
  type: 'taskNode',
  position: { x: 0, y: 0 },
  data: { kind: 'image', imageUrl: url },
})

const videoNode: Node = {
  id: 'video',
  type: 'taskNode',
  position: { x: 0, y: 0 },
  data: { kind: 'video', prompt: 'clip' },
}

describe('resolveVideoFramePortUrls', () => {
  it('resolves first/last frame URLs from connected image ports', () => {
    const edges: Edge[] = [
      { id: 'e-ref', source: 'ref', sourceHandle: 'out-image', target: 'video', targetHandle: 'in-any' },
      { id: 'e-first', source: 'first', sourceHandle: 'out-image', target: 'video', targetHandle: 'in-first-frame' },
      { id: 'e-last', source: 'last', sourceHandle: 'out-image', target: 'video', targetHandle: 'in-last-frame' },
    ]
    const result = resolveVideoFramePortUrls(
      'video',
      [
        imageNode('ref', 'https://assets.example/ref.png'),
        imageNode('first', 'https://assets.example/first.png'),
        imageNode('last', 'https://assets.example/last.png'),
        videoNode,
      ],
      edges,
    )
    expect(result).toEqual({
      firstFrameUrl: 'https://assets.example/first.png',
      lastFrameUrl: 'https://assets.example/last.png',
    })
  })

  it('ignores non-image sources and non-remote URLs on frame ports', () => {
    const edges: Edge[] = [
      { id: 'e-video', source: 'other-video', sourceHandle: 'out-video', target: 'video', targetHandle: 'in-first-frame' },
      { id: 'e-local', source: 'local-image', sourceHandle: 'out-image', target: 'video', targetHandle: 'in-last-frame' },
    ]
    const result = resolveVideoFramePortUrls(
      'video',
      [
        { id: 'other-video', type: 'taskNode', position: { x: 0, y: 0 }, data: { kind: 'video' } },
        imageNode('local-image', 'blob:temporary'),
        videoNode,
      ],
      edges,
    )
    expect(result).toEqual({ firstFrameUrl: '', lastFrameUrl: '' })
  })
})

describe('buildVeoTaskExtras frame passthrough', () => {
  const baseInput = {
    kind: 'video',
    id: 'video',
    model: 'seedance20',
    aspectRatio: '16:9',
    referenceImages: [],
  }

  it('passes both firstFrameUrl and lastFrameUrl into task extras', () => {
    const extras = buildVeoTaskExtras({
      ...baseInput,
      firstFrameUrl: 'https://assets.example/first.png',
      lastFrameUrl: 'https://assets.example/last.png',
    })
    expect(extras.firstFrameUrl).toBe('https://assets.example/first.png')
    expect(extras.lastFrameUrl).toBe('https://assets.example/last.png')
  })

  it('passes lastFrameUrl even when only the last frame port is connected', () => {
    const extras = buildVeoTaskExtras({
      ...baseInput,
      firstFrameUrl: '',
      lastFrameUrl: 'https://assets.example/last.png',
    })
    expect(extras.firstFrameUrl).toBeUndefined()
    expect(extras.lastFrameUrl).toBe('https://assets.example/last.png')
  })
})
