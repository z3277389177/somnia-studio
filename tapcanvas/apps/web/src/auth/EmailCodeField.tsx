import React from 'react'
import { Button, TextInput } from '@mantine/core'
import { requestEmailCode, type EmailCodePurpose } from '../api/server'
import { EMAIL_CODE_COOLDOWN_SECONDS, EMAIL_CODE_LENGTH } from './authForm'

export interface EmailCodeFieldProps {
  value: string
  onChange: (value: string) => void
  /** 已通过格式校验的收件邮箱；为空时发送按钮禁用。 */
  email: string
  purpose: EmailCodePurpose
  autoFocus?: boolean
  /** 表单提交时的校验提示，与发送失败提示共用同一行。 */
  error?: string
}

/** 邮箱验证码输入框 + 带倒计时的发送按钮；冷却时长以服务端返回为准。 */
export function EmailCodeField({ value, onChange, email, purpose, autoFocus, error }: EmailCodeFieldProps): JSX.Element {
  const [sending, setSending] = React.useState(false)
  const [remaining, setRemaining] = React.useState(0)
  const [sendError, setSendError] = React.useState('')
  const [devCode, setDevCode] = React.useState('')
  const requestSequence = React.useRef(0)

  React.useEffect(() => () => { requestSequence.current += 1 }, [])

  React.useEffect(() => {
    if (remaining <= 0) return
    const timer = window.setTimeout(() => setRemaining((seconds) => seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [remaining])

  const send = async (): Promise<void> => {
    if (sending || remaining > 0 || !email) return
    const sequence = ++requestSequence.current
    setSending(true)
    setSendError('')
    setDevCode('')
    try {
      const result = await requestEmailCode({ email, purpose })
      if (sequence !== requestSequence.current) return
      setRemaining(EMAIL_CODE_COOLDOWN_SECONDS)
      setDevCode(result.devCode ?? '')
    } catch (reason: unknown) {
      if (sequence !== requestSequence.current) return
      const failure = reason as { message?: string; status?: number; retryAfterSeconds?: number }
      if (failure.status === 429) setRemaining(failure.retryAfterSeconds ?? EMAIL_CODE_COOLDOWN_SECONDS)
      setSendError(failure.message || '验证码发送失败，请稍后再试')
    } finally {
      if (sequence === requestSequence.current) setSending(false)
    }
  }

  const issue = error || sendError

  return (
    <div className="tc-login-form__code-field">
      <TextInput
        className="tc-login-form__code-input"
        label="验证码"
        error={issue || undefined}
        placeholder={`请输入 ${EMAIL_CODE_LENGTH} 位验证码`}
        value={value}
        maxLength={EMAIL_CODE_LENGTH}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        rightSectionWidth={100}
        rightSection={(
          <Button
            className="tc-login-form__send"
            size="compact-xs"
            variant="subtle"
            loading={sending}
            disabled={remaining > 0 || !email}
            onClick={() => { void send() }}
          >
            {remaining > 0 ? `${remaining}s 后重发` : '发送验证码'}
          </Button>
        )}
        onChange={(event) => onChange(event.currentTarget.value.replace(/\D/g, ''))}
      />
      {devCode ? <p className="tc-login__hint">开发模式验证码：{devCode}</p> : null}
    </div>
  )
}
