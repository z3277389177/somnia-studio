import { afterEach, describe, expect, it } from 'vitest'
import { useRFStore } from './store'

const imageNode = (id: string) => ({
  id,
  type: 'taskNode' as const,
  position: { x: 0, y: 0 },
  data: { kind: 'image', imageUrl: `https://assets.example/${id}.png` },
})

const videoNode = (id = 'video') => ({
  id,
  type: 'taskNode' as const,
  position: { x: 200, y: 0 },
  data: { kind: 'video', prompt: 'clip' },
})

describe('video first/last frame ports in canvas store', () => {
  afterEach(() => {
    useRFStore.setState({ nodes: [], edges: [], historyPast: [], historyFuture: [] })
  })

  it('binds frame node references on connect and clears them when the edge is removed', () => {
    useRFStore.setState({
      nodes: [imageNode('first'), imageNode('last'), videoNode()] as any,
      edges: [],
      historyPast: [],
      historyFuture: [],
    })
    const store = useRFStore.getState()
    store.onConnect({ source: 'first', sourceHandle: 'out-image', target: 'video', targetHandle: 'in-first-frame' })
    store.onConnect({ source: 'last', sourceHandle: 'out-image', target: 'video', targetHandle: 'in-last-frame' })

    let state = useRFStore.getState()
    expect(state.edges).toHaveLength(2)
    expect(state.nodes.find((node) => node.id === 'video')?.data).toMatchObject({
      firstFrameFromNodeId: 'first',
      lastFrameFromNodeId: 'last',
    })

    const lastEdge = state.edges.find((edge) => edge.targetHandle === 'in-last-frame')
    expect(lastEdge).toBeTruthy()
    state.onEdgesChange([{ id: lastEdge!.id, type: 'remove' }])

    state = useRFStore.getState()
    const videoData = state.nodes.find((node) => node.id === 'video')?.data as Record<string, unknown>
    expect(videoData.firstFrameFromNodeId).toBe('first')
    expect(videoData.lastFrameFromNodeId).toBeUndefined()
    expect(state.edges).toHaveLength(1)
  })

  it('replaces an existing frame edge on the same port and rejects non-image sources', () => {
    useRFStore.setState({
      nodes: [imageNode('first'), imageNode('next'), videoNode(), videoNode('other-video')] as any,
      edges: [],
      historyPast: [],
      historyFuture: [],
    })
    const store = useRFStore.getState()
    store.onConnect({ source: 'first', sourceHandle: 'out-image', target: 'video', targetHandle: 'in-first-frame' })
    store.onConnect({ source: 'next', sourceHandle: 'out-image', target: 'video', targetHandle: 'in-first-frame' })
    store.onConnect({ source: 'other-video', sourceHandle: 'out-video', target: 'video', targetHandle: 'in-first-frame' })

    const state = useRFStore.getState()
    expect(state.edges).toHaveLength(1)
    expect(state.edges[0]).toMatchObject({ source: 'next', target: 'video', targetHandle: 'in-first-frame' })
    expect(state.nodes.find((node) => node.id === 'video')?.data).toMatchObject({
      firstFrameFromNodeId: 'next',
    })
  })
})
