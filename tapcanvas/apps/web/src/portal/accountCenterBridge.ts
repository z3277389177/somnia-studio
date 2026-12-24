import type { AccountCenterTabKey } from './account/AccountCenterDialog'

type AccountCenterRequestHandler = (tab: AccountCenterTabKey) => boolean

const handlers = new Set<AccountCenterRequestHandler>()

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
