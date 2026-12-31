import { describe, expect, it } from 'vitest'

import { resolveAiChatReloadAutoRunPlan, userRequestedIdleNodes } from './canvasMutation'

describe('userRequestedIdleNodes', () => {
  it('recognises explicit do-not-run instructions in Chinese and English', () => {
    for (const prompt of [
      '请帮我在画布上新建一个豆包语音音频节点：节点建好后先不要运行，等我改完文案再合成。',
      '请在画布上新建一个图片节点：标签「分镜 01」，节点建好后先不要运行。',
      '新建一个文本节点「片尾注记」，保持不运行。',
      '把「开头文案」节点改一下，节点保持未运行状态。',
      'Add an image node but do not run it yet.',
    ]) {
      expect(userRequestedIdleNodes(prompt)).toBe(true)
    }
  })

  it('does not treat generation prompts or unrelated negatives as do-not-run', () => {
    for (const prompt of [
      '请用 muse-image-2.0 生成一张 16:9 的清晨咖啡馆窗边静物图，生成完成后把图片节点落到当前画布并回写结果。',
      '治愈系动画电影场景插画，8K，无文字无水印，不要生成文字。',
      '你好，我是谁？',
      '',
      null,
      undefined,
    ]) {
      expect(userRequestedIdleNodes(prompt)).toBe(false)
    }
  })
})

describe('resolveAiChatReloadAutoRunPlan', () => {
  it('keeps agent-created nodes idle when the user asked not to run them', () => {
    expect(resolveAiChatReloadAutoRunPlan({
      newNodeIds: ['audio-1', 'text-1'],
      failedTurn: false,
      keepIdle: true,
      traceCanvasMutation: {
        createdNodeIds: ['audio-1', 'text-1'],
        patchedNodeIds: ['image-1'],
        executableNodeIds: ['audio-1', 'image-1'],
      },
    })).toEqual({
      focusNodeIds: ['audio-1', 'text-1'],
      autoRunNewNodeIds: [],
      autoRunPatchedNodeIds: [],
    })
  })

  it('continues persisted executable nodes even when the terminal chat claim failed', () => {
    expect(resolveAiChatReloadAutoRunPlan({
      newNodeIds: ['audio-1', 'text-1'],
      failedTurn: true,
      traceCanvasMutation: {
        createdNodeIds: ['audio-1', 'text-1'],
        patchedNodeIds: ['image-1'],
        executableNodeIds: ['audio-1', 'image-1'],
      },
    })).toEqual({
      focusNodeIds: ['audio-1', 'text-1'],
      autoRunNewNodeIds: ['audio-1'],
      autoRunPatchedNodeIds: ['image-1'],
    })
  })

  it('does not infer execution from failed-turn node creation without trace evidence', () => {
    expect(resolveAiChatReloadAutoRunPlan({
      newNodeIds: ['audio-1'],
      failedTurn: true,
      traceCanvasMutation: null,
    })).toEqual({
      focusNodeIds: ['audio-1'],
      autoRunNewNodeIds: [],
      autoRunPatchedNodeIds: [],
    })
  })
})
