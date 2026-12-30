/** @vitest-environment jsdom */

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowNodeRunDto } from '../../api/server'
import * as apiServer from '../../api/server'
import { useChatSyncAlertStore } from '../../ui/chat/chatSyncAlertStore'
import { useRFStore } from '../store'
import { usePinnedWorkflowExecutionProjection } from './usePinnedWorkflowExecutionProjection'

describe('usePinnedWorkflowExecutionProjection', () => {
  beforeEach(() => {
    useRFStore.getState().reset()
    useChatSyncAlertStore.getState().clearExecutionSync()
    useRFStore.setState({
      graphProvenanceKey: 'chapter:chapter-1',
      nodes: [{
        id: 'workflow-execution-status',
        type: 'workflowExecutionNode',
        position: { x: 0, y: 0 },
        data: {
          kind: 'workflowExecution',
          managedProjection: 'workflow_execution',
          workflowRuntimeReference: false,
          workflowExecutionId: 'execution-pinned',
          workflowStatus: 'running',
          workflowCompletedUnits: 9,
          workflowTotalUnits: 19,
        },
      }],
      edges: [],
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    useChatSyncAlertStore.getState().clearExecutionSync()
    vi.restoreAllMocks()
    useRFStore.getState().reset()
  })

  it('用族根读取最新执行，避免反复轮询旧状态卡的无效执行', async () => {
    const [pinned] = useRFStore.getState().nodes
    useRFStore.setState({ nodes: [{ ...pinned!, data: { ...pinned!.data, workflowExecutionFamilyId: 'root' } }] })
    const family = vi.spyOn(apiServer, 'getWorkflowExecutionFamily').mockResolvedValue({
      executionFamilyId: 'root', latestExecutionId: 'latest', latestExecutionStatus: 'failed',
    } as apiServer.WorkflowExecutionFamilyDto)
    vi.spyOn(apiServer, 'listWorkflowNodeRuns').mockResolvedValue([])
    renderHook(() => usePinnedWorkflowExecutionProjection('chapter:chapter-1'))
    await waitFor(() => expect(family).toHaveBeenCalledWith('root', 1))
    expect(apiServer.listWorkflowNodeRuns).toHaveBeenCalledWith('latest')
  })

  it('replaces a stale running card with the exact durable terminal state', async () => {
    const runs: WorkflowNodeRunDto[] = [{
      id: 'run-failed',
      executionId: 'execution-pinned',
      nodeId: 'cost-estimate',
      status: 'failed',
      attempt: 3,
      errorMessage: 'missing live model parameters',
      createdAt: '2026-08-28T01:46:23.000Z',
      startedAt: '2026-08-28T01:53:07.000Z',
      finishedAt: '2026-08-28T01:53:07.033Z',
      outputRefs: {},
    }]
    vi.spyOn(apiServer, 'getWorkflowExecutionFamily').mockResolvedValue({
      executionFamilyId: 'execution-pinned',
      rootExecutionId: 'execution-pinned',
      latestExecutionId: 'execution-pinned',
      latestExecutionStatus: 'failed',
      activeExecutionIds: [],
      activeExecutionCount: 0,
      activeExecutionIdsTruncated: false,
      executionCount: 1,
      successfulExecutionCount: 0,
      nodeAttemptCount: 1,
      createdAt: '2026-08-28T01:46:23.000Z',
      updatedAt: '2026-08-28T01:53:07.033Z',
      executions: [],
      nextCursor: null,
    })
    vi.spyOn(apiServer, 'listWorkflowNodeRuns').mockResolvedValue(runs)

    renderHook(() => usePinnedWorkflowExecutionProjection('chapter:chapter-1'))

    await waitFor(() => {
      const data = useRFStore.getState().nodes[0]?.data
      expect(data).toMatchObject({
        workflowExecutionId: 'execution-pinned',
        workflowStatus: 'failed',
        workflowCompletedUnits: 0,
        workflowTotalUnits: 1,
        workflowErrorCount: 1,
      })
    })
    expect(apiServer.listWorkflowNodeRuns).toHaveBeenCalledWith('execution-pinned')
  })

  it('backs off repeated sync failures and reports one in-panel alert', async () => {
    vi.useFakeTimers()
    const family = vi.spyOn(apiServer, 'getWorkflowExecutionFamily')
      .mockRejectedValue(Object.assign(new Error('get execution family failed: 500'), {
        details: { requestId: 'public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2' },
      }))

    renderHook(() => usePinnedWorkflowExecutionProjection('chapter:chapter-1'))
    await act(async () => { await Promise.resolve() })
    expect(family).toHaveBeenCalledTimes(1)
    expect(useChatSyncAlertStore.getState().executionSync).toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(2_400) })
    expect(family).toHaveBeenCalledTimes(2)
    expect(useChatSyncAlertStore.getState().executionSync).toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(4_800) })
    expect(family).toHaveBeenCalledTimes(3)
    expect(useChatSyncAlertStore.getState().executionSync).toMatchObject({
      message: 'get execution family failed: 500',
      requestId: 'public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2',
    })

    const callsAtAlert = family.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(4_800) })
    expect(family).toHaveBeenCalledTimes(callsAtAlert)
    await act(async () => { await vi.advanceTimersByTimeAsync(4_800) })
    expect(family).toHaveBeenCalledTimes(callsAtAlert + 1)
    expect(useChatSyncAlertStore.getState().executionSync?.message)
      .toBe('get execution family failed: 500')
  })

  it('surfaces a single sync failure for a terminal card that will not poll again', async () => {
    useRFStore.setState({
      nodes: [{
        id: 'workflow-execution-status',
        type: 'workflowExecutionNode',
        position: { x: 0, y: 0 },
        data: {
          kind: 'workflowExecution',
          managedProjection: 'workflow_execution',
          workflowRuntimeReference: false,
          workflowExecutionId: 'execution-pinned',
          workflowStatus: 'failed',
        },
      }],
      edges: [],
    })
    vi.spyOn(apiServer, 'getWorkflowExecutionFamily')
      .mockRejectedValue(new Error('get execution family failed: 500'))

    renderHook(() => usePinnedWorkflowExecutionProjection('chapter:chapter-1'))

    await waitFor(() => {
      expect(useChatSyncAlertStore.getState().executionSync).toMatchObject({
        message: 'get execution family failed: 500',
      })
    })
  })
})
