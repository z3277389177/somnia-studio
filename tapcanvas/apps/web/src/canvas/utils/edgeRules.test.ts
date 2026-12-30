import { describe, expect, it } from 'vitest'
import {
  createTaskNodeInitialData,
  getTaskNodeSchema,
  listTaskNodeSchemas,
} from '../nodes/taskNodeSchema'
import { buildEdgeValidator, getVideoFrameInputRole, isVideoFrameInputHandle } from './edgeRules'
import { isValidConnectionType, isValidHandleConnectionType } from './validation'

describe('buildEdgeValidator', () => {
  const isValidEdge = buildEdgeValidator()

  it('allows video outputs to create every supported video consumer', () => {
    expect(isValidEdge('video', 'video')).toBe(true)
    expect(isValidEdge('video', 'videoCompose')).toBe(true)
    expect(isValidEdge('video', 'videoAnalysis')).toBe(true)
    expect(isValidEdge('videoCompose', 'videoAnalysis')).toBe(true)

    expect(
      listTaskNodeSchemas()
        .filter((schema) => isValidEdge('video', schema.kind))
        .map((schema) => schema.kind),
    ).toEqual(['video', 'videoCompose', 'videoAnalysis'])
  })

  it('does not widen video output compatibility to unrelated text nodes', () => {
    expect(isValidEdge('video', 'shotTable')).toBe(false)
    expect(isValidEdge('video', 'text')).toBe(false)
    expect(isValidEdge('audio', 'videoAnalysis')).toBe(false)
  })

  it('keeps the inserted video analysis node executable', () => {
    expect(getTaskNodeSchema('videoAnalysis').handles).toMatchObject({
      targets: [{ id: 'in-video', type: 'video' }],
    })
    expect(createTaskNodeInitialData('videoAnalysis')).toMatchObject({
      videoAnalysisFps: 1,
      videoAnalysisFocus: '',
      videoAnalysisRuns: [],
      videoAnalysisUndeliveredResults: [],
      status: 'idle',
    })
  })

  it('isolates admin workflow-stage edges from creative asset edges', () => {
    expect(isValidEdge('workflowStage', 'workflowStage')).toBe(true)
    expect(isValidEdge('workflowTrigger', 'workflowStage')).toBe(true)
    expect(isValidEdge('workflowStage', 'workflowTrigger')).toBe(false)
    expect(isValidEdge('workflowStage', 'text')).toBe(false)
    expect(isValidEdge('video', 'workflowStage')).toBe(false)
    expect(getTaskNodeSchema('workflowStage').handles).toMatchObject({
      targets: [{ id: 'in-workflow', type: 'workflow' }],
      sources: [{ id: 'out-workflow', type: 'workflow' }],
    })
  })
})

describe('video first/last frame input handles', () => {
  const isValidEdge = buildEdgeValidator()

  it('declares image-typed first/last frame handles on video nodes', () => {
    expect(getTaskNodeSchema('video').handles).toMatchObject({
      targets: [
        { id: 'in-first-frame', type: 'image', label: '首帧' },
        { id: 'in-any', type: 'any' },
        { id: 'in-last-frame', type: 'image', label: '尾帧' },
      ],
    })
    expect(isVideoFrameInputHandle('in-first-frame')).toBe(true)
    expect(isVideoFrameInputHandle('in-last-frame')).toBe(true)
    expect(isVideoFrameInputHandle('in-any')).toBe(false)
    expect(getVideoFrameInputRole('in-first-frame')).toBe('first')
    expect(getVideoFrameInputRole('in-last-frame')).toBe('last')
    expect(getVideoFrameInputRole('in-any')).toBeNull()
  })

  it('allows image nodes into first/last frame handles and rejects other source kinds', () => {
    expect(isValidEdge('image', 'video', { targetHandle: 'in-first-frame' })).toBe(true)
    expect(isValidEdge('imageEdit', 'video', { targetHandle: 'in-last-frame' })).toBe(true)
    expect(isValidEdge('image', 'video', { targetHandle: 'in-any' })).toBe(true)
    expect(isValidEdge('video', 'video', { targetHandle: 'in-first-frame' })).toBe(false)
    expect(isValidEdge('video', 'video', { targetHandle: 'in-last-frame' })).toBe(false)
    expect(isValidEdge('text', 'video', { targetHandle: 'in-first-frame' })).toBe(false)
    expect(isValidEdge('audio', 'video', { targetHandle: 'in-last-frame' })).toBe(false)
    expect(isValidEdge('storyboard', 'video', { targetHandle: 'in-first-frame' })).toBe(false)
    expect(isValidEdge('image', 'image', { targetHandle: 'in-first-frame' })).toBe(false)
    expect(isValidEdge('image', 'videoCompose', { targetHandle: 'in-first-frame' })).toBe(false)
  })

  it('keeps existing generic connections working without frame handle options', () => {
    expect(isValidEdge('image', 'video')).toBe(true)
    expect(isValidEdge('text', 'video')).toBe(true)
    expect(isValidEdge('audio', 'video', { targetHandle: 'in-any' })).toBe(true)
    expect(isValidEdge('video', 'image')).toBe(false)
  })

  it('exposes handle-aware validation for frame handles', () => {
    expect(isValidHandleConnectionType('image', 'video', 'in-first-frame')).toBe(true)
    expect(isValidHandleConnectionType('imageEdit', 'video', 'in-last-frame')).toBe(true)
    expect(isValidHandleConnectionType('video', 'video', 'in-first-frame')).toBe(false)
    expect(isValidHandleConnectionType('text', 'video', 'in-last-frame')).toBe(false)
    expect(isValidHandleConnectionType('image', 'image', 'in-first-frame')).toBe(false)
    expect(isValidConnectionType('image', 'video')).toBe(true)
    expect(isValidHandleConnectionType('image', 'video', 'in-any')).toBe(true)
  })
})
