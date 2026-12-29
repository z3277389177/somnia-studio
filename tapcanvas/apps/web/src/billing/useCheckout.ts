import React from 'react'
import QRCode from 'qrcode'
import {
  billingRequest,
  orderPayable,
  type BillingOrder,
  type Checkout,
  type Product,
} from './billingApi'
import { orderRemainingMs } from './presentation'

export type PaymentChannel = 'alipay' | 'wxpay'

export type CheckoutChannelOption = {
  value: PaymentChannel
  label: string
}

export type CheckoutPhase = 'confirm' | 'awaiting' | 'processing' | 'fulfilled' | 'expired' | 'pending' | 'refund'

export const METHOD_LABEL: Record<string, string> = { alipay: '支付宝', wxpay: '微信支付' }
export const SETTLED_FULFILLMENT_STATES = ['FULFILLED', 'REVERSED']

export function resolveCheckoutChannels(enabled: boolean, methods: readonly string[]): CheckoutChannelOption[] {
  const known = methods.filter((method): method is PaymentChannel => method === 'alipay' || method === 'wxpay')
  if (enabled) return known.map((value) => ({ value, label: METHOD_LABEL[value] }))
  const preview = known.length ? known : ['alipay', 'wxpay'] as PaymentChannel[]
  return preview.map((value) => ({ value, label: METHOD_LABEL[value] }))
}

export function checkoutDisabledReason(enabled: boolean, channels: readonly CheckoutChannelOption[]): string | null {
  if (!enabled) return '在线支付未开启'
  if (channels.length === 0) return '暂无可用支付方式'
  return null
}

export function isTerminalOrder(order: BillingOrder): boolean {
  return SETTLED_FULFILLMENT_STATES.includes(order.fulfillmentState)
    || order.payState === 'EXPIRED'
    || order.refundState !== 'NONE'
}

export function resolveCheckoutPhase(
  order: BillingOrder | null,
  attempt: Checkout | null,
  expired: boolean,
): CheckoutPhase {
  if (!order) return 'confirm'
  if (order.refundState !== 'NONE' || order.fulfillmentState === 'REVERSED') return 'refund'
  if (order.fulfillmentState === 'FULFILLED') return 'fulfilled'
  if (order.payState === 'PAID') return 'processing'
  if (order.payState === 'EXPIRED' || expired) return 'expired'
  if (attempt?.state === 'UNKNOWN') return 'pending'
  return 'awaiting'
}

function submitCheckoutForm(next: Checkout): void {
  if (!(next.mode === 'submit' && next.fields && next.action && next.method === 'POST')) return
  try {
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = next.action
    for (const [name, value] of Object.entries(next.fields)) {
      const field = document.createElement('input')
      field.type = 'hidden'
      field.name = name
      field.value = value
      form.appendChild(field)
    }
    document.body.appendChild(form)
    form.submit()
    form.remove()
  } catch {
    // 受限环境无法提交表单时保留支付链接入口
  }
}

type UseCheckoutOptions = {
  enabled: boolean
  methods: readonly string[]
  onFulfilled?: (order: BillingOrder, product: Product) => void
  onOrderChange?: (order: BillingOrder) => void
}

export type CheckoutController = {
  product: Product | null
  channel: PaymentChannel
  setChannel: (channel: PaymentChannel) => void
  channels: CheckoutChannelOption[]
  order: BillingOrder | null
  attempt: Checkout | null
  qrSrc: string
  busy: boolean
  verifying: boolean
  error: string
  notice: string
  remainingMs: number
  expired: boolean
  phase: CheckoutPhase
  disabledReason: string | null
  canConfirm: boolean
  openProduct: (product: Product) => void
  close: () => void
  confirm: () => Promise<void>
  requestAttempt: (mode?: 'mapi' | 'submit') => Promise<void>
  verify: () => Promise<void>
}

/** 定价页确认收银台：未开启支付时保持零写入，开启后走幂等建单、扫码/跳转与 2s→2.5s→5s 核实。 */
export function useCheckout({ enabled, methods, onFulfilled, onOrderChange }: UseCheckoutOptions): CheckoutController {
  const [product, setProduct] = React.useState<Product | null>(null)
  const channels = React.useMemo(() => resolveCheckoutChannels(enabled, methods), [enabled, methods])
  const [channel, setChannelState] = React.useState<PaymentChannel>('alipay')
  const [order, setOrder] = React.useState<BillingOrder | null>(null)
  const [attempt, setAttempt] = React.useState<Checkout | null>(null)
  const [qrSrc, setQrSrc] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [verifying, setVerifying] = React.useState(false)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [deadline, setDeadline] = React.useState<number | null>(null)
  const [now, setNow] = React.useState(() => Date.now())
  const generationRef = React.useRef(0)
  const confirmingRef = React.useRef(false)
  const createKeyRef = React.useRef<{ productId: string; version: number; type: PaymentChannel; key: string } | null>(null)
  const onFulfilledRef = React.useRef(onFulfilled)
  const onOrderChangeRef = React.useRef(onOrderChange)
  const fulfilledOrderRef = React.useRef<string | null>(null)
  onFulfilledRef.current = onFulfilled
  onOrderChangeRef.current = onOrderChange

  // enabled 切换（例如后台补录支付密钥后重新拉取商品）时，未开启态只保留预览选择。
  React.useEffect(() => {
    setChannelState((current) => {
      if (channels.some((item) => item.value === current)) return current
      return channels[0]?.value ?? 'alipay'
    })
  }, [channels])

  const setChannel = React.useCallback((next: PaymentChannel) => {
    setChannelState(next)
  }, [])

  const openProduct = React.useCallback((next: Product) => {
    generationRef.current += 1
    confirmingRef.current = false
    createKeyRef.current = null
    fulfilledOrderRef.current = null
    setProduct(next)
    setOrder(null)
    setAttempt(null)
    setQrSrc('')
    setError('')
    setNotice('')
    setDeadline(null)
    setNow(Date.now())
    setBusy(false)
    setVerifying(false)
    setChannelState((current) => {
      if (channels.some((item) => item.value === current)) return current
      return channels[0]?.value ?? 'alipay'
    })
  }, [channels])

  const close = React.useCallback(() => {
    generationRef.current += 1
    confirmingRef.current = false
    createKeyRef.current = null
    setProduct(null)
    setOrder(null)
    setAttempt(null)
    setQrSrc('')
    setError('')
    setNotice('')
    setDeadline(null)
    setBusy(false)
    setVerifying(false)
  }, [])

  React.useEffect(() => {
    let active = true
    setQrSrc('')
    const content = attempt?.qrcode
    if (!content) return
    void QRCode.toDataURL(content, { width: 340, margin: 1 }).then((url) => {
      if (active) setQrSrc(url)
    }).catch(() => undefined)
    return () => { active = false }
  }, [attempt?.qrcode])

  React.useEffect(() => {
    if (!order) return
    if (isTerminalOrder(order)) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [order?.id, order?.payState, order?.fulfillmentState, order?.refundState])

  const remainingMs = deadline === null ? 0 : Math.max(0, deadline - now)
  const expired = Boolean(order && orderPayable(order) && deadline !== null && remainingMs <= 0)
  const phase = resolveCheckoutPhase(order, attempt, expired)
  const disabledReason = checkoutDisabledReason(enabled, channels)
  const canConfirm = Boolean(product && enabled && channels.length > 0 && !busy)

  // 到账回执：只在服务端确认 FULFILLED 后触发账户刷新事件。
  React.useEffect(() => {
    if (!order || order.fulfillmentState !== 'FULFILLED' || fulfilledOrderRef.current === order.id) return
    fulfilledOrderRef.current = order.id
    window.dispatchEvent(new Event('somnia:credits-changed'))
    if (product) onFulfilledRef.current?.(order, product)
  }, [order?.id, order?.fulfillmentState, product])

  const applyOrderSnapshot = React.useCallback((next: BillingOrder) => {
    setOrder(next)
    setDeadline(Date.now() + orderRemainingMs(next))
    setNow(Date.now())
    onOrderChangeRef.current?.(next)
  }, [])

  const createAttempt = React.useCallback(async (target: BillingOrder, generation: number, mode?: 'mapi' | 'submit') => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next = await billingRequest<Checkout>(
        `/orders/${target.id}/payment-attempts`,
        mode ? { mode } : {},
      )
      if (generation !== generationRef.current) return
      setAttempt(next)
      submitCheckoutForm(next)
    } catch (reason: unknown) {
      if (generation !== generationRef.current) return
      setError(reason instanceof Error ? reason.message : '获取支付方式失败')
    } finally {
      if (generation === generationRef.current) setBusy(false)
    }
  }, [])

  const requestAttempt = React.useCallback(async (mode?: 'mapi' | 'submit') => {
    if (!enabled || !order || !orderPayable(order) || expired) return
    await createAttempt(order, generationRef.current, mode)
  }, [createAttempt, enabled, expired, order])

  const confirm = React.useCallback(async () => {
    if (!product || !enabled || channels.length === 0 || busy || confirmingRef.current) return
    if (!channels.some((item) => item.value === channel)) return
    const generation = generationRef.current
    if (order && orderPayable(order)) {
      if (!attempt?.available) {
        confirmingRef.current = true
        setBusy(true)
        try { await createAttempt(order, generation) } finally {
          confirmingRef.current = false
          if (generation === generationRef.current) setBusy(false)
        }
      }
      return
    }
    confirmingRef.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (
        !createKeyRef.current
        || createKeyRef.current.productId !== product.id
        || createKeyRef.current.version !== product.version
        || createKeyRef.current.type !== channel
      ) {
        createKeyRef.current = {
          productId: product.id,
          version: product.version,
          type: channel,
          key: crypto.randomUUID(),
        }
      }
      const created = await billingRequest<BillingOrder>(
        '/orders',
        { productId: product.id, version: product.version, type: channel },
        createKeyRef.current.key,
      )
      if (generation !== generationRef.current) return
      createKeyRef.current = null
      applyOrderSnapshot(created)
      await createAttempt(created, generation)
    } catch (reason: unknown) {
      if (generation !== generationRef.current) return
      setError(reason instanceof Error ? reason.message : '创建订单失败')
    } finally {
      confirmingRef.current = false
      if (generation === generationRef.current) setBusy(false)
    }
  }, [applyOrderSnapshot, attempt?.available, busy, channel, channels, createAttempt, enabled, order, product])

  const verify = React.useCallback(async () => {
    if (!order || verifying) return
    const generation = generationRef.current
    setVerifying(true)
    setError('')
    setNotice('')
    try {
      await billingRequest(`/orders/${order.id}/verify`, {})
      const next = await billingRequest<BillingOrder>(`/orders/${order.id}`)
      if (generation !== generationRef.current) return
      applyOrderSnapshot(next)
      if (SETTLED_FULFILLMENT_STATES.includes(next.fulfillmentState) || next.payState === 'EXPIRED') {
        setAttempt(null)
      } else if (next.payState !== 'PAID') {
        setNotice('尚未确认付款结果，请勿重复支付。')
      }
    } catch (reason: unknown) {
      if (generation !== generationRef.current) return
      setError(reason instanceof Error ? reason.message : '核实支付失败')
    } finally {
      if (generation === generationRef.current) setVerifying(false)
    }
  }, [applyOrderSnapshot, order, verifying])

  // 2 秒 → 2.5 秒 → 失败退至 5 秒；后台暂停，回到前台立即核实。
  React.useEffect(() => {
    if (!product || !order || isTerminalOrder(order)) return
    let active = true
    let timer: number | undefined
    const schedule = (delay: number) => {
      if (!active) return
      timer = window.setTimeout(() => { void poll() }, delay)
    }
    const poll = async () => {
      if (!active || document.hidden) return
      try {
        const next = await billingRequest<BillingOrder>(`/orders/${order.id}`)
        if (!active) return
        applyOrderSnapshot(next)
        if (isTerminalOrder(next)) return
        schedule(2500)
      } catch {
        if (!active) return
        schedule(5000)
      }
    }
    const onVisibility = () => {
      if (timer) window.clearTimeout(timer)
      timer = undefined
      if (document.hidden) return
      void poll()
    }
    schedule(2000)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      active = false
      if (timer) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [applyOrderSnapshot, order?.id, order?.fulfillmentState, order?.payState, order?.refundState, product?.id])

  return {
    product,
    channel,
    setChannel,
    channels,
    order,
    attempt,
    qrSrc,
    busy,
    verifying,
    error,
    notice,
    remainingMs,
    expired,
    phase,
    disabledReason,
    canConfirm,
    openProduct,
    close,
    confirm,
    requestAttempt,
    verify,
  }
}
