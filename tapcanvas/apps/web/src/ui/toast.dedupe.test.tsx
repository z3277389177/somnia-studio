import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ show: vi.fn(), hide: vi.fn() }))
vi.mock('@mantine/notifications', () => ({ notifications: mocks }))

import { toast } from './toast'

describe('toast feedback defaults', () => {
  afterEach(() => {
    vi.useRealTimers()
    mocks.show.mockClear()
  })

  it('dedupes identical messages within two seconds and defaults to a four-second duration', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))

    toast('请先登录', 'info')
    toast('请先登录', 'info')
    expect(mocks.show).toHaveBeenCalledTimes(1)
    expect(mocks.show).toHaveBeenCalledWith(expect.objectContaining({ message: '请先登录', autoClose: 4000 }))

    vi.advanceTimersByTime(2001)
    toast('请先登录', 'info')
    expect(mocks.show).toHaveBeenCalledTimes(2)
  })
})
