import React from 'react'
import { IconAlertTriangle, IconCheck, IconCircleDotted, IconLoader2, IconRefresh, IconX } from '@tabler/icons-react'
import { getWorkflowExecution, listWorkflowNodeRuns, resumeWorkflowExecution, type WorkflowExecutionDto, type WorkflowNodeRunDto } from '../../api/server'
import { useRFStore } from '../store'
import { useVideoRunStore } from '../../runner/videoRunStore'
import { toast } from '../../ui/toast'
import {
  buildFilmTrace,
  filmTraceStepStatusLabel,
  formatElapsed,
  isFilmTraceExecutionActive,
  type FilmTraceNodeMeta,
  type FilmTraceStep,
} from './filmTrace'

const POLL_INTERVAL_MS = 3_000

type Props = Readonly<{
  executionId: string
  chapterId?: string | null
  onClose?: () => void
}>

function StepIcon({ step }: Readonly<{ step: FilmTraceStep }>): JSX.Element {
  switch (step.status) {
    case 'done':
      return <IconCheck size={13} stroke={2.2} aria-hidden="true" />
    case 'failed':
      return <IconX size={13} stroke={2.4} aria-hidden="true" />
    case 'running':
    case 'waiting':
      return <IconLoader2 size={13} className="tc-film-spinner" aria-hidden="true" />
    default:
      return <IconCircleDotted size={13} stroke={1.8} aria-hidden="true" />
  }
}

/**
 * 成片追踪面板：基于既有 workflow_executions / workflow_node_runs / video_runs 投影，
 * 展示四个成片阶段的步骤进度、耗时、交付验收（一致性核查）与失败定位；失败步骤可一键单步重试。
 */
export function FilmTracePanel({ executionId, chapterId, onClose }: Props) {
  const [execution, setExecution] = React.useState<WorkflowExecutionDto | null>(null)
  const [nodeRuns, setNodeRuns] = React.useState<WorkflowNodeRunDto[]>([])
  const [error, setError] = React.useState('')
  const [retryingNodeId, setRetryingNodeId] = React.useState<string | null>(null)
  const nodes = useRFStore((state) => state.nodes)
  const videoRuns = useVideoRunStore((state) => state.runsById)
  const [, tick] = React.useState(0)

  const nodeMetaById = React.useMemo<Record<string, FilmTraceNodeMeta>>(() => {
    const meta: Record<string, FilmTraceNodeMeta> = {}
    for (const node of nodes) {
      const data = node.data as Record<string, unknown> | undefined
      const spec = data?.workflowAtomicSpec as Record<string, unknown> | undefined
      meta[node.id] = {
        label: typeof data?.label === 'string' ? data.label : undefined,
        operation: typeof spec?.operation === 'string' ? spec.operation : undefined,
        executorRef: typeof spec?.executorRef === 'string' ? spec.executorRef : undefined,
      }
    }
    return meta
  }, [nodes])

  const load = React.useCallback(async () => {
    try {
      const [nextExecution, nextNodeRuns] = await Promise.all([
        getWorkflowExecution(executionId),
        listWorkflowNodeRuns(executionId),
      ])
      setExecution(nextExecution)
      setNodeRuns(nextNodeRuns)
      setError('')
    } catch (failure: unknown) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [executionId])

  React.useEffect(() => {
    void load()
  }, [load])

  // 执行进行中每 3 秒刷新一次（并让进行中的步骤计时跳动）；终态后停止轮询。
  React.useEffect(() => {
    if (!execution || !isFilmTraceExecutionActive(execution.status)) return
    const timer = window.setInterval(() => { void load(); tick((value) => value + 1) }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [execution, load])

  const trace = React.useMemo(() => (
    execution
      ? buildFilmTrace({
        execution,
        nodeRuns,
        nodeMetaById,
        videoRuns: Object.values(videoRuns).filter((run) => !chapterId || run.chapterId === chapterId),
      })
      : null
  ), [chapterId, execution, nodeMetaById, nodeRuns, videoRuns])

  const retryStep = async (step: FilmTraceStep): Promise<void> => {
    if (retryingNodeId) return
    setRetryingNodeId(step.nodeId)
    try {
      await resumeWorkflowExecution(executionId, { nodeId: step.nodeId })
      toast(`已从「${step.label}」重新继续成片`, 'success')
      await load()
    } catch (failure: unknown) {
      toast(failure instanceof Error ? failure.message : String(failure), 'error')
    } finally {
      setRetryingNodeId(null)
    }
  }

  if (!trace) {
    return (
      <div className="tc-film-trace tc-film-trace--loading" role="status">
        {error ? <span className="tc-film-error">{error}</span> : <IconLoader2 size={16} className="tc-film-spinner" aria-hidden="true" />}
      </div>
    )
  }

  return (
    <div className="tc-film-trace" data-ux-panel data-status={trace.executionStatus} role="region" aria-label="成片追踪">
      <div className="tc-film-trace__head">
        <div className="tc-film-trace__summary">
          <span className="floating-nav-film-cta__dot" data-tone={trace.failedStep ? 'danger' : trace.executionStatus === 'success' ? 'success' : 'warning'} data-pulse={trace.active ? 'true' : 'false'} aria-hidden="true" />
          <span className="tc-film-trace__label">{trace.summary}</span>
        </div>
        <span className="tc-film-trace__elapsed" title="执行耗时">{formatElapsed(trace.elapsedMs)}</span>
        {onClose ? (
          <button type="button" className="tc-film-hub__close" aria-label="关闭成片追踪" onClick={onClose}>
            <IconX size={14} stroke={1.8} />
          </button>
        ) : null}
      </div>

      <ol className="tc-film-trace__stages" aria-label="成片阶段">
        {trace.stages.map((stage, index) => (
          <li key={stage.id} className="tc-film-trace__stage" data-status={stage.status}>
            <span className="tc-film-trace__stage-num">{index + 1}</span>
            <span className="tc-film-trace__stage-label">{stage.label}</span>
            <span className="tc-film-trace__stage-meta">
              {filmTraceStepStatusLabel(stage.status)}{stage.elapsedMs !== null ? ` · ${formatElapsed(stage.elapsedMs)}` : ''}
            </span>
          </li>
        ))}
      </ol>

      <div className="tc-film-trace__body">
        {trace.stages.flatMap((stage) => (stage.steps.length === 0 ? [] : [
          <div key={stage.id} className="tc-film-trace__group">
            <div className="tc-film-trace__group-title">{stage.label}</div>
            <ul className="tc-film-trace__steps">
              {stage.steps.map((step) => (
                <li key={step.nodeId} className="tc-film-trace__step" data-status={step.status}>
                  <span className="tc-film-trace__step-icon"><StepIcon step={step} /></span>
                  <span className="tc-film-trace__step-name" title={step.nodeId}>{step.label}</span>
                  <span className="tc-film-trace__step-meta">
                    {step.progress && step.progress.total > 0 ? (
                      <span className="tc-film-trace__step-progress">{step.progress.completed}/{step.progress.total}</span>
                    ) : null}
                    <span className="tc-film-trace__step-elapsed">{formatElapsed(step.elapsedMs)}</span>
                    {step.retryCount > 0 ? <span className="tc-film-trace__step-retry">重试 {step.retryCount}</span> : null}
                    {step.retryable ? (
                      <button
                        type="button"
                        className="tc-film-btn-secondary tc-film-trace__retry"
                        disabled={retryingNodeId !== null}
                        onClick={() => { void retryStep(step) }}
                      >
                        <IconRefresh size={12} stroke={2} className={retryingNodeId === step.nodeId ? 'tc-film-spinner' : undefined} />
                        重试此步
                      </button>
                    ) : null}
                  </span>
                  {step.errorMessage ? (
                    <span className="tc-film-trace__step-error" title={step.errorMessage}>
                      <IconAlertTriangle size={12} stroke={2} aria-hidden="true" /> {step.errorMessage}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>,
        ]))}
      </div>

      <div className="tc-film-trace__consistency" data-status={trace.consistency.status}>
        <IconCheck size={13} stroke={2} aria-hidden="true" />
        <span>一致性核查 · {trace.consistency.label}：{trace.consistency.status === 'passed' ? '通过' : filmTraceStepStatusLabel(trace.consistency.status === 'running' ? 'running' : trace.consistency.status === 'failed' ? 'failed' : trace.consistency.status === 'skipped' ? 'skipped' : 'pending')}</span>
        {trace.consistency.detail ? <span className="tc-film-trace__step-error">{trace.consistency.detail}</span> : null}
      </div>
      {error ? <div className="tc-film-error" role="alert">{error}</div> : null}
    </div>
  )
}
