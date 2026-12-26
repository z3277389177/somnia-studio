import { create } from 'zustand'
import type { HomeChatSessionSummaryDto } from '../api/server'
import { spaNavigate } from '../utils/spaNavigate'

export type HomeComposerSeed = Readonly<{ prompt: string; referenceUrls: readonly string[] }>

// 首页挂载后登记的入口：侧栏发出的打开、新建与删除都交给它处理，避免同路由内再走一次地址跳转。
type HomeComposerBridge = Readonly<{
  open: (sessionKey: string) => void
  reset: (seed?: HomeComposerSeed) => void
  onDeleted: (sessionKey: string) => void
}>

type HomeSessionsState = Readonly<{
  items: HomeChatSessionSummaryDto[]
  loading: boolean
  // 首次拉取结束前不显示「暂无对话」，避免先闪一下空状态。
  ready: boolean
  error: string
  activeKey: string | null
  busy: boolean
  revision: number
}>

export const useHomeSessionsStore = create<HomeSessionsState>(() => ({
  items: [],
  loading: false,
  ready: false,
  error: '',
  activeKey: null,
  busy: false,
  revision: 0,
}))

let bridge: HomeComposerBridge | null = null
let pendingSeed: HomeComposerSeed | null = null

export function registerHomeComposer(next: HomeComposerBridge | null): void {
  bridge = next
}

// 首页每完成一次会落库的回合就递增 revision，侧栏据此重新拉取列表。
export function touchHomeSessions(): void {
  useHomeSessionsStore.setState((state) => ({ revision: state.revision + 1 }))
}

export function homeSessionDeleted(sessionKey: string): void {
  bridge?.onDeleted(sessionKey)
}

export function openHomeConversation(sessionKey: string): void {
  if (bridge) {
    bridge.open(sessionKey)
    return
  }
  spaNavigate(`/home?conversation=${encodeURIComponent(sessionKey)}`)
}

export function startHomeConversation(seed?: HomeComposerSeed): void {
  if (bridge) {
    bridge.reset(seed)
    return
  }
  pendingSeed = seed ?? null
  spaNavigate('/home')
}

export function peekHomeComposerSeed(): HomeComposerSeed | null {
  return pendingSeed
}

export function clearHomeComposerSeed(): void {
  pendingSeed = null
}
