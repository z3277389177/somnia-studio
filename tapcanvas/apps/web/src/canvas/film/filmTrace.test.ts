import { describe, expect, it } from 'vitest'

import type { WorkflowExecutionDto, WorkflowNodeRunDto } from '../../api/server'
import { buildFilmTrace, formatElapsed, isFilmTraceExecutionActive } from './filmTrace'

const T0 = Date.parse('2026-12-31T00:00:00Z')

function execution(overrides: Partial<WorkflowExecutionDto> = {}): WorkflowExecutionDto {
  return {
    id: 'exec-1',
    flowId: 'flow-1',
    flowVersionId: 'fv-1',
    ownerId: 'u-1',
    status: 'failed',
    concurrency: 1,
    executionFamilyId: 'family-1',
    createdAt: '2026-12-31T00:00:00Z',
    startedAt: '2026-12-31T00:00:00Z',
    ...overrides,
  }
}

function run(nodeId: string, overrides: Partial<WorkflowNodeRunDto> = {}): WorkflowNodeRunDto {
  return {
    id: `run-${nodeId}`,
    executionId: 'exec-1',
    nodeId,
    status: 'success',
    attempt: 1,
    createdAt: '2026-12-31T00:00:00Z',
    startedAt: '2026-12-31T00:00:10Z',
    finishedAt: '2026-12-31T00:00:40Z',
    ...overrides,
  }
}

const nodeMetaById = {
  'source-units-agent': { label: '原文单位提取 Agent', operation: 'source_unit_authoring', executorRef: 'agents.logical-task/v2' },
  'beat-sheet-agent': { label: '章节剧情规划 Agent', operation: 'beat_sheet_authoring', executorRef: 'agents.logical-task/v2' },
  'background-image-generate': { label: '生成场景底图', operation: 'image_generate', executorRef: 'tapcanvas.image.generate/v1' },
  'clip-writer-agent': { label: '逐镜提示词 Agent', operation: 'clip_writer', executorRef: 'agents.logical-task/v2' },
  'video-submit': { label: '视频生成提交', operation: 'video_submission', executorRef: 'tapcanvas.video.generate/v1' },
  'concat': { label: '成片合成', operation: 'concat', executorRef: 'video.concat/v1' },
  'delivery-verify': { label: '交付验收', operation: 'delivery_verify', executorRef: 'agents.delivery.verify/v2' },
}

describe('buildFilmTrace · 成片追踪投影（T22）', () => {
  it('把节点运行按四个成片阶段分组，逐步骤给出状态与耗时', () => {
    const trace = buildFilmTrace({
      execution: execution({ status: 'running' }),
      nodeRuns: [
        run('source-units-agent'),
        run('beat-sheet-agent', { status: 'running', finishedAt: null, startedAt: '2026-12-31T00:01:00Z' }),
        run('background-image-generate', { status: 'queued', startedAt: null, finishedAt: null }),
        run('video-submit', { status: 'skipped', startedAt: null, finishedAt: null }),
      ],
      nodeMetaById,
      nowMs: T0 + 90_000,
    })
    expect(trace.stages.map((stage) => [stage.id, stage.status, stage.steps.length])).toEqual([
      ['script', 'running', 2],
      ['assets', 'pending', 1],
      ['production', 'skipped', 1],
      ['delivery', 'skipped', 0],
    ])
    const beat = trace.stages[0]!.steps[1]!
    expect(beat).toMatchObject({ label: '章节剧情规划 Agent', status: 'running', elapsedMs: 30_000, retryable: false })
    expect(trace.stages[0]!.steps[0]!.elapsedMs).toBe(30_000)
    expect(trace.stages[0]!.elapsedMs).toBe(60_000)
    expect(trace.active).toBe(true)
    expect(trace.summary).toBe('剧本改编进行中')
    expect(trace.consistency.status).toBe('pending')
  })

  it('失败定位到具体步骤并标出可单步重试的节点；其余阶段不受影响', () => {
    const trace = buildFilmTrace({
      execution: execution({ status: 'failed', errorMessage: 'Video model is not enabled', finishedAt: '2026-12-31T00:05:00Z' }),
      nodeRuns: [
        run('source-units-agent'),
        run('clip-writer-agent', { status: 'failed', errorMessage: '上游资产缺失', retryCount: 2, finishedAt: '2026-12-31T00:03:00Z' }),
        run('video-submit', { status: 'skipped', startedAt: null, finishedAt: null }),
        run('concat', { status: 'not_selected', startedAt: null, finishedAt: null }),
      ],
      nodeMetaById,
      nowMs: T0 + 600_000,
    })
    expect(trace.failedStep).toMatchObject({ nodeId: 'clip-writer-agent', label: '逐镜提示词 Agent', errorMessage: '上游资产缺失', retryCount: 2, retryable: true })
    expect(trace.retryableNodeIds).toEqual(['clip-writer-agent'])
    expect(trace.stages.find((stage) => stage.id === 'production')?.status).toBe('failed')
    expect(trace.stages.find((stage) => stage.id === 'script')?.status).toBe('done')
    expect(trace.summary).toBe('逐镜提示词 Agent失败：上游资产缺失')
    expect(trace.elapsedMs).toBe(300_000)
  })

  it('执行进行中时失败步骤不可重试（由执行自身继续恢复）', () => {
    const trace = buildFilmTrace({
      execution: execution({ status: 'running' }),
      nodeRuns: [run('video-submit', { status: 'failed', errorMessage: '供应商拒绝' })],
      nodeMetaById,
    })
    expect(trace.failedStep?.retryable).toBe(false)
    expect(trace.retryableNodeIds).toEqual([])
  })

  it('一致性核查来自交付验收节点；没有该节点时成功执行视为通过', () => {
    const passed = buildFilmTrace({
      execution: execution({ status: 'success', finishedAt: '2026-12-31T00:06:00Z' }),
      nodeRuns: [run('concat'), run('delivery-verify', { finishedAt: '2026-12-31T00:06:00Z' })],
      nodeMetaById,
    })
    expect(passed.consistency).toEqual({ status: 'passed', label: '交付验收', detail: null })
    expect(passed.summary).toBe('成片已完成，交付验收通过')
    const failedVerify = buildFilmTrace({
      execution: execution({ status: 'failed' }),
      nodeRuns: [run('delivery-verify', { status: 'failed', errorMessage: '缺少最终成片 URL' })],
      nodeMetaById: { 'delivery-verify': { operation: 'delivery_verify', executorRef: 'agents.delivery.verify/v2' } },
    })
    expect(failedVerify.consistency).toMatchObject({ status: 'failed', detail: '缺少最终成片 URL' })
    expect(failedVerify.stages.find((stage) => stage.id === 'delivery')?.status).toBe('failed')
  })

  it('each 模式节点的 itemRuns 折算成 completed/total 进度；无 meta 时按 executorRef 兜底分组', () => {
    const trace = buildFilmTrace({
      execution: execution({ status: 'running' }),
      nodeRuns: [run('video-submit', {
        status: 'running',
        finishedAt: null,
        outputRefs: { executorRef: 'tapcanvas.video.generate/v1', itemRuns: [{ status: 'success' }, { status: 'failed' }, { status: 'running' }], evidence: { completedItems: 1, failedItems: 1, totalItems: 3 } },
      })],
      nowMs: T0 + 70_000,
    })
    const step = trace.stages.find((stage) => stage.id === 'production')!.steps[0]!
    expect(step.progress).toEqual({ completed: 1, total: 3 })
    expect(step.label).toBe('视频生成提交')
    expect(step.elapsedMs).toBe(60_000)
  })

  it('不在画布上的工作流内部节点：按 operation / 节点 id 给出可读步骤名，失败定位不落到 nodeType', () => {
    const trace = buildFilmTrace({
      execution: execution({ status: 'failed', errorMessage: 'quota' }),
      nodeRuns: [
        run('builtin-video-production-v135:beat-sheet-agent', { outputRefs: { executorRef: 'agents.logical-task/v2' }, nodeType: 'taskNode' }),
        run('concat', { status: 'failed', errorMessage: '缺少最终成片 URL', outputRefs: { operation: 'concat', executorRef: 'video.concat/v1' } }),
        run('unknown-node', { nodeType: 'customNode' }),
      ],
      nowMs: T0 + 1000,
    })
    const labels = trace.stages.flatMap((stage) => stage.steps.map((step) => step.label))
    expect(labels).toEqual(['章节剧情规划', 'customNode', '成片合成'])
    expect(trace.failedStep?.label).toBe('成片合成')
    expect(trace.summary).toBe('成片合成失败：缺少最终成片 URL')
  })

  it('视频运行记录折算成镜头进度写进摘要', () => {
    const trace = buildFilmTrace({
      execution: execution({ status: 'running' }),
      nodeRuns: [],
      videoRuns: [
        { runId: 'v1', state: 'video_running', totalClips: 4, clipsDone: 2, chapterId: 'ch-1' },
        { runId: 'v2', state: 'cancelled', totalClips: 10, clipsDone: 10, chapterId: 'ch-1' },
      ] as never,
      nowMs: T0 + 1000,
    })
    expect(trace.summary).toBe('成片进行中 · 镜头 2/4')
  })

  it('辅助函数', () => {
    expect(isFilmTraceExecutionActive('running')).toBe(true)
    expect(isFilmTraceExecutionActive('success')).toBe(false)
    expect(formatElapsed(null)).toBe('—')
    expect(formatElapsed(500)).toBe('500ms')
    expect(formatElapsed(45_000)).toBe('45s')
    expect(formatElapsed(125_000)).toBe('2m 5s')
  })
})
