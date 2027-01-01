import React from 'react'
import { appendTraceCode, traceIdFromError } from '../utils/traceCode'

export const PASSWORD_MIN_LENGTH = 6
export const PASSWORD_MAX_LENGTH = 128
export const EMAIL_CODE_LENGTH = 6
export const EMAIL_CODE_COOLDOWN_SECONDS = 60

export function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value))
}

export const LOGIN_CREDENTIALS_REQUIRED_MESSAGE = '请输入账号和密码'

/** 账号密码登录失败的提示：不透露参数校验细节，没有业务错误码的 400/401 一律按账号或密码错误展示。 */
export function getLoginErrorMessage(error: unknown): string {
  const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown }
  const credentialRejected = (status === 400 || status === 401) && !code
  if (!credentialRejected) return getErrorMessage(error, '登录失败，请稍后再试')
  // 保留统一文案的同时附上追踪码，便于用户在管理端一键还原本次登录失败
  return appendTraceCode('账号或密码错误', traceIdFromError(error))
}

/** 与服务端一致的密码长度约束；合法时返回空串。 */
export function passwordError(password: string): string {
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return `密码需为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 位`
  }
  return ''
}

/** 串行化一次表单提交：进行中时忽略重复触发，并暴露 loading 状态。 */
export function useAsyncAction(): [boolean, (action: () => Promise<void>) => void] {
  const [loading, setLoading] = React.useState(false)
  const submitting = React.useRef(false)
  const run = React.useCallback((action: () => Promise<void>): void => {
    if (submitting.current) return
    submitting.current = true
    setLoading(true)
    void action().finally(() => {
      submitting.current = false
      setLoading(false)
    })
  }, [])
  return [loading, run]
}
