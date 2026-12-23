import React from 'react'
import { Button, PasswordInput, Stack, TextInput } from '@mantine/core'
import { getPasswordRegistrationStatus, registerWithCredentials } from '../api/server'

export function RegistrationForm({ onRegistered }: { onRegistered: (username: string) => void }): JSX.Element {
  const [status, setStatus] = React.useState<'checking' | 'open' | 'closed' | 'failed'>('checking')
  const [attempt, setAttempt] = React.useState(0)
  const [username, setUsername] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [confirmation, setConfirmation] = React.useState('')
  const [error, setError] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const submitting = React.useRef(false)

  React.useEffect(() => {
    const request = new AbortController()
    void getPasswordRegistrationStatus(request.signal).then(
      ({ enabled }) => { if (!request.signal.aborted) setStatus(enabled ? 'open' : 'closed') },
      () => { if (!request.signal.aborted) setStatus('failed') },
    )
    return () => request.abort()
  }, [attempt])

  async function register(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    if (password !== confirmation) {
      setError('两次输入的密码不一致')
      return
    }
    submitting.current = true
    setLoading(true)
    setError('')
    try {
      const result = await registerWithCredentials(username.trim(), password)
      onRegistered(result.username)
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : '注册失败，请稍后再试')
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  if (status === 'checking') return <p role="status">正在检查注册状态…</p>
  if (status === 'closed') return <p role="status">当前未开放注册，请联系管理员。</p>
  if (status === 'failed') {
    return <p role="alert">无法确认注册状态。 <button className="tc-login__switch" type="button" onClick={() => {
      setStatus('checking')
      setAttempt((value) => value + 1)
    }}>重试</button></p>
  }

  return (
    <form onSubmit={(event) => void register(event)}>
      <Stack gap="sm">
        <TextInput label="账号" description="3–64 位字母、数字、点、下划线或短横线" placeholder="请输入账号" autoComplete="username"
          autoFocus required withAsterisk={false} maxLength={64} value={username} onChange={(event) => setUsername(event.currentTarget.value)} />
        <PasswordInput label="密码" description="至少 12 位，最多 128 位" placeholder="请输入密码" autoComplete="new-password"
          required withAsterisk={false} maxLength={128} value={password} onChange={(event) => setPassword(event.currentTarget.value)} />
        <PasswordInput label="确认密码" placeholder="再次输入密码" autoComplete="new-password" required withAsterisk={false} maxLength={128} value={confirmation}
          onChange={(event) => setConfirmation(event.currentTarget.value)} />
        {error && <p className="tc-login__error" role="alert">{error}</p>}
        <Button className="tc-login-form__submit" type="submit" loading={loading} fullWidth>创建账号</Button>
      </Stack>
    </form>
  )
}
