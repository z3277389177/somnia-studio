import { describe, expect, it } from 'vitest'
import { orderPayable, type Product } from './billingApi'
import {
  creditExampleText,
  creditUnitRateLabel,
  formatCountdown,
  formatCredits,
  formatMemberEndDate,
  formatMemberShortDate,
  groupProducts,
  isCurrentMembershipProduct,
  isRecommendedProduct,
  orderRemainingMs,
  productBenefitLines,
  productCardBenefits,
  productCheckoutSummary,
  productImageEstimate,
  productOpeningPeriod,
  productPeriodLabel,
  productPriceSuffix,
  splitPriceFen,
} from './presentation'

const pack: Product = {
  id: 'p1', sku: 'pack_basic', version: 1, name: '基础积分包', kind: 'PACK',
  priceFen: 1000, baseCredits: 1000, bonusCredits: 100, validDays: 365, terms: '',
}
const member: Product = {
  id: 'm1', sku: 'member_monthly', version: 1, name: '月度会员', kind: 'MEMBER',
  priceFen: 2900, baseCredits: 0, bonusCredits: 0, terms: '',
  benefits: { billingCycle: 'monthly', durationDays: 30, monthlyCredits: 1200, dailyGiftCredits: 10, concurrencyLimit: 2, capacityLabel: '标准' },
}

describe('billing presentation', () => {
  it('groups packs and members separately', () => {
    expect(groupProducts([pack, member])).toEqual({ packs: [pack], members: [member] })
  })

  it('describes pack and member benefits from the product snapshot', () => {
    expect(productPeriodLabel(pack)).toBe('有效期 365 天')
    expect(productBenefitLines(pack)).toEqual(['1000 基础积分', '赠 100 积分'])
    expect(productPeriodLabel(member)).toBe('月会员 · 30 天')
    expect(productBenefitLines(member)).toEqual(['每期 1200 积分', '每日赠 10 积分', '并发 2', '标准'])
  })

  it('formats remaining payment time from server clock', () => {
    const remaining = orderRemainingMs({ expiresAt: '2026-12-28T10:15:00.000Z', serverTime: '2026-12-28T10:00:00.000Z' })
    expect(remaining).toBe(15 * 60 * 1000)
    expect(formatCountdown(remaining)).toBe('15:00')
    expect(formatCountdown(59000)).toBe('00:59')
    expect(formatCountdown(0)).toBe('00:00')
  })

  it('only treats unpaid non-expired orders as payable', () => {
    const base = {
      id: 'o1', orderNo: 'S1', name: '基础积分包', amountFen: 1000, baseCredits: 1000, bonusCredits: 0,
      fulfillmentState: 'NONE', refundState: 'NONE', expiresAt: '', serverTime: '', actions: [],
    }
    expect(orderPayable({ ...base, payState: 'PENDING' })).toBe(true)
    expect(orderPayable({ ...base, payState: 'PAYING' })).toBe(true)
    expect(orderPayable({ ...base, payState: 'PAID' })).toBe(false)
    expect(orderPayable({ ...base, payState: 'EXPIRED' })).toBe(false)
    expect(orderPayable({ ...base, payState: 'PENDING', refundState: 'REQUESTED' })).toBe(false)
  })
})

describe('pricing page presentation', () => {
  it('formats credits and splits price for the 48px card display', () => {
    expect(formatCredits(5500)).toBe('5,500')
    expect(splitPriceFen(5000)).toEqual({ integer: '50', fraction: '.00' })
  })

  it('anchors every 100 credits and marks estimated rates when bonus credits exist', () => {
    expect(creditUnitRateLabel({ ...pack, bonusCredits: 0 })).toBe('¥1.00 / 100 积分')
    expect(creditUnitRateLabel(pack)).toBe('约 ¥0.91 / 100 积分')
    const pro: Product = { ...pack, id: 'p2', sku: 'pack_pro', priceFen: 5000, baseCredits: 5000, bonusCredits: 500 }
    expect(creditUnitRateLabel(pro)).toBe('约 ¥0.91 / 100 积分')
    expect(creditUnitRateLabel(member)).toBe('')
    expect(creditUnitRateLabel({ ...pack, baseCredits: 0, bonusCredits: 0 })).toBe('')
  })

  it('describes member opening periods and price suffixes', () => {
    expect(productOpeningPeriod(member)).toBe('单次开通 1 个月')
    expect(productPriceSuffix(member)).toBe('/ 月')
    expect(productOpeningPeriod(pack)).toBe('有效期 365 天')
    expect(productPriceSuffix(pack)).toBe('')
  })

  it('builds benefit lines and checkout composition from product snapshots', () => {
    const pro: Product = { ...pack, sku: 'pack_pro', priceFen: 5000, baseCredits: 5000, bonusCredits: 500 }
    expect(productCardBenefits(pack)).toEqual([
      { text: '1,000 基础积分' },
      { text: '额外赠送 100 积分', highlight: true },
      { text: '有效期 365 天' },
    ])
    expect(productCardBenefits(pro)).toEqual([
      { text: '5,000 基础积分' },
      { text: '额外赠送 500 积分', highlight: true },
      { text: '有效期 365 天' },
    ])
    expect(productCardBenefits(member)).toEqual([
      { text: '每期 1,200 积分' },
      { text: '每日赠送 10 积分' },
      { text: '2 个任务并发 · 标准容量' },
    ])
    expect(productCheckoutSummary(pro)).toBe('5,500 积分（含赠送 500 积分）· 365 天')
    expect(productCheckoutSummary(member)).toBe('1 个月 · 每期 1,200 积分 · 每日赠 10 积分')
  })

  it('marks only pack_pro as recommended and matches current membership by product id', () => {
    const pro: Product = { ...pack, sku: 'pack_pro' }
    expect(isRecommendedProduct(pro)).toBe(true)
    expect(isRecommendedProduct(pack)).toBe(false)
    expect(isRecommendedProduct(member)).toBe(false)
    expect(isCurrentMembershipProduct(member, { planCode: 'membership:m1:o1', planName: '月度会员' })).toBe(true)
    expect(isCurrentMembershipProduct(member, { planCode: 'membership:other:o1', planName: '月度会员' })).toBe(false)
    expect(isCurrentMembershipProduct(pack, { planCode: 'membership:p1:o1', planName: '基础积分包' })).toBe(false)
  })

  it('formats membership end dates', () => {
    expect(formatMemberEndDate('2027-01-29T08:00:00.000Z')).toMatch(/2027\.0[12]\.\d{2}/)
    expect(formatMemberShortDate('2027-01-29T08:00:00.000Z')).toMatch(/0[12]\.\d{2}/)
    expect(formatMemberEndDate('bad')).toBe('bad')
  })

  it('formats credit consumption examples and image estimates per product', () => {
    expect(creditExampleText({ key: 'image', label: '1 张图', credits: 30 })).toBe('1 张图 ≈ 30 积分')
    expect(creditExampleText({ key: 'video_15s', label: '15s 视频', credits: 150 })).toBe('15s 视频 ≈ 150 积分')
    expect(productImageEstimate(pack, 30)).toBe(36)
    expect(productImageEstimate(member, 30)).toBe(40)
    expect(productImageEstimate(pack, null)).toBeNull()
    expect(productImageEstimate(pack, 0)).toBeNull()
    expect(productImageEstimate({ ...pack, baseCredits: 10, bonusCredits: 0 }, 30)).toBeNull()
  })
})
