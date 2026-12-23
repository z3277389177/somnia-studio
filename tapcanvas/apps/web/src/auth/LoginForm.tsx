import React from 'react'
import { Button, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import { loginWithCredentials } from '../api/server'
import type { User } from './store'

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export interface LoginFormProps {
  /** Called after the server establishes the HttpOnly session cookie. */
  onLoginSuccess: (user: User) => void
  /** Whether to show the form's own heading. Set false when a parent modal provides its own title. Default: true */
  showTitle?: boolean
  initialUsername?: string
}

export function LoginForm({ onLoginSuccess, showTitle = true, initialUsername = '' }: LoginFormProps): JSX.Element {
  const [username, setUsername] = React.useState(initialUsername)
  const [password, setPassword] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [formError, setFormError] = React.useState('')
  const submitting = React.useRef(false)

  const handleLogin = React.useCallback(async () => {
    const normalizedUsername = username.trim()
    if (!normalizedUsername || !password || submitting.current) return
    submitting.current = true
    setLoading(true)
    setFormError('')
    try {
      const { user } = await loginWithCredentials(normalizedUsername, password)
      onLoginSuccess(user)
    } catch (error) {
      setFormError(getErrorMessage(error, '账号密码登录失败，请稍后再试'))
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }, [onLoginSuccess, password, username])

  return (
    <Stack className="tc-login-form" gap="md">
      {showTitle ? (
        <Stack className="tc-login-form__heading" gap={2}>
          <Text className="tc-login-form__title" fw={600} size="md" ta="center">登录 Somnia Studio</Text>
          <Text className="tc-login-form__subtitle" c="dimmed" size="sm" ta="center">使用账号和密码登录</Text>
        </Stack>
      ) : null}

      <Stack className="tc-login-form__credentials" gap="sm" component="form" onSubmit={(event) => {
        event.preventDefault()
        void handleLogin()
      }}>
        <TextInput
          className="tc-login-form__username-input"
          label="账号"
          placeholder="请输入账号"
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
        {formError && <p className="tc-login__error" role="alert">{formError}</p>}
        <Button
          className="tc-login-form__submit"
          type="submit"
          fullWidth
          loading={loading}
          disabled={!username.trim() || !password || loading}
        >
          登录
        </Button>
      </Stack>
    </Stack>
  )
}
