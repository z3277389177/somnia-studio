import { expect, it, vi } from 'vitest'
import type { Node } from '@xyflow/react'
import { mergeChapterMediaAttempts } from './syncChapterMediaAttempts'

vi.mock('../canvas/store', () => ({ useRFStore: {} }))
vi.mock('../projects/chapterCanvasFlow', () => ({ getChapterCanvasFlow: vi.fn() }))

const img: Node = { id: 'a', type: 'taskNode', position: { x: 0, y: 0 }, data: {
  workflowExecutionFamilyId: 'root', workflowExecutionId: 'root', workflowTaskId: 'job',
  workflowEffectId: 'effect', kind: 'image', status: 'submitting', prompt: '已修改',
} }
const saved = { ...img, data: { ...img.data, status: 'error', taskId: 'job', prompt: '原文', errorMessage: '超时' } }

it('子执行结束时同步族根原图与新尝试，保留画布本地修改和已完成结果', () => {
  const retry = { ...img, id: 'b', data: { ...img.data, workflowMediaRetry: { canvasNodeId: img.id },
    workflowExecutionId: 'child', workflowTaskId: 'job2', taskId: 'job2', status: 'success', imageUrl: 'https://example.org/new' } }
  const merged = mergeChapterMediaAttempts([img], [saved, retry], 'child', 'root')
  expect(merged[0]?.data).toMatchObject({ status: 'error', errorMessage: '超时', prompt: '已修改', taskId: 'job' })
  expect(merged[1]).toEqual(retry)
  expect(img.data.status).toBe('submitting')
  expect(mergeChapterMediaAttempts(merged, [saved, retry], 'child', 'root')).toBe(merged)
})

it('不会套用其他任务或其他执行族的终态，也不复活删除的原图', () => {
  for (const patch of [{ workflowEffectId: 'other' }, { workflowExecutionFamilyId: 'other' }, { taskId: 'other' }]) {
    const nodes = [{ ...img, data: { ...img.data, ...patch } }]
    expect(mergeChapterMediaAttempts(nodes, [saved], 'child', 'root')).toBe(nodes)
  }
  expect(mergeChapterMediaAttempts([], [saved], 'root')).toEqual([])
})
