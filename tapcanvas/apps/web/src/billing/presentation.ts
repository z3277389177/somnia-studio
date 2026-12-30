import type { BillingOrder, CreditExample, Product, ProductKind } from './billingApi'

const CYCLE_LABEL: Record<string, string> = { monthly: '月', quarterly: '季', annual: '年' }

export function productKind(p: Product): ProductKind {
  return p.kind === 'MEMBER' ? 'MEMBER' : 'PACK'
}

export function formatPriceFen(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`
}

export function cycleLabel(cycle?: string): string {
  return cycle ? CYCLE_LABEL[cycle] || cycle : ''
}

export function productPeriodLabel(p: Product): string {
  if (productKind(p) === 'MEMBER') {
    const cycle = cycleLabel(p.benefits?.billingCycle)
    const days = p.benefits?.durationDays ?? p.validDays
    return `${cycle ? `${cycle}会员` : '周期会员'}${days ? ` · ${days} 天` : ''}`
  }
  return p.validDays ? `有效期 ${p.validDays} 天` : '永久有效'
}

export function productBenefitLines(p: Product): string[] {
  if (productKind(p) === 'MEMBER') {
    const b = p.benefits || {}
    return [
      b.monthlyCredits ? `每期 ${b.monthlyCredits} 积分` : '',
      b.dailyGiftCredits ? `每日赠 ${b.dailyGiftCredits} 积分` : '',
      b.concurrencyLimit ? `并发 ${b.concurrencyLimit}` : '',
      b.capacityLabel || '',
    ].filter(Boolean)
  }
  return [
    `${p.baseCredits} 基础积分`,
    p.bonusCredits ? `赠 ${p.bonusCredits} 积分` : '',
  ].filter(Boolean)
}

export function groupProducts(products: readonly Product[]): { packs: Product[]; members: Product[] } {
  return {
    packs: products.filter(p => productKind(p) === 'PACK'),
    members: products.filter(p => productKind(p) === 'MEMBER'),
  }
}

/** 以服务端时钟为准，计算订单在快照时刻的剩余支付时间。 */
export function orderRemainingMs(order: Pick<BillingOrder, 'expiresAt' | 'serverTime'>): number {
  const expires = Date.parse(order.expiresAt)
  const server = Date.parse(order.serverTime)
  if (!Number.isFinite(expires) || !Number.isFinite(server)) return 0
  return Math.max(0, expires - server)
}

export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

const creditNumber = new Intl.NumberFormat('en-US')

export function formatCredits(value: number): string {
  return creditNumber.format(Math.max(0, Math.trunc(value)))
}

export function splitPriceFen(fen: number): { integer: string; fraction: string } {
  const [integer, fraction] = (Math.max(0, fen) / 100).toFixed(2).split('.')
  return { integer, fraction: `.${fraction}` }
}

/** 每百积分单价锚点：元价 × 100 ÷ 总积分；仅有赠送时加「约」。 */
export function creditUnitRateLabel(p: Product): string {
  if (productKind(p) !== 'PACK' || p.priceFen <= 0) return ''
  const total = p.baseCredits + p.bonusCredits
  if (!Number.isFinite(total) || total <= 0) return ''
  const per100 = (p.priceFen / 100) * 100 / total
  if (!Number.isFinite(per100) || per100 <= 0) return ''
  const label = `¥${per100.toFixed(2)} / 100 积分`
  return p.bonusCredits > 0 ? `约 ${label}` : label
}

export function memberCycleUnitLabel(cycle?: string): string {
  if (cycle === 'monthly') return '1 个月'
  if (cycle === 'quarterly') return '1 个季度'
  if (cycle === 'annual') return '1 年'
  return '1 个周期'
}

export function productOpeningPeriod(p: Product): string {
  if (productKind(p) !== 'MEMBER') return productPeriodLabel(p)
  return `单次开通 ${memberCycleUnitLabel(p.benefits?.billingCycle)}`
}

export function productPriceSuffix(p: Product): string {
  if (productKind(p) !== 'MEMBER') return ''
  const label = cycleLabel(p.benefits?.billingCycle)
  return label ? `/ ${label}` : ''
}

export type BenefitItem = { text: string; highlight?: boolean }

export function productCardBenefits(p: Product): BenefitItem[] {
  if (productKind(p) === 'MEMBER') {
    const b = p.benefits || {}
    const items: BenefitItem[] = []
    if (b.monthlyCredits) items.push({ text: `每期 ${formatCredits(b.monthlyCredits)} 积分` })
    if (b.dailyGiftCredits) items.push({ text: `每日赠送 ${formatCredits(b.dailyGiftCredits)} 积分` })
    const capacity = b.concurrencyLimit
      ? `${b.concurrencyLimit} 个任务并发${b.capacityLabel ? ` · ${b.capacityLabel}容量` : ''}`
      : b.capacityLabel ? `${b.capacityLabel}容量` : ''
    if (capacity) items.push({ text: capacity })
    return items.length ? items : productBenefitLines(p).map((text) => ({ text }))
  }
  const items: BenefitItem[] = []
  if (p.baseCredits > 0) items.push({ text: `${formatCredits(p.baseCredits)} 基础积分` })
  if (p.bonusCredits > 0) items.push({ text: `额外赠送 ${formatCredits(p.bonusCredits)} 积分`, highlight: true })
  const validDays = p.validDays ?? p.benefits?.validDays
  items.push({ text: validDays ? `有效期 ${validDays} 天` : '长期有效' })
  return items
}

export function productCheckoutSummary(p: Product): string {
  if (productKind(p) === 'MEMBER') {
    const b = p.benefits || {}
    return [
      memberCycleUnitLabel(b.billingCycle),
      b.monthlyCredits ? `每期 ${formatCredits(b.monthlyCredits)} 积分` : '',
      b.dailyGiftCredits ? `每日赠 ${formatCredits(b.dailyGiftCredits)} 积分` : '',
    ].filter(Boolean).join(' · ')
  }
  const total = p.baseCredits + p.bonusCredits
  const validDays = p.validDays ?? p.benefits?.validDays
  const amount = `${formatCredits(total)} 积分${p.bonusCredits > 0 ? `（含赠送 ${formatCredits(p.bonusCredits)} 积分）` : ''}`
  return `${amount}· ${validDays ? `${validDays} 天` : '长期有效'}`
}

export function isRecommendedProduct(p: Product): boolean {
  return productKind(p) === 'PACK' && p.sku === 'pack_pro'
}

/** planCode 形如 membership:<productId>:<orderId>，用于把当前会员对应到具体商品卡。 */
export function isCurrentMembershipProduct(
  p: Product,
  current: { planCode: string; planName: string } | null | undefined,
): boolean {
  if (!current || productKind(p) !== 'MEMBER') return false
  const [namespace, productId] = current.planCode.split(':')
  if (namespace === 'membership' && productId) return productId === p.id
  return current.planName === p.name
}

export function creditExampleText(example: CreditExample): string {
  const credits = Number.isFinite(example.credits) ? Math.max(0, Math.ceil(example.credits)) : 0
  return `${example.label} ≈ ${formatCredits(credits)} 积分`
}

/** 以生图单张积分估算商品可生成张数；会员按每期发放积分计。 */
export function productImageEstimate(p: Product, imageCredits?: number | null): number | null {
  if (!imageCredits || !Number.isFinite(imageCredits) || imageCredits <= 0) return null
  const credits = productKind(p) === 'MEMBER' ? (p.benefits?.monthlyCredits ?? 0) : p.baseCredits + p.bonusCredits
  if (!Number.isFinite(credits) || credits <= 0) return null
  const count = Math.floor(credits / imageCredits)
  return count > 0 ? count : null
}

export function formatMemberEndDate(value: string): string {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return value || '—'
  const date = new Date(timestamp)
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
}

export function formatMemberShortDate(value: string): string {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return value || '—'
  const date = new Date(timestamp)
  return `${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
}
