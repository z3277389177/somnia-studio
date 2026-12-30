// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ONBOARDING_STORAGE_KEY, markOnboardingStep, useOnboardingProgressStore } from './onboardingProgress'
import { SidebarOnboardingProgress } from './SidebarOnboardingProgress'

describe('SidebarOnboardingProgress', () => {
  beforeEach(() => {
    window.localStorage.clear()
    useOnboardingProgressStore.setState({ done: [], collapsed: false, dismissed: false })
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('lists the four steps with a 0/4 counter', () => {
    render(<SidebarOnboardingProgress />)

    expect(screen.getByText('0/4')).toBeTruthy()
    expect(screen.getAllByRole('checkbox')).toHaveLength(4)
    expect(screen.getByText('首次对话')).toBeTruthy()
    expect(screen.getByText('上传资产')).toBeTruthy()
  })

  it('reflects marked steps as done', () => {
    markOnboardingStep('first-chat')
    markOnboardingStep('generate-image')
    render(<SidebarOnboardingProgress />)

    expect(screen.getByText('2/4')).toBeTruthy()
    const checked = screen.getAllByRole('checkbox').filter((node) => node.getAttribute('aria-checked') === 'true')
    expect(checked.map((node) => node.textContent)).toEqual(['首次对话', '生成一张图'])
  })

  it('collapses to the counter row and remembers it', () => {
    const { container } = render(<SidebarOnboardingProgress />)

    fireEvent.click(screen.getByRole('button', { name: /^启航进度/ }))
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.getByText('0/4')).toBeTruthy()
    expect(container.querySelector('.somnia-onboarding')?.classList.contains('is-collapsed')).toBe(true)
    expect(JSON.parse(window.localStorage.getItem(ONBOARDING_STORAGE_KEY) || '{}').collapsed).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /^启航进度/ }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(4)
  })

  it('hides permanently after closing', () => {
    const { container } = render(<SidebarOnboardingProgress />)

    fireEvent.click(screen.getByRole('button', { name: '关闭启航进度' }))

    expect(container.querySelector('.somnia-onboarding')).toBeNull()
    expect(useOnboardingProgressStore.getState().dismissed).toBe(true)
    expect(JSON.parse(window.localStorage.getItem(ONBOARDING_STORAGE_KEY) || '{}').dismissed).toBe(true)
  })
})
