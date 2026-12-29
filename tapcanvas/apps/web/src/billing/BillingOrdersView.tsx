import React from 'react'
import { Alert, Badge, Button, Group, Loader, Paper, SegmentedControl, Stack, Text } from '@mantine/core'
import { IconCrown, IconShoppingBag } from '@tabler/icons-react'
import QRCode from 'qrcode'
import { useAuth } from '../auth/store'
import {
  billingRequest,
  orderLabel,
  orderPayable,
  type BillingOrder,
  type BillingProducts,
  type Checkout,
  type Product,
} from './billingApi'
import {
  formatCountdown,
  formatPriceFen,
  groupProducts,
  orderRemainingMs,
  productBenefitLines,
  productKind,
  productPeriodLabel,
} from './presentation'
import './billing.css'

const METHOD_LABEL: Record<string, string> = { alipay: '支付宝', wxpay: '微信支付' }
const SETTLED_STATES = ['FULFILLED', 'REVERSED']

type BillingOrdersViewProps = {
  returnOnly?: boolean
  onBalanceChanged?: () => void
}

function ProductCard({ product, selected, onSelect }: { product: Product; selected: boolean; onSelect: () => void }): JSX.Element {
  const benefits = productBenefitLines(product)
  return (
    <button
      type="button"
      className={`billing-product${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <div className="billing-product__head">
        <strong className="billing-product__name">{product.name}</strong>
        {productKind(product) === 'MEMBER' ? <IconCrown className="billing-product__icon" size={15} /> : <IconShoppingBag className="billing-product__icon" size={15} />}
      </div>
      <div className="billing-product__price">{formatPriceFen(product.priceFen)}</div>
      <div className="billing-product__meta">{productPeriodLabel(product)}</div>
      <ul className="billing-product__benefits">
        {benefits.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </button>
  )
}

export function BillingOrdersView({ returnOnly = false, onBalanceChanged }: BillingOrdersViewProps): JSX.Element {
  const user = useAuth(s => s.user)
  const [loading, setLoading] = React.useState(true)
  const [products, setProducts] = React.useState<Product[]>([])
  const [methods, setMethods] = React.useState<string[]>([])
  const [enabled, setEnabled] = React.useState(false)
  const [orders, setOrders] = React.useState<BillingOrder[]>([])
  const [selectedProductId, setSelectedProductId] = React.useState<string | null>(null)
  const [selectedOrder, setSelectedOrder] = React.useState<BillingOrder | null>(null)
  const [type, setType] = React.useState('alipay')
  const [checkout, setCheckout] = React.useState<Checkout | null>(null)
  const [qr, setQr] = React.useState('')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [refresh, setRefresh] = React.useState(0)
  const [deadline, setDeadline] = React.useState<number | null>(null)
  const [now, setNow] = React.useState(() => Date.now())
  const createKey = React.useRef<{ product: string; type: string; key: string } | null>(null)
  const onBalanceChangedRef = React.useRef(onBalanceChanged)
  onBalanceChangedRef.current = onBalanceChanged

  const guest = !user || user.guest

  React.useEffect(() => {
    let active = true
    setLoading(true); setError(''); setSelectedOrder(null); setCheckout(null); setOrders([]); setSelectedProductId(null); createKey.current = null
    if (guest) { setLoading(false); return }
    void Promise.all([
      billingRequest<BillingProducts>('/products'),
      billingRequest<{ items: BillingOrder[] }>('/orders'),
    ]).then(([p, o]) => {
      if (!active) return
      setProducts(p.items || [])
      setMethods(p.methods || [])
      setEnabled(Boolean(p.enabled))
      setOrders(o.items || [])
      setSelectedProductId(p.items?.[0]?.id ?? null)
      if (p.methods?.length) setType(p.methods[0])
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : '加载失败')
    }).finally(() => {
      if (active) setLoading(false)
    })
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
    if (!current || SETTLED_STATES.includes(current.fulfillmentState) || current.payState === 'EXPIRED') return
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

  const payProduct = (product: Product, mode?: 'mapi' | 'submit') => run(async () => {
    if (!createKey.current || createKey.current.product !== product.id || createKey.current.type !== type) {
      createKey.current = { product: product.id, type, key: crypto.randomUUID() }
    }
    const created = await billingRequest<BillingOrder>('/orders', { productId: product.id, version: product.version, type }, createKey.current.key)
    createKey.current = null
    setSelectedOrder(created)
    setOrders((items) => [created, ...items.filter((item) => item.id !== created.id)])
    setCheckout(null)
    await requestAttempt(created, mode)
  })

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
  const { packs, members } = groupProducts(products)
  const selectedProduct = products.find((product) => product.id === selectedProductId) ?? null
  const hasProducts = products.length > 0
  const onlineOpen = enabled && hasProducts
  const methodOptions = (methods.length ? methods : ['alipay', 'wxpay']).map((value) => ({ value, label: METHOD_LABEL[value] || value }))
  const showCheckout = Boolean(selectedOrder)

  return (
    <div className="billing-view">
      {returnOnly && <Text className="billing-view__notice" fw={600}>正在恢复本人订单，请以订单状态为准。</Text>}
      {error ? <Alert color="red">{error}</Alert> : null}

      {!returnOnly ? (
        <section className="billing-section" aria-label="充值套餐">
          {loading ? (
            <div className="billing-empty"><Loader size="sm" /></div>
          ) : !hasProducts ? (
            <div className="billing-empty">在线充值暂未开放</div>
          ) : (
            <>
              {packs.length > 0 ? (
                <div className="billing-group">
                  <Text className="billing-group__title">积分包</Text>
                  <div className="billing-product-grid">
                    {packs.map((product) => (
                      <ProductCard key={product.id} product={product} selected={product.id === selectedProductId} onSelect={() => setSelectedProductId(product.id)} />
                    ))}
                  </div>
                </div>
              ) : null}
              {members.length > 0 ? (
                <div className="billing-group">
                  <Text className="billing-group__title">周期会员</Text>
                  <div className="billing-product-grid">
                    {members.map((product) => (
                      <ProductCard key={product.id} product={product} selected={product.id === selectedProductId} onSelect={() => setSelectedProductId(product.id)} />
                    ))}
                  </div>
                </div>
              ) : null}
              <SegmentedControl
                className="billing-method"
                aria-label="支付方式"
                size="xs"
                value={type}
                disabled={!onlineOpen}
                onChange={(value) => setType(value)}
                data={methodOptions}
              />
              <Group className="billing-pay-actions" gap="xs">
                <Button
                  loading={busy}
                  disabled={!selectedProduct || !onlineOpen}
                  onClick={() => { if (selectedProduct) void payProduct(selectedProduct) }}
                >
                  {selectedProduct ? `支付 ${formatPriceFen(selectedProduct.priceFen)}` : '立即支付'}
                </Button>
                <Button
                  variant="light"
                  disabled={!selectedProduct || !onlineOpen || busy}
                  onClick={() => { if (selectedProduct) void payProduct(selectedProduct, 'submit') }}
                >
                  表单支付
                </Button>
                {!onlineOpen ? <Text className="billing-pay-hint" size="sm" c="dimmed">在线支付未开启</Text> : null}
              </Group>
            </>
          )}
        </section>
      ) : null}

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
                {payable ? <Text className="billing-checkout__countdown">请在 {formatCountdown(remaining)} 内完成支付</Text> : null}
                {mobile && checkout.payurl ? <Button component="a" href={checkout.payurl} rel="noreferrer">打开支付</Button> : null}
                {!mobile && checkout.payurl ? <Button component="a" href={checkout.payurl} target="_blank" rel="noreferrer" variant="light">打开支付页</Button> : null}
              </div>
            </div>
          ) : null}

          {expired ? <Text className="billing-checkout__expired">订单已过期</Text> : null}
          {checkout?.state === 'UNKNOWN' ? <Alert color="yellow">付款入口尚未确认，请先核实支付。</Alert> : null}

          {selectedOrder.payState !== 'PAID' && !SETTLED_STATES.includes(selectedOrder.fulfillmentState) ? (
            <Group gap="xs">
              {!checkout?.available && !expired ? (
                <>
                  <Button size="xs" loading={busy} disabled={busy} onClick={() => void run(() => requestAttempt(selectedOrder))}>获取支付码</Button>
                  <Button size="xs" variant="light" disabled={busy} onClick={() => void run(() => requestAttempt(selectedOrder, 'submit'))}>表单支付</Button>
                </>
              ) : null}
              <Button size="xs" variant="light" disabled={busy} onClick={() => void verifyOrder(selectedOrder)}>核实支付</Button>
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
          <div className="billing-empty">暂无订单</div>
        ) : (
          <div className="billing-order-list">
            {orders.map((order) => (
              <div className={`billing-order${selectedOrder?.id === order.id ? ' is-selected' : ''}`} key={order.id}>
                <div className="billing-order__main">
                  <strong className="billing-order__name">{order.name}</strong>
                  <span className="billing-order__meta">{formatPriceFen(order.amountFen)} · {orderLabel(order)}</span>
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
