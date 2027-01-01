import { API_BASE } from '../api/server'
import { appendTraceCode, readResponseTraceId } from '../utils/traceCode'

export type ProductKind = 'PACK' | 'MEMBER'
export type ProductBenefits = {
  billingCycle?: 'monthly' | 'quarterly' | 'annual'
  durationDays?: number
  monthlyCredits?: number
  dailyGiftCredits?: number
  concurrencyLimit?: number
  timezone?: string
  capacityLabel?: string
  validDays?: number
}
export type Product = {
  id: string
  sku: string
  version: number
  name: string
  kind?: ProductKind
  priceFen: number
  baseCredits: number
  bonusCredits: number
  terms: string
  validDays?: number
  benefits?: ProductBenefits
}
export type BillingProducts = { items: Product[]; methods: string[]; enabled: boolean; disabledReason?: string | null }
export type CreditExample = { key: 'chat' | 'image' | 'video_15s' | string; label: string; credits: number }
export type SitePlans = {
  products: Product[]
  methods: string[]
  channels: { alipay: boolean; wxpay: boolean }
  enabled: boolean
  disabledReason?: string | null
  examples: CreditExample[]
}
export type BillingOrder = { id: string; orderNo: string; productId?: string; name: string; amountFen: number; baseCredits: number; bonusCredits: number; payState: string; fulfillmentState: string; refundState: string; expiresAt: string; serverTime: string; actions: string[] }
export type Checkout = { available?: boolean; mode?: 'mapi' | 'submit'; state: string; attemptId?: string; qrcode?: string; img?: string; payurl?: string; action?: string; method?: 'POST'; fields?: Record<string, string>; expiresAt?: string }
export async function billingRequest<T>(path: string, body?: unknown, key: string = crypto.randomUUID()): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) {
    const csrf = await fetch(`${API_BASE}/billing/csrf`, { credentials: 'include', cache: 'no-store' })
    if (!csrf.ok) throw new Error('登录已失效，请重新登录')
    const data = await csrf.json() as { token: string }
    headers['X-CSRF-Token'] = data.token
    headers['Idempotency-Key'] = key
    headers['Content-Type'] = 'application/json'
  }
  const response = await fetch(`${API_BASE}/billing${path}`, { credentials: 'include', cache: 'no-store', method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const data = await response.json().catch(() => null) as (T & { message?: string; error?: string }) | null
  if (!response.ok) {
    const message = data?.message || data?.error || '订单请求失败'
    throw new Error(appendTraceCode(message, readResponseTraceId(response, data)))
  }
  return data as T
}
export async function fetchSitePlans(): Promise<SitePlans> {
  const response = await fetch(`${API_BASE}/site/plans`, { cache: 'no-store' })
  const data = await response.json() as Partial<SitePlans> & { message?: string; error?: string }
  if (!response.ok) {
    throw new Error(appendTraceCode(data.message || data.error || '加载在售方案失败', readResponseTraceId(response, data)))
  }
  return {
    products: Array.isArray(data.products) ? data.products : [],
    methods: Array.isArray(data.methods) ? data.methods : [],
    channels: data.channels && typeof data.channels === 'object'
      ? { alipay: Boolean(data.channels.alipay), wxpay: Boolean(data.channels.wxpay) }
      : { alipay: false, wxpay: false },
    enabled: Boolean(data.enabled),
    disabledReason: data.disabledReason ?? null,
    examples: Array.isArray(data.examples) ? data.examples : [],
  }
}
export function orderLabel(o: BillingOrder): string {
  if (o.refundState === 'REFUNDED') return '已退款'
  if (o.refundState === 'REQUESTED') return '退款申请中'
  if (o.refundState === 'REFUND_FAILED') return '退款未成功'
  if (['HELD', 'REFUND_SUBMITTING'].includes(o.refundState)) return '退款处理中'
  if (o.refundState === 'REFUND_UNKNOWN') return '退款核实中'
  if (o.fulfillmentState === 'FULFILLED') return '积分已到账'
  if (o.payState === 'PAID') return '已支付，到账处理中'
  if (o.payState === 'EXPIRED') return '已过期'
  return o.payState === 'PAYING' ? '支付中' : '待支付'
}
export function orderPayable(o: BillingOrder): boolean {
  return o.payState !== 'PAID' && o.payState !== 'EXPIRED' && o.refundState === 'NONE'
}
