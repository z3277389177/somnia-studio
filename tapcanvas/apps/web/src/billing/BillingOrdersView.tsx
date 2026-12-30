import React from 'react'
import { Alert, Badge, Button, Group, Loader, Stack, Text } from '@mantine/core'
import QRCode from 'qrcode'
import { useAuth } from '../auth/store'
import {
  billingRequest,
  orderLabel,
  orderPayable,
  type BillingOrder,
  type BillingProducts,
  type Checkout,
} from './billingApi'
import {
  formatCountdown,
  formatPriceFen,
  orderRemainingMs,
} from './presentation'
import './billing.css'

type BillingOrdersViewProps = {
  returnOnly?: boolean
  onBalanceChanged?: () => void
  /** 订单空态按钮：由宿主弹窗先关闭自身再跳转 /pricing。 */
  onGoPricing?: () => void
}

const SETTLED_STATES = ['FULFILLED', 'REVERSED']

/** 我的订单：只保留订单列表、续付收银台、核实与退款，选购网格已收敛到 /pricing。 */
export function BillingOrdersView({ returnOnly = false, onBalanceChanged, onGoPricing }: BillingOrdersViewProps): JSX.Element {
  const user = useAuth(s => s.user)
  const [loading, setLoading] = React.useState(true)
  const [enabled, setEnabled] = React.useState(true)
  const [orders, setOrders] = React.useState<BillingOrder[]>([])
  const [selectedOrder, setSelectedOrder] = React.useState<BillingOrder | null>(null)
  const [checkout, setCheckout] = React.useState<Checkout | null>(null)
  const [qr, setQr] = React.useState('')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [refresh, setRefresh] = React.useState(0)
  const [deadline, setDeadline] = React.useState<number | null>(null)
  const [now, setNow] = React.useState(() => Date.now())
  const onBalanceChangedRef = React.useRef(onBalanceChanged)
  onBalanceChangedRef.current = onBalanceChanged

  const guest = !user || user.guest

  React.useEffect(() => {
    let active = true
    setLoading(true); setError(''); setSelectedOrder(null); setCheckout(null); setOrders([])
    if (guest) { setLoading(false); return }
    // 订单与支付开关分开加载：支付开关不可用时不隐藏已有订单。
    void billingRequest<{ items: BillingOrder[] }>('/orders').then((data) => {
      if (active) setOrders(data.items || [])
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : '加载订单失败')
    }).finally(() => {
      if (active) setLoading(false)
    })
    void billingRequest<BillingProducts>('/products').then((data) => {
      if (active) setEnabled(Boolean(data.enabled))
    }).catch(() => undefined)
    return () => { active = false }
  }, [guest, user?.sub, refresh])

  React.useEffect(() => {
    let active = true
    setQr('')
    if (!checkout?.qrcode) return
    void QRCode.toDataURL(checkout.qrcode, { width: 240, margin: 1 }).then((url) => { if (active) setQr(url) }).catch(() => undefined)
    return () => { active = false }
  }, [checkout?.qrcode])

  React.useEffect(() => {
    if (!selectedOrder) { setDeadline(null); return }
    setDeadline(Date.now() + orderRemainingMs(selectedOrder))
  }, [selectedOrder?.id, selectedOrder?.expiresAt, selectedOrder?.serverTime])

  const payable = Boolean(selectedOrder && orderPayable(selectedOrder) && !SETTLED_STATES.includes(selectedOrder.fulfillmentState))
  const remaining = deadline === null ? 0 : Math.max(0, deadline - now)
  const expired = payable && deadline !== null && remaining <= 0

  React.useEffect(() => {
    if (!payable) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [payable])

  React.useEffect(() => {
    const current = selectedOrder
    if (!current || SETTLED_STATES.includes(current.fulfillmentState) || current.payState === 'EXPIRED' || current.refundState !== 'NONE') return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      if (!active || document.hidden) return
      try {
        const next = await billingRequest<BillingOrder>(`/orders/${current.id}`)
        if (!active) return
        setSelectedOrder(next)
        setOrders((items) => items.map((item) => item.id === next.id ? next : item))
        setNow(Date.now())
        setDeadline(Date.now() + orderRemainingMs(next))
        if (next.fulfillmentState === 'FULFILLED') {
          setCheckout(null)
          window.dispatchEvent(new Event('somnia:credits-changed'))
          onBalanceChangedRef.current?.()
          return
        }
        if (next.payState === 'EXPIRED') { setCheckout(null); return }
        timer = setTimeout(poll, 2500)
      } catch {
        if (active) timer = setTimeout(poll, 5000)
      }
    }
    const onVisibility = () => { if (timer) clearTimeout(timer); if (!document.hidden) void poll() }
    timer = setTimeout(poll, 2000)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      active = false
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [selectedOrder?.id, selectedOrder?.fulfillmentState, selectedOrder?.payState, selectedOrder?.refundState])

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await work() } catch (reason: unknown) { setError(reason instanceof Error ? reason.message : '操作失败') } finally { setBusy(false) }
  }

  const submitForm = (next: Checkout) => {
    if (!(next.mode === 'submit' && next.fields && next.action && next.method === 'POST')) return
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = next.action
    for (const [name, value] of Object.entries(next.fields)) {
      const field = document.createElement('input')
      field.type = 'hidden'; field.name = name; field.value = value
      form.appendChild(field)
    }
    document.body.appendChild(form)
    form.submit()
    form.remove()
  }

  const requestAttempt = async (order: BillingOrder, mode?: 'mapi' | 'submit') => {
    const next = await billingRequest<Checkout>(`/orders/${order.id}/payment-attempts`, mode ? { mode } : {})
    setCheckout(next)
    submitForm(next)
  }

  const selectOrder = (order: BillingOrder) => run(async () => {
    setSelectedOrder(order)
    setCheckout(null)
    if (orderPayable(order) && !SETTLED_STATES.includes(order.fulfillmentState)) {
      setCheckout(await billingRequest<Checkout>(`/orders/${order.id}/checkout`))
    }
  })

  const verifyOrder = (order: BillingOrder) => run(async () => {
    await billingRequest(`/orders/${order.id}/verify`, {})
    const next = await billingRequest<BillingOrder>(`/orders/${order.id}`)
    setSelectedOrder(next)
    setOrders((items) => items.map((item) => item.id === next.id ? next : item))
  })

  const requestRefund = (order: BillingOrder) => {
    const reason = window.prompt('退款申请原因')
    if (!reason?.trim()) return
    void run(async () => {
      await billingRequest(`/orders/${order.id}/refund-requests`, { reason })
      const next = await billingRequest<BillingOrder>(`/orders/${order.id}`)
      setSelectedOrder(next)
      setOrders((items) => items.map((item) => item.id === next.id ? next : item))
    })
  }

  if (guest) {
    return <Stack><Text>请登录后查看本人订单。</Text><Button component="a" href="/">返回首页登录</Button></Stack>
  }

  const mobile = typeof navigator !== 'undefined' && /Mobile|Android|iPhone/i.test(navigator.userAgent)
  const showCheckout = Boolean(selectedOrder)
  const canAttempt = payable && !expired && enabled

  return (
    <div className="billing-view">
      {returnOnly && <Text className="billing-view__notice" fw={600}>正在恢复本人订单，请以订单状态为准。</Text>}
      {error ? <Alert color="red">{error}</Alert> : null}

      {showCheckout && selectedOrder ? (
        <section className="billing-checkout" aria-label="收银台">
          <div className="billing-checkout__head">
            <div className="billing-checkout__identity">
              <strong className="billing-checkout__name">{selectedOrder.name}</strong>
              <span className="billing-checkout__meta">订单 {selectedOrder.orderNo} · {formatPriceFen(selectedOrder.amountFen)}</span>
            </div>
            <Badge variant="light" color={selectedOrder.fulfillmentState === 'FULFILLED' ? 'green' : selectedOrder.payState === 'PAID' ? 'blue' : 'gray'}>
              {orderLabel(selectedOrder)}
            </Badge>
          </div>

          {payable && checkout?.available && !expired ? (
            <div className="billing-checkout__body">
              <div className="billing-checkout__qr">
                {qr ? <img src={qr} width={200} height={200} alt="本单支付二维码" /> : checkout.img ? <img src={checkout.img} width={200} alt="本单支付二维码" referrerPolicy="no-referrer" /> : <div className="billing-checkout__qr-empty"><Loader size="sm" /></div>}
              </div>
              <div className="billing-checkout__info">
                <Text className="billing-checkout__countdown">请在 {formatCountdown(remaining)} 内完成支付</Text>
                {mobile && checkout.payurl ? <Button component="a" href={checkout.payurl} rel="noreferrer">打开支付</Button> : null}
                {!mobile && checkout.payurl ? <Button component="a" href={checkout.payurl} target="_blank" rel="noreferrer" variant="light">打开支付页</Button> : null}
              </div>
            </div>
          ) : null}

          {expired ? <Text className="billing-checkout__expired">订单已过期</Text> : null}
          {checkout?.state === 'UNKNOWN' ? <Alert color="yellow">付款入口尚未确认，请先核实支付。</Alert> : null}

          {selectedOrder.payState !== 'PAID' && !SETTLED_STATES.includes(selectedOrder.fulfillmentState) && selectedOrder.refundState === 'NONE' ? (
            <Group gap="xs">
              {canAttempt && !checkout?.available ? (
                <>
                  <Button size="xs" loading={busy} disabled={busy} onClick={() => void run(() => requestAttempt(selectedOrder))}>获取支付码</Button>
                  <Button size="xs" variant="light" disabled={busy} onClick={() => void run(() => requestAttempt(selectedOrder, 'submit'))}>表单支付</Button>
                </>
              ) : null}
              <Button size="xs" variant="light" disabled={busy} onClick={() => void verifyOrder(selectedOrder)}>核实支付</Button>
              {!enabled ? <Text className="billing-pay-hint" size="sm" c="dimmed">在线支付未开启</Text> : null}
            </Group>
          ) : null}

          {selectedOrder.payState === 'PAID' && selectedOrder.refundState === 'NONE' ? (
            <Group gap="xs">
              <Button size="xs" variant="subtle" disabled={busy} onClick={() => requestRefund(selectedOrder)}>申请整单原路退款</Button>
            </Group>
          ) : null}
        </section>
      ) : null}

      <section className="billing-section" aria-label="我的订单">
        <Group justify="space-between" className="billing-group__head">
          <Text className="billing-group__title">我的订单</Text>
          <Button size="xs" variant="subtle" onClick={() => setRefresh((value) => value + 1)}>刷新</Button>
        </Group>
        {loading ? (
          <div className="billing-empty"><Loader size="sm" /></div>
        ) : !orders.length ? (
          <div className="billing-empty billing-empty--orders">
            <span>暂无订单</span>
            {onGoPricing ? (
              <Button size="xs" variant="light" onClick={onGoPricing}>去充值</Button>
            ) : null}
          </div>
        ) : (
          <div className="billing-order-list">
            {orders.map((order) => (
              <div className={`billing-order${selectedOrder?.id === order.id ? ' is-selected' : ''}`} key={order.id}>
                <div className="billing-order__main">
                  <strong className="billing-order__name">{order.name}</strong>
                  <span className="billing-order__meta">{formatPriceFen(order.amountFen)} · {order.orderNo} · {orderLabel(order)}</span>
                </div>
                <Button size="xs" variant={orderPayable(order) ? 'light' : 'subtle'} disabled={busy} onClick={() => void selectOrder(order)}>
                  {orderPayable(order) && !SETTLED_STATES.includes(order.fulfillmentState) ? '继续支付' : '查看'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
