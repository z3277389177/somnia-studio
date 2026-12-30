import type { AccountCenterTabKey } from './account/AccountCenterDialog'
import { openPricing } from '../utils/spaNavigate'

type AccountCenterRequestHandler = (tab: AccountCenterTabKey) => boolean
type PricingRequestHandler = () => boolean

const handlers = new Set<AccountCenterRequestHandler>()
const pricingHandlers = new Set<PricingRequestHandler>()

/** 账户菜单之外的入口（左侧栏「领积分」）请求打开个人中心，由第一个接手的已挂载账户菜单用自己的弹窗打开。 */
export function requestAccountCenter(tab: AccountCenterTabKey): void {
  for (const handler of handlers) {
    if (handler(tab)) return
  }
}

// 页面上可能同时挂着多份账户菜单（移动端顶栏与隐藏的悬浮账户区），接手的实例返回 true，其余实例不再响应。
export function onAccountCenterRequest(handler: AccountCenterRequestHandler): () => void {
  handlers.add(handler)
  return () => {
    handlers.delete(handler)
  }
}

/** 「去充值 / 去定价页」统一入口：优先交给已挂载的账户菜单（含画布保存保护），否则直接进入 /pricing。 */
export function requestPricing(): void {
  for (const handler of pricingHandlers) {
    if (handler()) return
  }
  openPricing()
}

export function onPricingRequest(handler: PricingRequestHandler): () => void {
  pricingHandlers.add(handler)
  return () => {
    pricingHandlers.delete(handler)
  }
}
