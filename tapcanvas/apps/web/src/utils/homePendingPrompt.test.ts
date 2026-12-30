import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('../ui/toast', () => ({ toast: mocks.toast }))

import { takeHomePendingPrompt, writeHomePendingPrompt } from './homePendingPrompt'

describe('home pending prompts', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    mocks.toast.mockClear()
  })

  it('keeps pending requests isolated by project', () => {
    writeHomePendingPrompt('project-a', 'request a', ['skill-a'])
    writeHomePendingPrompt('project-b', 'request b', ['skill-b'])

    expect(takeHomePendingPrompt('project-b')).toEqual({ text: 'request b', requiredSkills: ['skill-b'] })
    expect(takeHomePendingPrompt('project-a')).toEqual({ text: 'request a', requiredSkills: ['skill-a'] })
  })

  it('consumes each project request only once', () => {
    writeHomePendingPrompt('project-a', 'request a')

    expect(takeHomePendingPrompt('project-a')).toEqual({ text: 'request a', requiredSkills: [] })
    expect(takeHomePendingPrompt('project-a')).toBeNull()
  })

  it('does not let another project consume the request', () => {
    writeHomePendingPrompt('project-a', 'request a')

    expect(takeHomePendingPrompt('project-b')).toBeNull()
    expect(takeHomePendingPrompt('project-a')).toEqual({ text: 'request a', requiredSkills: [] })
  })

  it('notifies gently when the pending request has expired', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
      writeHomePendingPrompt('project-a', 'request a')
      vi.advanceTimersByTime(10 * 60 * 1000 + 1)

      expect(takeHomePendingPrompt('project-a')).toBeNull()
      expect(mocks.toast).toHaveBeenCalledWith('上次的创作请求已过期，请重新发送', 'info')
    } finally {
      vi.useRealTimers()
    }
  })
})
