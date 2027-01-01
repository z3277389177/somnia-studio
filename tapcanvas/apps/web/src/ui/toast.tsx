import React from 'react'
import { create } from 'zustand'
import { notifications } from '@mantine/notifications'
import { IconCopy } from '@tabler/icons-react'
import { maskTraceCode, splitTraceCode } from '../utils/traceCode'

type ToastType = 'info' | 'success' | 'error' | 'warning'
type ToastAction = { label: string; onClick: () => void }
type Toast = { id: string; message: string; type?: ToastType; ttl?: number }

type ToastState = {
  items: Toast[]
  push: (t: Omit<Toast, 'id'>) => void
  remove: (id: string) => void
}

const DEFAULT_TOAST_TTL_MS = 4000
const ACTION_TOAST_TTL_MS = 8000
const DEDUPE_WINDOW_MS = 2000
const recentToastAt = new Map<string, number>()

function isDuplicateToast(message: string): boolean {
  const now = Date.now()
  const last = recentToastAt.get(message)
  if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return true
  recentToastAt.set(message, now)
  if (recentToastAt.size > 100) {
    for (const [key, timestamp] of recentToastAt) {
      if (now - timestamp >= DEDUPE_WINDOW_MS) recentToastAt.delete(key)
    }
  }
  return false
}

export const useToastStore = create<ToastState>((set, get) => ({
  items: [],
  push: (t) => {
    const id = Math.random().toString(36).slice(2, 8)
    const item: Toast = { id, ...t }
    set((s) => ({ items: [...s.items, item] }))
    const ttl = t.ttl ?? DEFAULT_TOAST_TTL_MS
    window.setTimeout(() => get().remove(id), ttl)
  },
  remove: (id) => set((s) => ({ items: s.items.filter(i => i.id !== id) })),
}))

function copyTraceCode(traceCode: string): void {
  void navigator.clipboard.writeText(traceCode).then(
    () => toast('追踪码已复制', 'success'),
    () => toast('复制失败', 'error'),
  )
}

export function toast(message: string, type?: ToastType, action?: ToastAction) {
  if (isDuplicateToast(message)) return
  const color = type === 'error' ? 'red' : type === 'success' ? 'teal' : type === 'warning' ? 'yellow' : 'gray'
  const { text, code } = splitTraceCode(message)
  const displayMessage = code ? `${text}（追踪码：${maskTraceCode(code)}）` : message
  try {
    if (action) {
      const notificationId = `toast-${Math.random().toString(36).slice(2, 8)}`
      notifications.show({
        id: notificationId,
        message: React.createElement(
          'span',
          { className: 'tc-toast-with-action' },
          displayMessage,
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'tc-toast-action',
              onClick: () => {
                try {
                  notifications.hide(notificationId)
                } catch {
                  /* mantine not mounted */
                }
                action.onClick()
              },
              style: {
                marginLeft: 8,
                padding: '2px 8px',
                borderRadius: 4,
                border: '1px solid currentColor',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                fontSize: 12,
              },
            },
            action.label,
          ),
        ),
        color,
        autoClose: ACTION_TOAST_TTL_MS,
      })
      return
    }
    if (code) {
      notifications.show({
        message: React.createElement(
          'span',
          { className: 'tc-toast-with-trace' },
          displayMessage,
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'tc-toast-trace-copy',
              'aria-label': '复制追踪码',
              title: '复制追踪码',
              onClick: () => copyTraceCode(code),
              style: {
                marginLeft: 8,
                padding: '2px 6px',
                borderRadius: 4,
                border: '1px solid currentColor',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                verticalAlign: 'middle',
              },
            },
            React.createElement(IconCopy, { size: 12, stroke: 1.9, 'aria-hidden': true }),
          ),
        ),
        color,
        autoClose: ACTION_TOAST_TTL_MS,
      })
      return
    }
    notifications.show({ message, color, autoClose: DEFAULT_TOAST_TTL_MS })
  } catch {
    // fallback to local store host (no action support — drop button)
    useToastStore.getState().push({ message: action ? `${displayMessage} (${action.label})` : displayMessage, type })
  }
}

export function ToastHost({ className }: { className?: string }): JSX.Element {
  const items = useToastStore((s) => s.items)
  const hostClassName = ['tc-toast-host', className].filter(Boolean).join(' ')
  return (
    <div className={hostClassName} style={{ position: 'fixed', bottom: 16, right: 16, display: 'flex', flexDirection: 'column', gap: 8, zIndex: 12_000 }}>
      {items.map(i => (
        <div className="tc-toast-host__item" key={i.id} style={{
          padding: '8px 12px',
          borderRadius: 8,
          border: '1px solid rgba(127,127,127,.25)',
          background: i.type === 'error' ? 'rgba(239,68,68,.12)' : i.type === 'success' ? 'rgba(16,185,129,.12)' : 'rgba(122,129,140,.12)',
          color: 'inherit',
          boxShadow: '0 2px 8px rgba(0,0,0,.08)'
        }}>{i.message}</div>
      ))}
    </div>
  )
}
