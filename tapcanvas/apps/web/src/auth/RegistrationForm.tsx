import { TraceErrorText } from '../ui/TraceErrorText'
import React from 'react'
import { Button, PasswordInput, Stack, TextInput } from '@mantine/core'
import { registerWithEmailCode, type RegistrationResultDto } from '../api/server'
import { EmailCodeField } from './EmailCodeField'
import { EMAIL_CODE_LENGTH, PASSWORD_MAX_LENGTH, getErrorMessage, isValidEmail, normalizeEmail, passwordError, useAsyncAction } from './authForm'
import { capturePendingRefCodeFromUrl, normalizeRefCode, persistPendingRefCode, readPendingRefCode } from './store'

export interface RegistrationFormProps {
  onRegistered: (result: RegistrationResultDto) => void
}

/** 邮箱验证码注册：邮箱 → 验证码 → 设置密码。注册成功即自动登录。 */
export function RegistrationForm({ onRegistered }: RegistrationFormProps): JSX.Element {
  const [email, setEmail] = React.useState('')
  const [code, setCode] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [confirmation, setConfirmation] = React.useState('')
  const [inviteCode, setInviteCode] = React.useState(() => readPendingRefCode())
  const [touched, setTouched] = React.useState({ password: false, confirmation: false })
  // 首次提交后即时校验；提交前只在对应输入框失焦时提示。
  const [submitted, setSubmitted] = React.useState(false)
  const [formError, setFormError] = React.useState('')
  const [loading, run] = useAsyncAction()

  React.useEffect(() => {
    const captured = capturePendingRefCodeFromUrl()
    if (captured) setInviteCode(captured)
  }, [])

  const normalizedEmail = normalizeEmail(email)
  const emailValid = isValidEmail(normalizedEmail)
  const normalizedInviteCode = normalizeRefCode(inviteCode)
  const passwordIssue = touched.password || submitted ? passwordError(password) : ''
  const confirmationIssue = touched.confirmation || submitted
    ? confirmation !== password ? '两次输入的密码不一致' : ''
    : ''
  const emailIssue = submitted && !emailValid ? '请输入正确的邮箱' : ''
  const codeIssue = submitted && code.length !== EMAIL_CODE_LENGTH ? `请输入 ${EMAIL_CODE_LENGTH} 位验证码` : ''
  const inviteIssue = submitted && inviteCode.trim() && !normalizedInviteCode ? '请输入 6 位有效邀请码' : ''
  const valid = emailValid && code.length === EMAIL_CODE_LENGTH && !passwordError(password) && confirmation === password
    && (!inviteCode.trim() || Boolean(normalizedInviteCode))

  const register = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    setSubmitted(true)
    setFormError('')
    if (!valid) return
    void run(async () => {
      persistPendingRefCode(normalizedInviteCode)
      try {
        onRegistered(await registerWithEmailCode({ email: normalizedEmail, code, password }))
      } catch (error) {
        setFormError(getErrorMessage(error, '注册失败，请稍后再试'))
      }
    })
  }

  return (
    <form className="tc-login-form" onSubmit={register}>
      <Stack gap="sm">
        <TextInput
          className="tc-login-form__email-input"
          label="邮箱"
          type="email"
          placeholder="请输入邮箱"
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
          purpose="register"
          error={codeIssue}
        />
        <PasswordInput
          className="tc-login-form__password-input"
          label="设置密码"
          placeholder={`请设置密码（6–${PASSWORD_MAX_LENGTH} 位）`}
          error={passwordIssue || undefined}
          value={password}
          maxLength={PASSWORD_MAX_LENGTH}
          autoComplete="new-password"
          onBlur={() => setTouched((state) => ({ ...state, password: true }))}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
        <PasswordInput
          className="tc-login-form__confirm-input"
          label="确认密码"
          placeholder="请再次输入密码"
          error={confirmationIssue || undefined}
          value={confirmation}
          maxLength={PASSWORD_MAX_LENGTH}
          autoComplete="new-password"
          onBlur={() => setTouched((state) => ({ ...state, confirmation: true }))}
          onChange={(event) => setConfirmation(event.currentTarget.value)}
        />
        <TextInput
          className="tc-login-form__invite-input"
          label="邀请码"
          placeholder="选填，6 位邀请码"
          error={inviteIssue || undefined}
          value={inviteCode}
          autoComplete="off"
          maxLength={6}
          onChange={(event) => setInviteCode(event.currentTarget.value.toUpperCase())}
        />
        {formError ? <TraceErrorText className="tc-login__error" message={formError} /> : null}
        <Button className="tc-login-form__submit" type="submit" fullWidth loading={loading} disabled={loading}>
          注册
        </Button>
      </Stack>
    </form>
  )
}
