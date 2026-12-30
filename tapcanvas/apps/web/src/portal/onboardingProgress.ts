import { create } from 'zustand'

// 登录后的「启航进度」四步清单，只记在本地浏览器，不落库。
export const ONBOARDING_STEPS = [
  { key: 'first-chat', label: '首次对话' },
  { key: 'create-canvas', label: '创建画布' },
  { key: 'generate-image', label: '生成一张图' },
  { key: 'upload-asset', label: '上传资产' },
] as const

export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]['key']

export const ONBOARDING_STORAGE_KEY = 'somnia.onboarding.v1'

type StoredProgress = { done?: unknown; collapsed?: unknown; dismissed?: unknown }

type OnboardingState = Readonly<{
  done: readonly OnboardingStepKey[]
  collapsed: boolean
  dismissed: boolean
  mark: (key: OnboardingStepKey) => void
  setCollapsed: (collapsed: boolean) => void
  dismiss: () => void
}>

const STEP_KEYS: ReadonlySet<string> = new Set(ONBOARDING_STEPS.map((step) => step.key))

function readStoredProgress(): { done: OnboardingStepKey[]; collapsed: boolean; dismissed: boolean } {
  try {
    const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY)
    const parsed: StoredProgress | null = raw ? JSON.parse(raw) : null
    if (!parsed || typeof parsed !== 'object') return { done: [], collapsed: false, dismissed: false }
    return {
      done: Array.isArray(parsed.done) ? parsed.done.filter((key) => STEP_KEYS.has(key)) : [],
      collapsed: parsed.collapsed === true,
      dismissed: parsed.dismissed === true,
    }
  } catch {
    return { done: [], collapsed: false, dismissed: false }
  }
}

export const useOnboardingProgressStore = create<OnboardingState>((set, get) => {
  const persist = (): void => {
    const { done, collapsed, dismissed } = get()
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify({ done, collapsed, dismissed }))
    } catch {
      // 受限环境下无法持久化时仅保留内存状态
    }
  }
  return {
    ...readStoredProgress(),
    mark: (key) => {
      if (get().done.includes(key)) return
      set((state) => ({ done: [...state.done, key] }))
      persist()
    },
    setCollapsed: (collapsed) => {
      set({ collapsed })
      persist()
    },
    dismiss: () => {
      set({ dismissed: true })
      persist()
    },
  }
})

export function markOnboardingStep(key: OnboardingStepKey): void {
  useOnboardingProgressStore.getState().mark(key)
}
