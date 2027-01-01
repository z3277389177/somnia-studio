import { TraceErrorText } from '../ui/TraceErrorText'
import React from 'react'
import { Button, PasswordInput, Stack, TextInput } from '@mantine/core'
import { resetPasswordWithEmailCode } from '../api/server'
import { EmailCodeField } from './EmailCodeField'
import { EMAIL_CODE_LENGTH, PASSWORD_MAX_LENGTH, getErrorMessage, isValidEmail, normalizeEmail, passwordError, useAsyncAction } from './authForm'

export interface ForgotPasswordFormProps {
  /** 重置成功后把邮箱交还登录表单回填。 */
  onReset: (email: string) => void
}

/** 忘记密码：邮箱 → 验证码 → 新密码。重置后该账号已登录的设备全部下线。 */
export function ForgotPasswordForm({ onReset }: ForgotPasswordFormProps): JSX.Element {
  const [email, setEmail] = React.useState('')
  const [code, setCode] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [confirmation, setConfirmation] = React.useState('')
  const [submitted, setSubmitted] = React.useState(false)
  const [formError, setFormError] = React.useState('')
  const [loading, run] = useAsyncAction()

  const normalizedEmail = normalizeEmail(email)
  const emailValid = isValidEmail(normalizedEmail)
  const passwordValid = !passwordError(password)
  const matches = confirmation === password
  const emailIssue = submitted && !emailValid ? '请输入正确的邮箱' : ''
  const codeIssue = submitted && code.length !== EMAIL_CODE_LENGTH ? `请输入 ${EMAIL_CODE_LENGTH} 位验证码` : ''
  const passwordIssue = submitted && !passwordValid ? passwordError(password) : ''
  const confirmationIssue = submitted && !matches ? '两次输入的密码不一致' : ''
  const valid = emailValid && code.length === EMAIL_CODE_LENGTH && passwordValid && matches

  const reset = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    setSubmitted(true)
    setFormError('')
    if (!valid) return
    void run(async () => {
      try {
        await resetPasswordWithEmailCode({ email: normalizedEmail, code, newPassword: password })
        onReset(normalizedEmail)
      } catch (error) {
        setFormError(getErrorMessage(error, '密码重置失败，请稍后再试'))
      }
    })
  }

  return (
    <form className="tc-login-form" onSubmit={reset}>
      <Stack gap="sm">
        <TextInput
          className="tc-login-form__email-input"
          label="邮箱"
          type="email"
          placeholder="请输入注册时的邮箱"
          error={emailIssue || undefined}
          value={email}
          autoComplete="email"
          autoFocus
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
        <EmailCodeField
          value={code}
          onChange={setCode}
          email={emailValid ? normalizedEmail : ''}
          purpose="reset_password"
          error={codeIssue}
        />
        <PasswordInput
          className="tc-login-form__password-input"
          label="新密码"
          placeholder={`请设置新密码（6–${PASSWORD_MAX_LENGTH} 位）`}
          error={passwordIssue || undefined}
          value={password}
          maxLength={PASSWORD_MAX_LENGTH}
          autoComplete="new-password"
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
        <PasswordInput
          className="tc-login-form__confirm-input"
          label="确认新密码"
          placeholder="请再次输入新密码"
          error={confirmationIssue || undefined}
          value={confirmation}
          maxLength={PASSWORD_MAX_LENGTH}
          autoComplete="new-password"
          onChange={(event) => setConfirmation(event.currentTarget.value)}
        />
        {formError ? <TraceErrorText className="tc-login__error" message={formError} /> : null}
        <Button className="tc-login-form__submit" type="submit" fullWidth loading={loading} disabled={loading}>
          重置密码
        </Button>
      </Stack>
    </form>
  )
}
