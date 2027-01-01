import { describe, expect, it } from 'vitest'
import type { Edge, Node } from '@xyflow/react'
import { filterNodesForPersistence } from './serialization'

describe('filterNodesForPersistence', () => {
  it('keeps image / video nodes whose assets live on root-relative local paths', () => {
    const nodes: Node[] = [
      { id: 'image-local', type: 'taskNode', position: { x: 0, y: 0 }, data: { kind: 'image', status: 'success', imageUrl: '/assets/muse/2a/poster.png' } },
      { id: 'video-local', type: 'taskNode', position: { x: 0, y: 0 }, data: { kind: 'video', status: 'success', videoUrl: '/assets/local/gen/videos/a.mp4' } },
      { id: 'image-blob', type: 'taskNode', position: { x: 0, y: 0 }, data: { kind: 'image', status: 'success', imageUrl: 'blob:http://localhost/abc' } },
      { id: 'text', type: 'taskNode', position: { x: 0, y: 0 }, data: { kind: 'text', status: 'success' } },
    ]
    const edges: Edge[] = [
      { id: 'e1', source: 'image-local', target: 'text' },
      { id: 'e2', source: 'image-blob', target: 'text' },
    ]

    const result = filterNodesForPersistence(nodes, edges)

    expect(result.nodes.map((node) => node.id)).toEqual(['image-local', 'video-local', 'text'])
    expect(result.edges.map((edge) => edge.id)).toEqual(['e1'])
  })
})
