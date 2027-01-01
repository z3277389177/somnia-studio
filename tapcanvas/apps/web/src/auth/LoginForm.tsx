import { TraceErrorText } from '../ui/TraceErrorText'
import React from 'react'
import { Button, Divider, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import { loginWithEmailCode, loginWithCredentials } from '../api/server'
import type { User } from './store'
import { EmailCodeField } from './EmailCodeField'
import { WechatLoginButton } from './WechatLoginButton'
import { EMAIL_CODE_LENGTH, LOGIN_CREDENTIALS_REQUIRED_MESSAGE, getErrorMessage, getLoginErrorMessage, isValidEmail, normalizeEmail, useAsyncAction } from './authForm'

export interface LoginFormProps {
  /** Called after the server establishes the HttpOnly session cookie. */
  onLoginSuccess: (user: User) => void
  /** Whether to show the form's own heading. Set false when a parent modal provides its own title. Default: true */
  showTitle?: boolean
  initialUsername?: string
  // 以下入口由登录层按 `GET /auth/providers` 的能力位传入，缺省时不渲染。
  emailCodeLogin?: boolean
  passwordReset?: boolean
  onForgotPassword?: () => void
  wechatOfficial?: boolean
}

type LoginMode = 'password' | 'code'

export function LoginForm({
  onLoginSuccess,
  showTitle = true,
  initialUsername = '',
  emailCodeLogin = false,
  passwordReset = false,
  onForgotPassword,
  wechatOfficial = false,
}: LoginFormProps): JSX.Element {
  const [mode, setMode] = React.useState<LoginMode>('password')
  const [username, setUsername] = React.useState(initialUsername)
  const [password, setPassword] = React.useState('')
  const [email, setEmail] = React.useState('')
  const [code, setCode] = React.useState('')
  const [formError, setFormError] = React.useState('')
  const [loading, run] = useAsyncAction()

  const normalizedEmail = normalizeEmail(email)
  const emailValid = isValidEmail(normalizedEmail)

  const switchMode = (next: LoginMode): void => {
    setFormError('')
    setMode(next)
  }

  const handleLogin = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    setFormError('')
    void run(async () => {
      if (mode === 'password' && (!username.trim() || !password.trim())) {
        setFormError(LOGIN_CREDENTIALS_REQUIRED_MESSAGE)
        return
      }
      try {
        if (mode === 'code') {
          const { user } = await loginWithEmailCode({ email: normalizedEmail, code })
          onLoginSuccess(user)
          return
        }
        const { user } = await loginWithCredentials(username.trim(), password)
        onLoginSuccess(user)
      } catch (error) {
        setFormError(mode === 'password' ? getLoginErrorMessage(error) : getErrorMessage(error, '登录失败，请稍后再试'))
      }
    })
  }

  return (
    <Stack className="tc-login-form" gap="sm">
      {showTitle ? (
        <Stack className="tc-login-form__heading" gap={2}>
          <Text className="tc-login-form__title" fw={600} size="md" ta="center">登录 Somnia Studio</Text>
          <Text className="tc-login-form__subtitle" c="dimmed" size="sm" ta="center">使用账号和密码登录</Text>
        </Stack>
      ) : null}

      <form className="tc-login-form__credentials" onSubmit={handleLogin}>
        <Stack gap="sm">
          {mode === 'code' ? (
            <>
              <TextInput
                className="tc-login-form__email-input"
                label="邮箱"
                type="email"
                placeholder="请输入邮箱"
                value={email}
                onChange={(event) => setEmail(event.currentTarget.value)}
                autoComplete="email"
                autoFocus
              />
              <EmailCodeField value={code} onChange={setCode} email={emailValid ? normalizedEmail : ''} purpose="login" />
            </>
          ) : (
            <>
              <TextInput
                className="tc-login-form__username-input"
                label="账号"
                placeholder="请输入账号或邮箱"
                value={username}
                onChange={(event) => setUsername(event.currentTarget.value)}
                autoComplete="username"
                autoFocus
              />
              <PasswordInput
                className="tc-login-form__password-input"
                label="密码"
                placeholder="请输入密码"
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
                autoComplete="current-password"
              />
            </>
          )}
          {formError && <TraceErrorText className="tc-login__error" message={formError} />}
          <Button
            className="tc-login-form__submit"
            type="submit"
            fullWidth
            loading={loading}
            disabled={mode === 'code'
              ? !emailValid || code.length !== EMAIL_CODE_LENGTH || loading
              : loading}
          >
            登录
          </Button>
        </Stack>
      </form>

      {mode === 'password' && (emailCodeLogin || passwordReset) ? (
        <div className="tc-login__links">
          {emailCodeLogin ? (
            <button className="tc-login__switch" type="button" onClick={() => switchMode('code')}>邮箱验证码登录</button>
          ) : <span />}
          {passwordReset && onForgotPassword ? (
            <button className="tc-login__switch" type="button" onClick={onForgotPassword}>忘记密码？</button>
          ) : null}
        </div>
      ) : null}
      {mode === 'code' ? (
        <div className="tc-login__links tc-login__links--center">
          <button className="tc-login__switch" type="button" onClick={() => switchMode('password')}>账号密码登录</button>
        </div>
      ) : null}

      {wechatOfficial ? (
        <>
          <Divider className="tc-login-form__third-party-divider" label="或" labelPosition="center" size="xs" />
          <WechatLoginButton onLoginSuccess={onLoginSuccess} />
        </>
      ) : null}
    </Stack>
  )
}
