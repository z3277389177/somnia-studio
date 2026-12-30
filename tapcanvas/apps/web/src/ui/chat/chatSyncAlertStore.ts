import { create } from 'zustand'

export type ChatExecutionSyncAlert = {
  message: string
  detail?: string
  requestId?: string
  retry?: () => void | Promise<void>
}

type ChatSyncAlertState = {
  executionSync: ChatExecutionSyncAlert | null
  reportExecutionSync: (alert: ChatExecutionSyncAlert) => void
  clearExecutionSync: () => void
}

/**
 * Canvas execution-status sync failures are surface-owned diagnostics.
 * They are rendered as one restrained alert inside the chat panel instead of
 * a global top-right toast that duplicates the chat's own status copy.
 */
export const useChatSyncAlertStore = create<ChatSyncAlertState>((set) => ({
  executionSync: null,
  reportExecutionSync: (alert) => set({ executionSync: alert }),
  clearExecutionSync: () => set((state) => (state.executionSync === null ? state : { executionSync: null })),
}))
