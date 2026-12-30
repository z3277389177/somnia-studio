import type { WorkflowExecutionDto, WorkflowNodeRunDto } from '../../api/server'
import type { VideoRunStatus } from '../../runner/videoRunStore'

export type FilmTraceStageId = 'script' | 'assets' | 'production' | 'delivery'

export const FILM_TRACE_STAGES: readonly { id: FilmTraceStageId; label: string }[] = [
  { id: 'script', label: '剧本改编' },
  { id: 'assets', label: '资产准备' },
  { id: 'production', label: '镜头制作' },
  { id: 'delivery', label: '合成成片' },
]

export type FilmTraceStepStatus = 'pending' | 'running' | 'waiting' | 'done' | 'failed' | 'skipped'

export type FilmTraceNodeMeta = Readonly<{
  label?: string
  operation?: string
  executorRef?: string
}>

export type FilmTraceStep = Readonly<{
  nodeId: string
  label: string
  stage: FilmTraceStageId
  status: FilmTraceStepStatus
  startedAt: string | null
  finishedAt: string | null
  elapsedMs: number | null
  attempt: number
  retryCount: number
  errorMessage: string | null
  progress: Readonly<{ completed: number; total: number }> | null
  retryable: boolean
}>

export type FilmTraceConsistency = Readonly<{
  status: 'pending' | 'running' | 'passed' | 'failed' | 'skipped'
  label: string
  detail: string | null
}>

export type FilmTrace = Readonly<{
  executionId: string
  executionStatus: WorkflowExecutionDto['status']
  executionFamilyId: string | null
  startedAt: string | null
  finishedAt: string | null
  elapsedMs: number | null
  active: boolean
  stages: readonly Readonly<{
    id: FilmTraceStageId
    label: string
    status: FilmTraceStepStatus | 'partial'
    steps: readonly FilmTraceStep[]
    elapsedMs: number | null
  }>[]
  failedStep: FilmTraceStep | null
  consistency: FilmTraceConsistency
  retryableNodeIds: readonly string[]
  summary: string
}>

const STAGE_BY_OPERATION: Readonly<Record<string, FilmTraceStageId>> = {
  canvas_source: 'script',
  delivery_contract: 'script',
  source_unit_authoring: 'script',
  beat_sheet_authoring: 'script',
  chapter_asset_authoring: 'script',
  clip_design_inputs: 'script',
  clip_design: 'script',
  beat_sheet_assemble: 'script',
  max_clip: 'script',
  chapter_sequence_authoring: 'script',
  chapter_sequence_project: 'script',
  text_input: 'script',
  agent_task: 'script',
  skill_requirement: 'script',
  knowledge_reference: 'script',
  knowledge_search: 'script',
  knowledge_read: 'script',
  blocking_background_split: 'assets',
  image_generate: 'assets',
  blocking_diagram_materialize: 'assets',
  chapter_asset_prepare: 'assets',
  asset_consumer_bind: 'assets',
  asset_coverage: 'assets',
  asset_fan_out: 'assets',
  chapter_assets_seeds: 'assets',
  chapter_assets_collect: 'assets',
  clip_production_nodes_materialize: 'assets',
  clip_production_media_project: 'assets',
  fan_out: 'production',
  clip_writer: 'production',
  prompt_package: 'production',
  voice_manifest_empty: 'production',
  estimate: 'production',
  production_handoff: 'production',
  condition: 'production',
  video_prepare: 'production',
  video_submission: 'production',
  video_result: 'production',
  clip_production_collect: 'production',
  clip_production_aggregate: 'production',
  concat: 'delivery',
  delivery_verify: 'delivery',
  terminal: 'delivery',
}

const STAGE_BY_EXECUTOR_REF: Readonly<Record<string, FilmTraceStageId>> = {
  'tapcanvas.canvas.group.read/v1': 'script',
  'agents.delivery.contract/v2': 'script',
  'agents.logical-task/v2': 'script',
  'tapcanvas.image.generate/v1': 'assets',
  'tapcanvas.blocking-diagrams.materialize/v1': 'assets',
  'tapcanvas.video.prepare/v1': 'production',
  'tapcanvas.video.generate/v1': 'production',
  'video.estimate/v1': 'production',
  'video.concat/v1': 'delivery',
  'agents.delivery.verify/v2': 'delivery',
}

const STATUS_LABELS: Readonly<Record<FilmTraceStepStatus | 'partial', string>> = {
  pending: '等待',
  running: '进行中',
  waiting: '等待外部',
  done: '完成',
  failed: '失败',
  skipped: '跳过',
  partial: '部分失败',
}

export function filmTraceStepStatusLabel(status: FilmTraceStepStatus | 'partial'): string {
  return STATUS_LABELS[status]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function timestamp(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeRunStatus(status: WorkflowNodeRunDto['status']): FilmTraceStepStatus {
  switch (status) {
    case 'success':
      return 'done'
    case 'failed':
      return 'failed'
    case 'running':
      return 'running'
    case 'waiting_external':
      return 'waiting'
    case 'queued':
      return 'pending'
    default:
      return 'skipped'
  }
}

function resolveStage(run: WorkflowNodeRunDto, meta: FilmTraceNodeMeta | undefined): FilmTraceStageId {
  const operation = meta?.operation ?? readOperation(run)
  if (operation && STAGE_BY_OPERATION[operation]) return STAGE_BY_OPERATION[operation]!
  const executorRef = meta?.executorRef ?? (isRecord(run.outputRefs) && typeof run.outputRefs.executorRef === 'string' ? run.outputRefs.executorRef : '')
  if (executorRef && STAGE_BY_EXECUTOR_REF[executorRef]) return STAGE_BY_EXECUTOR_REF[executorRef]!
  if (run.nodeType === 'workflowTrigger') return 'script'
  return 'production'
}

function readProgress(run: WorkflowNodeRunDto): Readonly<{ completed: number; total: number }> | null {
  const outputRefs = run.outputRefs
  if (!isRecord(outputRefs) || !Array.isArray(outputRefs.itemRuns)) return null
  const evidence = isRecord(outputRefs.evidence) ? outputRefs.evidence : null
  const count = (field: string, fallback: number): number => (
    typeof evidence?.[field] === 'number' && Number.isInteger(evidence[field]) && (evidence[field] as number) >= 0 ? (evidence[field] as number) : fallback
  )
  const itemRuns = outputRefs.itemRuns
  const completed = itemRuns.filter((item) => isRecord(item) && item.status === 'success').length
  return { completed: count('completedItems', completed), total: count('totalItems', itemRuns.length) }
}

// 工作流内部节点不在画布上、没有 meta 可取，按 operation 给出可读步骤名，失败定位才看得懂。
const STEP_LABELS_BY_OPERATION: Readonly<Record<string, string>> = {
  canvas_source: '读取画布原文',
  delivery_contract: '确定交付合同',
  source_unit_authoring: '原文单位提取',
  beat_sheet_authoring: '章节剧情规划',
  chapter_asset_authoring: '章节资产规划',
  chapter_sequence_authoring: '章节分镜序列',
  chapter_sequence_project: '分镜序列投影',
  clip_design_inputs: '镜头设计输入',
  clip_design: '逐镜设计',
  beat_sheet_assemble: '剧情节拍汇编',
  max_clip: '镜头上限核算',
  skill_requirement: '技能装配',
  knowledge_search: '知识检索',
  knowledge_read: '知识读取',
  knowledge_reference: '知识引用',
  blocking_background_split: '走位底图拆分',
  blocking_diagram_materialize: '走位图生成',
  image_generate: '生成场景底图',
  chapter_asset_prepare: '章节资产准备',
  chapter_assets_seeds: '资产种子',
  chapter_assets_collect: '资产汇总',
  asset_consumer_bind: '资产绑定',
  asset_coverage: '资产覆盖检查',
  asset_fan_out: '资产扇出',
  fan_out: '镜头扇出',
  clip_production_nodes_materialize: '镜头生产节点生成',
  clip_production_media_project: '镜头媒体投影',
  clip_writer: '逐镜提示词',
  prompt_package: '提示词打包',
  voice_manifest_empty: '配音清单',
  estimate: '积分预估',
  production_handoff: '制作交接',
  condition: '条件判断',
  video_prepare: '视频准备',
  video_submission: '视频生成提交',
  video_result: '视频结果回填',
  clip_production_collect: '镜头结果汇总',
  clip_production_aggregate: '镜头结果聚合',
  concat: '成片合成',
  delivery_verify: '交付验收',
  terminal: '流程结束',
}

// Agent 节点通常只带 executorRef，没有 operation：按节点 id 关键词兜底。
const STEP_LABELS_BY_NODE_ID_KEYWORD: Readonly<Readonly<[string, string]>[]> = [
  ['source-unit', '原文单位提取'],
  ['beat-sheet', '章节剧情规划'],
  ['assets-agent', '章节资产规划'],
  ['sequence', '章节分镜序列'],
  ['delivery-contract', '确定交付合同'],
  ['background-image', '生成场景底图'],
  ['blocking', '走位图生成'],
  ['clip-writer', '逐镜提示词'],
  ['video-submit', '视频生成提交'],
  ['video-result', '视频结果回填'],
  ['video-prepare', '视频准备'],
  ['concat', '成片合成'],
  ['delivery-verify', '交付验收'],
]

function readOperation(run: WorkflowNodeRunDto): string {
  return isRecord(run.outputRefs) && typeof run.outputRefs.operation === 'string' ? run.outputRefs.operation : ''
}

function resolveLabel(run: WorkflowNodeRunDto, meta: FilmTraceNodeMeta | undefined, index: number): string {
  const label = meta?.label?.trim()
  if (label) return label
  const operation = meta?.operation ?? readOperation(run)
  if (operation && STEP_LABELS_BY_OPERATION[operation]) return STEP_LABELS_BY_OPERATION[operation]!
  const nodeIdHit = STEP_LABELS_BY_NODE_ID_KEYWORD.find(([keyword]) => run.nodeId.includes(keyword))
  if (nodeIdHit) return nodeIdHit[1]
  if (run.toolName) return run.toolName
  if (run.nodeType) return run.nodeType
  return `步骤 ${index + 1}`
}

export function isFilmTraceExecutionActive(status: WorkflowExecutionDto['status']): boolean {
  return status === 'queued' || status === 'running'
}

function aggregateStageStatus(steps: readonly FilmTraceStep[]): FilmTraceStepStatus | 'partial' {
  if (steps.some((step) => step.status === 'running' || step.status === 'waiting')) return 'running'
  if (steps.some((step) => step.status === 'failed')) {
    return steps.some((step) => step.status === 'done') ? 'partial' : 'failed'
  }
  if (steps.length > 0 && steps.every((step) => step.status === 'done')) return 'done'
  if (steps.some((step) => step.status === 'pending')) return 'pending'
  return 'skipped'
}

function sumElapsed(steps: readonly FilmTraceStep[]): number | null {
  const values = steps.map((step) => step.elapsedMs).filter((value): value is number => value !== null)
  return values.length ? values.reduce((sum, value) => sum + value, 0) : null
}

/**
 * 成片追踪投影：把 workflow_executions / workflow_node_runs 投影成四个成片阶段与逐步骤状态，
 * 标出失败定位、一致性核查（交付验收）与可单步重试的节点。纯函数，不读 IO、不新建表。
 */
export function buildFilmTrace(input: Readonly<{
  execution: WorkflowExecutionDto
  nodeRuns: readonly WorkflowNodeRunDto[]
  nodeMetaById?: Readonly<Record<string, FilmTraceNodeMeta>>
  videoRuns?: readonly VideoRunStatus[]
  nowMs?: number
}>): FilmTrace {
  const now = input.nowMs ?? Date.now()
  const metaById = input.nodeMetaById ?? {}
  const retryableExecution = input.execution.status === 'failed'
  const steps: FilmTraceStep[] = input.nodeRuns.map((run, index) => {
    const meta = metaById[run.nodeId]
    const started = timestamp(run.startedAt)
    const finished = timestamp(run.finishedAt)
    const status = normalizeRunStatus(run.status)
    const elapsedMs = started === null
      ? null
      : Math.max(0, (finished ?? (status === 'running' || status === 'waiting' ? now : started)) - started)
    return {
      nodeId: run.nodeId,
      label: resolveLabel(run, meta, index),
      stage: resolveStage(run, meta),
      status,
      startedAt: run.startedAt ?? null,
      finishedAt: run.finishedAt ?? null,
      elapsedMs,
      attempt: run.attempt,
      retryCount: run.retryCount ?? 0,
      errorMessage: run.errorMessage?.trim() || null,
      progress: readProgress(run),
      retryable: status === 'failed' && retryableExecution,
    }
  })
  const order: Record<FilmTraceStageId, number> = { script: 0, assets: 1, production: 2, delivery: 3 }
  const stages = FILM_TRACE_STAGES.map((stage) => {
    const stageSteps = steps
      .filter((step) => step.stage === stage.id)
      .sort((left, right) => (timestamp(left.startedAt) ?? Number.MAX_SAFE_INTEGER) - (timestamp(right.startedAt) ?? Number.MAX_SAFE_INTEGER))
    return {
      id: stage.id,
      label: stage.label,
      status: aggregateStageStatus(stageSteps),
      steps: stageSteps,
      elapsedMs: sumElapsed(stageSteps),
    }
  }).sort((left, right) => order[left.id] - order[right.id])

  const failedStep = steps.find((step) => step.status === 'failed') ?? null
  const verifyStep = steps.find((step) => step.nodeId === 'delivery-verify')
    ?? steps.find((step) => (metaById[step.nodeId]?.operation === 'delivery_verify'))
    ?? null
  const consistency: FilmTraceConsistency = verifyStep
    ? {
      status: verifyStep.status === 'done' ? 'passed' : verifyStep.status === 'failed' ? 'failed' : verifyStep.status === 'skipped' ? 'skipped' : verifyStep.status === 'pending' ? 'pending' : 'running',
      label: verifyStep.label,
      detail: verifyStep.errorMessage,
    }
    : { status: input.execution.status === 'success' ? 'passed' : 'pending', label: '交付验收', detail: null }

  const started = timestamp(input.execution.startedAt) ?? timestamp(input.execution.createdAt)
  const finished = timestamp(input.execution.finishedAt)
  const active = isFilmTraceExecutionActive(input.execution.status)
  const productionRuns = (input.videoRuns ?? []).filter((run) => run.state !== 'cancelled')
  const clipsDone = productionRuns.reduce((sum, run) => sum + (run.clipsDone ?? 0), 0)
  const totalClips = productionRuns.reduce((sum, run) => sum + (run.totalClips ?? 0), 0)
  const current = stages.find((stage) => stage.status === 'running' || stage.status === 'partial' || (stage.status === 'pending' && active))
  const summary = failedStep
    ? `${failedStep.label}失败：${failedStep.errorMessage ?? '原因未记录'}`
    : input.execution.status === 'success'
      ? `成片已完成，交付验收${consistency.status === 'passed' ? '通过' : consistency.status === 'skipped' ? '已跳过' : '待确认'}`
      : active
        ? `${current?.label ?? '成片'}进行中${totalClips > 0 ? ` · 镜头 ${clipsDone}/${totalClips}` : ''}`
        : input.execution.status === 'canceled' ? '成片已取消' : '等待派发'

  return {
    executionId: input.execution.id,
    executionStatus: input.execution.status,
    executionFamilyId: input.execution.executionFamilyId ?? null,
    startedAt: started !== null ? new Date(started).toISOString() : input.execution.createdAt,
    finishedAt: input.execution.finishedAt ?? null,
    elapsedMs: started === null ? null : Math.max(0, (finished ?? (active ? now : started)) - started),
    active,
    stages,
    failedStep,
    consistency,
    retryableNodeIds: steps.filter((step) => step.retryable).map((step) => step.nodeId),
    summary,
  }
}

export function formatElapsed(ms: number | null): string {
  if (ms === null) return '—'
  if (ms < 1000) return `${ms}ms`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m ${seconds % 60}s`
}
