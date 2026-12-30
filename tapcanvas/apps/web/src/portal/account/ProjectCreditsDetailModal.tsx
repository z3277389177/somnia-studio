import React from 'react'
import { Button, Loader, Modal } from '@mantine/core'
import { IconAlertTriangle, IconCoins, IconRefresh, IconRotateClockwise2 } from '@tabler/icons-react'
import { resumeWorkflowExecution } from '../../api/server'
import { toast } from '../../ui/toast'
import {
  getProjectCredits,
  type ProjectCreditEntry,
  type ProjectCreditsPage,
} from '../accountApi'
import './ProjectCreditsDetailModal.css'

type CreditEntryTone = 'credit' | 'deduct' | 'reserve' | 'release' | 'neutral'

export type ProjectCreditEntryPresentation = {
  label: string
  amountText: string
  tone: CreditEntryTone
  statusLabel: string
  statusTone: 'settling' | 'settled' | 'released' | 'failed'
  retryable: boolean
}

const creditNumber = new Intl.NumberFormat('zh-CN')

function formatCreditAmount(amount: number): string {
  return creditNumber.format(Math.max(0, Math.trunc(amount)))
}

function formatTime(value: string): string {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString('zh-CN') : value
}

export function presentProjectCreditEntry(entry: Pick<ProjectCreditEntry, 'type' | 'amount' | 'settlementState' | 'taskStatus' | 'nodeId' | 'workflowExecutionId'>): ProjectCreditEntryPresentation {
  const amount = formatCreditAmount(entry.amount)
  const failed = entry.taskStatus === 'failed'
  const running = entry.taskStatus === 'running' || entry.taskStatus === 'queued'
  const statusTone = failed
    ? 'failed'
    : entry.settlementState === 'settling'
      ? 'settling'
      : entry.settlementState === 'released'
        ? 'released'
        : 'settled'
  const statusLabel = failed
    ? '任务失败'
    : running && entry.settlementState === 'settled'
      ? '已结算'
      : entry.settlementState === 'settling'
        ? '结算中'
        : entry.settlementState === 'released'
          ? '已解冻'
          : '已结算'
  const retryable = failed && Boolean(entry.nodeId || entry.workflowExecutionId)
  switch (entry.type) {
    case 'reserve':
      return {
        label: entry.settlementState === 'settling' ? '冻结积分' : entry.settlementState === 'released' ? '已解冻冻结' : '冻结结算',
        amountText: `冻结 ${amount}`,
        tone: 'reserve',
        statusLabel,
        statusTone,
        retryable,
      }
    case 'deduct':
      return {
        label: '实扣积分',
        amountText: `−${amount}`,
        tone: 'deduct',
        statusLabel,
        statusTone,
        retryable,
      }
    case 'release':
      return {
        label: '解冻积分',
        amountText: `解冻 ${amount}`,
        tone: 'release',
        statusLabel,
        statusTone,
        retryable,
      }
    default:
      return {
        label: entry.type,
        amountText: amount,
        tone: 'neutral',
        statusLabel,
        statusTone,
        retryable,
      }
  }
}

export type OpenProjectCreditsDetail = {
  projectId: string
  projectName?: string | null
}

export const PROJECT_CREDITS_EVENT = 'somnia:open-project-credits'

export function openProjectCreditsModal(detail: OpenProjectCreditsDetail): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<OpenProjectCreditsDetail>(PROJECT_CREDITS_EVENT, { detail }))
}

function ProjectCreditsSummaryStrip({ page }: { page: ProjectCreditsPage }): JSX.Element {
  const { summary } = page
  return (
    <div className="project-credits-summary" aria-label="项目积分汇总">
      <div className="project-credits-summary__tile">
        <span className="project-credits-summary__label">冻结中</span>
        <strong className="project-credits-summary__value">{creditNumber.format(summary.frozenCredits)}</strong>
        <span className="project-credits-summary__meta">{summary.settlingCount} 笔结算中</span>
      </div>
      <div className="project-credits-summary__tile project-credits-summary__tile--deduct">
        <span className="project-credits-summary__label">已实扣</span>
        <strong className="project-credits-summary__value">{creditNumber.format(summary.deductedCredits)}</strong>
        <span className="project-credits-summary__meta">{summary.settledCount} 笔已结算</span>
      </div>
      <div className="project-credits-summary__tile">
        <span className="project-credits-summary__label">已解冻</span>
        <strong className="project-credits-summary__value">{creditNumber.format(summary.releasedCredits)}</strong>
        <span className="project-credits-summary__meta">失败任务自动退回</span>
      </div>
    </div>
  )
}

function ProjectCreditRow({
  entry,
  retrying,
  onRetry,
}: {
  entry: ProjectCreditEntry
  retrying: boolean
  onRetry: (entry: ProjectCreditEntry) => void
}): JSX.Element {
  const presentation = presentProjectCreditEntry(entry)
  const failed = entry.taskStatus === 'failed'
  const title = entry.note || entry.taskKind || entry.type
  return (
    <article className={`project-credit-row project-credit-row--${presentation.tone}`} data-status={presentation.statusTone}>
      <div className="project-credit-row__main">
        <div className="project-credit-row__heading">
          <span className="project-credit-row__badge">{presentation.label}</span>
          <strong className="project-credit-row__title">{title}</strong>
          <span className={`project-credit-row__status project-credit-row__status--${presentation.statusTone}`}>{presentation.statusLabel}</span>
        </div>
        <div className="project-credit-row__meta">
          <time className="project-credit-row__time">{formatTime(entry.createdAt)}</time>
          {failed && entry.failureReason ? (
            <span className="project-credit-row__failure">
              <IconAlertTriangle size={12} stroke={1.8} aria-hidden="true" />
              {entry.failureReason}
            </span>
          ) : null}
        </div>
      </div>
      <strong className="project-credit-row__amount">{presentation.amountText}</strong>
      {presentation.retryable ? (
        <Button
          className="project-credit-row__retry"
          size="xs"
          variant="light"
          loading={retrying}
          leftSection={<IconRotateClockwise2 size={13} stroke={1.9} aria-hidden="true" />}
          onClick={() => onRetry(entry)}
        >
          重试
        </Button>
      ) : null}
    </article>
  )
}

export function ProjectCreditsDetailModal({
  opened,
  projectId,
  projectName,
  onClose,
}: OpenProjectCreditsDetail & { opened: boolean; onClose: () => void }): JSX.Element {
  const [page, setPage] = React.useState<ProjectCreditsPage | null>(null)
  const [items, setItems] = React.useState<ProjectCreditEntry[]>([])
  const [cursor, setCursor] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [loadMoreError, setLoadMoreError] = React.useState<string | null>(null)
  const [retryingId, setRetryingId] = React.useState<string | null>(null)
  const loadSequenceRef = React.useRef(0)

  const load = React.useCallback(async (nextCursor: string | null = null) => {
    const requestId = ++loadSequenceRef.current
    if (nextCursor) {
      setLoadingMore(true)
      setLoadMoreError(null)
    } else {
      setLoading(true)
      setError(null)
    }
    try {
      const nextPage = await getProjectCredits(projectId, nextCursor)
      if (requestId !== loadSequenceRef.current) return
      setItems((current) => nextCursor ? [...current, ...nextPage.items] : nextPage.items)
      setPage(nextPage)
      setCursor(nextPage.nextCursor)
    } catch (reason: unknown) {
      if (requestId !== loadSequenceRef.current) return
      const message = reason instanceof Error ? reason.message : '加载项目积分明细失败'
      if (nextCursor) setLoadMoreError(message)
      else setError(message)
    } finally {
      if (requestId === loadSequenceRef.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [projectId])

  React.useEffect(() => {
    if (!opened) return
    setPage(null)
    setItems([])
    setCursor(null)
    setError(null)
    setLoadMoreError(null)
    void load()
    return () => { loadSequenceRef.current += 1 }
  }, [load, opened])

  const retryEntry = React.useCallback(async (entry: ProjectCreditEntry) => {
    if (retryingId) return
    const nodeId = entry.nodeId?.trim() || ''
    const executionId = entry.workflowExecutionId?.trim() || ''
    if (!nodeId && !executionId) return
    setRetryingId(entry.id)
    try {
      if (executionId) {
        await resumeWorkflowExecution(executionId, nodeId ? { nodeId } : {})
        toast('已重新提交失败任务', 'success')
        await load()
        return
      }
      const target = window as unknown as { __tcFocusNode?: (id: string) => void }
      if (target.__tcFocusNode) {
        target.__tcFocusNode(nodeId)
        toast('已定位到失败节点，请在画布中重试', 'info')
        onClose()
        return
      }
      toast('请回到画布中重试该节点', 'info')
    } catch (reason: unknown) {
      toast(reason instanceof Error ? reason.message : '重试失败', 'error')
    } finally {
      setRetryingId(null)
    }
  }, [load, onClose, retryingId])

  const titleName = page?.project.name || projectName || '当前项目'

  return (
    <Modal
      className="project-credits-modal"
      opened={opened}
      onClose={onClose}
      title={(
        <span className="project-credits-modal__title">
          <IconCoins className="project-credits-modal__title-icon" size={16} stroke={1.9} aria-hidden="true" />
          项目积分明细
          <span className="project-credits-modal__project">{titleName}</span>
        </span>
      )}
      size="720px"
      centered
      withinPortal
      trapFocus
      closeOnEscape
    >
      <div className="project-credits-modal__body">
        {loading ? (
          <div className="project-credits-state"><Loader size="sm" /></div>
        ) : error || !page ? (
          <div className="project-credits-state project-credits-state--error">
            <span className="project-credits-state__message">{error || '项目积分明细缺少汇总数据'}</span>
            <Button
              className="project-credits-state__retry"
              size="xs"
              variant="subtle"
              leftSection={<IconRefresh size={13} stroke={1.9} aria-hidden="true" />}
              onClick={() => void load()}
            >
              重试
            </Button>
          </div>
        ) : (
          <>
            <ProjectCreditsSummaryStrip page={page} />
            {page.summary.failedTaskCount > 0 ? (
              <div className="project-credits-failure-note" role="status">
                <IconAlertTriangle size={14} stroke={1.9} aria-hidden="true" />
                有 {page.summary.failedTaskCount} 个任务失败，相关冻结额度已按规则退回，可在下方直接重试。
              </div>
            ) : null}
            {items.length === 0 ? (
              <div className="project-credits-state"><span className="project-credits-state__message">该项目暂无积分记录</span></div>
            ) : (
              <div className="project-credit-list">
                {items.map((entry) => (
                  <ProjectCreditRow
                    key={entry.id}
                    entry={entry}
                    retrying={retryingId === entry.id}
                    onRetry={(target) => { void retryEntry(target) }}
                  />
                ))}
              </div>
            )}
            {loadMoreError ? (
              <div className="project-credits-state project-credits-state--error project-credits-state--inline">
                <span className="project-credits-state__message">{loadMoreError}</span>
                <Button className="project-credits-state__retry" size="xs" variant="subtle" onClick={() => void load(cursor)}>重试</Button>
              </div>
            ) : null}
            {cursor && !loadMoreError ? (
              <Button className="project-credits-load-more" size="xs" variant="subtle" loading={loadingMore} onClick={() => void load(cursor)}>
                加载更多
              </Button>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  )
}

/** 全局监听 `somnia:open-project-credits` 事件，在画布与门户各挂一次即可。 */
export function ProjectCreditsDetailHost(): JSX.Element | null {
  const [detail, setDetail] = React.useState<OpenProjectCreditsDetail | null>(null)
  const [opened, setOpened] = React.useState(false)

  React.useEffect(() => {
    const handler = (event: Event): void => {
      const custom = event as CustomEvent<OpenProjectCreditsDetail>
      const projectId = custom.detail?.projectId?.trim()
      if (!projectId) return
      setDetail({ projectId, projectName: custom.detail?.projectName ?? null })
      setOpened(true)
    }
    window.addEventListener(PROJECT_CREDITS_EVENT, handler)
    return () => window.removeEventListener(PROJECT_CREDITS_EVENT, handler)
  }, [])

  if (!detail) return null
  return (
    <ProjectCreditsDetailModal
      opened={opened}
      projectId={detail.projectId}
      projectName={detail.projectName}
      onClose={() => setOpened(false)}
    />
  )
}
