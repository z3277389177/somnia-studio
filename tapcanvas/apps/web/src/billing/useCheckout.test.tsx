// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BillingOrder, Checkout, Product } from './billingApi'
import { useCheckout } from './useCheckout'

const pro: Product = {
  id: 'p2', sku: 'pack_pro', version: 1, name: '进阶积分包', kind: 'PACK',
  priceFen: 5000, baseCredits: 5000, bonusCredits: 500, validDays: 365, terms: '条款',
}

const pendingOrder: BillingOrder = {
  id: 'o1', orderNo: 'S1', productId: 'p2', name: '进阶积分包', amountFen: 5000, baseCredits: 5000, bonusCredits: 500,
  payState: 'PENDING', fulfillmentState: 'NONE', refundState: 'NONE',
  expiresAt: '2026-12-29T10:15:00.000Z', serverTime: '2026-12-29T10:00:00.000Z', actions: ['RESUME', 'VERIFY'],
}

function jsonResponse(body: unknown, ok = true): Promise<Response> {
  return Promise.resolve({ ok, json: async () => body } as Response)
}

async function flush(): Promise<void> {
  for (let index = 0; index < 6; index += 1) {
    await Promise.resolve()
  }
}

const originalFetch = globalThis.fetch

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-29T10:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
  globalThis.fetch = originalFetch
  cleanup()
})

describe('useCheckout', () => {
  it('never writes or creates orders when online payment is closed', async () => {
    const calls: string[] = []
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${(init?.method || 'GET').toUpperCase()} ${String(input)}`)
      return jsonResponse({})
    }) as typeof fetch

    const { result } = renderHook(() => useCheckout({ enabled: false, methods: [] }))
    expect(result.current.channels.map((item) => item.label)).toEqual(['支付宝', '微信支付'])
    expect(result.current.disabledReason).toBe('在线支付未开启')

    act(() => { result.current.openProduct(pro) })
    expect(result.current.canConfirm).toBe(false)
    await act(async () => { await result.current.confirm() })
    await act(async () => { result.current.setChannel('wxpay') })
    expect(result.current.channel).toBe('wxpay')
    expect(calls).toHaveLength(0)
    expect(result.current.order).toBeNull()
    expect(result.current.attempt).toBeNull()
  })

  it('polls at 2s, then 2.5s, drops to 5s on failure and stops after FULFILLED', async () => {
    const timestamps: number[] = []
    let orderReads = 0
    const created: BillingOrder = pendingOrder
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method || 'GET').toUpperCase()
      if (url.endsWith('/billing/csrf')) return jsonResponse({ token: 'csrf' })
      if (url.endsWith('/billing/orders') && method === 'POST') return jsonResponse(created, true)
      if (url.endsWith('/billing/orders/o1/payment-attempts')) {
        return jsonResponse({ available: true, mode: 'mapi', state: 'PRESENTED', qrcode: 'https://zpayz.cn/pay' } satisfies Checkout)
      }
      if (url.endsWith('/billing/orders/o1') && method === 'GET') {
        timestamps.push(Date.now())
        orderReads += 1
        if (orderReads === 3) return jsonResponse({ message: '网络抖动' }, false)
        if (orderReads >= 4) return jsonResponse({ ...created, payState: 'PAID', fulfillmentState: 'FULFILLED' })
        return jsonResponse(created)
      }
      return jsonResponse({})
    }) as typeof fetch

    const onFulfilled = vi.fn()
    const { result } = renderHook(() => useCheckout({ enabled: true, methods: ['alipay', 'wxpay'], onFulfilled }))
    act(() => { result.current.openProduct(pro) })
    await act(async () => { await result.current.confirm(); await flush() })

    expect(result.current.order?.id).toBe('o1')
    expect(result.current.attempt?.available).toBe(true)
    expect(timestamps).toHaveLength(0)

    await act(async () => { vi.advanceTimersByTime(1999); await flush() })
    expect(timestamps).toHaveLength(0)
    await act(async () => { vi.advanceTimersByTime(1); await flush() })
    expect(timestamps).toHaveLength(1)
    expect(timestamps[0] - Date.parse('2026-12-29T10:00:00.000Z')).toBe(2000)

    await act(async () => { vi.advanceTimersByTime(2499); await flush() })
    expect(timestamps).toHaveLength(1)
    await act(async () => { vi.advanceTimersByTime(1); await flush() })
    expect(timestamps).toHaveLength(2)
    expect(timestamps[1] - timestamps[0]).toBe(2500)

    // 第二次后正常间隔 2.5s 是第三次（失败），再退到 5s 才第四次（完成）。
    await act(async () => { vi.advanceTimersByTime(2500); await flush() })
    expect(timestamps).toHaveLength(3)
    await act(async () => { vi.advanceTimersByTime(4999); await flush() })
    expect(timestamps).toHaveLength(3)
    await act(async () => { vi.advanceTimersByTime(1); await flush() })
    expect(timestamps).toHaveLength(4)
    expect(timestamps[3] - timestamps[2]).toBe(5000)
    expect(result.current.phase).toBe('fulfilled')
    expect(onFulfilled).toHaveBeenCalledTimes(1)

    await act(async () => { vi.advanceTimersByTime(10_000); await flush() })
    expect(timestamps).toHaveLength(4)
  })
})
