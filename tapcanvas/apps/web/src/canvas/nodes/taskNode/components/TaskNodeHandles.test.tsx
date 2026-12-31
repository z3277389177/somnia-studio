import { render } from '@testing-library/react'
import { ReactFlow, Position, type Node, type NodeProps } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import { TaskNodeHandles } from './TaskNodeHandles'

type TestNode = Node<{ overview: boolean }, 'handles'>
function HandlesNode({ data }: NodeProps<TestNode>) {
  return <TaskNodeHandles
    targets={[{ id: 'in-image', type: 'image', pos: Position.Left }]}
    sources={[{ id: 'out-image', type: 'image', pos: Position.Right }]}
    layout={new Map()}
    defaultInputType="image"
    defaultOutputType="image"
    wideHandleBase={{ width: 16, height: 100 }}
    showHandles={!data.overview}
  />
}
const nodeTypes = { handles: HandlesNode }
const nodes = (overview: boolean): TestNode[] => [{
  id: 'node', type: 'handles', position: { x: 0, y: 0 },
  data: { overview }, style: { width: 200, height: 150 },
}]

describe('overview handle geometry', () => {
  it('preserves typed and wide endpoint elements across LOD transitions', () => {
    const { container, rerender } = render(<ReactFlow nodes={nodes(false)} nodeTypes={nodeTypes} />)
    const before = [...container.querySelectorAll('.react-flow__handle')]
    expect(before.map(handle => handle.getAttribute('data-handleid'))).toEqual([
      'in-image', 'out-image', 'in-image-wide', 'out-image-wide',
    ])
    rerender(<ReactFlow nodes={nodes(true)} nodeTypes={nodeTypes} />)
    const layer = container.querySelector('.tc-handle-layer')
    expect(layer).toHaveStyle({ visibility: 'hidden' })
    expect(layer).not.toHaveStyle({ display: 'none' })
    const hidden = [...container.querySelectorAll('.react-flow__handle')]
    hidden.forEach((handle, index) => expect(handle).toBe(before[index]))
    rerender(<ReactFlow nodes={nodes(false)} nodeTypes={nodeTypes} />)
    expect(layer).not.toHaveAttribute('aria-hidden')
    expect([...container.querySelectorAll('.react-flow__handle')]).toEqual(before)
  })
})

describe('video first/last frame handle previews', () => {
  it('renders first/last frame ports with connected image thumbnails', () => {
    const nodeTypesWithFrames = {
      frames: function FramesNode() {
        return <TaskNodeHandles
          targets={[
            { id: 'in-first-frame', type: 'image', pos: Position.Left, label: '首帧', previewUrl: 'https://assets.example/first.png' },
            { id: 'in-any', type: 'any', pos: Position.Left },
            { id: 'in-last-frame', type: 'image', pos: Position.Left, label: '尾帧', previewUrl: 'https://assets.example/last.png' },
          ]}
          sources={[{ id: 'out-video', type: 'video', pos: Position.Right }]}
          layout={new Map([['in-first-frame', { top: '25%' }], ['in-any', { top: '50%' }], ['in-last-frame', { top: '75%' }]])}
          defaultInputType="any"
          defaultOutputType="video"
          wideHandleBase={{ width: 16, height: 100 }}
        />
      },
    }
    const { container } = render(<ReactFlow
      nodes={[{ id: 'video', type: 'frames', position: { x: 0, y: 0 }, data: {}, style: { width: 200, height: 150 } }]}
      nodeTypes={nodeTypesWithFrames}
    />)
    const firstHandle = container.querySelector('[data-handleid="in-first-frame"]')
    const lastHandle = container.querySelector('[data-handleid="in-last-frame"]')
    expect(firstHandle).toHaveAttribute('title', '输入: 首帧')
    expect(lastHandle).toHaveAttribute('title', '输入: 尾帧')
    expect(container.querySelector('[data-handle-preview="in-first-frame"] img')).toHaveAttribute('src', 'https://assets.example/first.png')
    expect(container.querySelector('[data-handle-preview="in-last-frame"] img')).toHaveAttribute('src', 'https://assets.example/last.png')
  })
})
