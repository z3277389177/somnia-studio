// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ONBOARDING_STEPS,
  ONBOARDING_STORAGE_KEY,
  markOnboardingStep,
  useOnboardingProgressStore,
} from './onboardingProgress'

const fresh = { done: [], collapsed: false, dismissed: false } as const

describe('onboardingProgress', () => {
  beforeEach(() => {
    window.localStorage.clear()
    useOnboardingProgressStore.setState({ ...fresh })
  })

  afterEach(() => {
    window.localStorage.clear()
  })

  it('defines the four onboarding steps in order', () => {
    expect(ONBOARDING_STEPS.map((step) => step.label)).toEqual(['首次对话', '创建画布', '生成一张图', '上传资产'])
  })

  it('marks each step once and persists the progress to localStorage', () => {
    markOnboardingStep('first-chat')
    markOnboardingStep('first-chat')
    markOnboardingStep('create-canvas')

    expect(useOnboardingProgressStore.getState().done).toEqual(['first-chat', 'create-canvas'])
    expect(JSON.parse(window.localStorage.getItem(ONBOARDING_STORAGE_KEY) || '{}')).toEqual({
      done: ['first-chat', 'create-canvas'],
      collapsed: false,
      dismissed: false,
    })
  })

  it('persists collapsed and dismissed state', () => {
    useOnboardingProgressStore.getState().setCollapsed(true)
    expect(JSON.parse(window.localStorage.getItem(ONBOARDING_STORAGE_KEY) || '{}').collapsed).toBe(true)

    useOnboardingProgressStore.getState().dismiss()
    expect(useOnboardingProgressStore.getState().dismissed).toBe(true)
    expect(JSON.parse(window.localStorage.getItem(ONBOARDING_STORAGE_KEY) || '{}').dismissed).toBe(true)
  })

  it('restores saved progress on load and ignores unknown step keys', async () => {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify({ done: ['upload-asset', 'bogus'], collapsed: true, dismissed: false }))
    vi.resetModules()
    const module = await import('./onboardingProgress')

    expect(module.useOnboardingProgressStore.getState()).toMatchObject({ done: ['upload-asset'], collapsed: true, dismissed: false })
  })

  it('falls back to an empty progress when stored JSON is broken', async () => {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '{not json')
    vi.resetModules()
    const module = await import('./onboardingProgress')

    expect(module.useOnboardingProgressStore.getState()).toMatchObject(fresh)
  })
})
