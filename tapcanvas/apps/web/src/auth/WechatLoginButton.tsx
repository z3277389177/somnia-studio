import React from 'react'
import { Button } from '@mantine/core'
import { IconBrandWechat } from '@tabler/icons-react'
import {
  consumeWechatLoginSession,
  createWechatLoginSession,
  getWechatLoginStatus,
  type WechatLoginSessionDto,
} from '../api/server'
import type { User } from './store'

const POLL_INTERVAL_MS = 2000

type WechatLoginStatus = 'pending' | 'authorized' | 'expired' | 'unlinked' | 'consumed' | 'error'

const STATUS_MESSAGES: Record<WechatLoginStatus, string> = {
  pending: '请使用微信扫一扫',
  authorized: '授权成功，正在登录',
  expired: '二维码已过期',
  unlinked: '该微信尚未关联账号，请先用邮箱或密码登录',
  consumed: '本次扫码已使用，请刷新二维码',
  error: '二维码获取失败',
}

/** 微信公众号扫码登录：仅在 `GET /auth/providers` 返回 `wechatOfficial: true` 时由登录表单渲染。 */
export function WechatLoginButton({ onLoginSuccess }: { onLoginSuccess: (user: User) => void }): JSX.Element {
  const [expanded, setExpanded] = React.useState(false)
  const [session, setSession] = React.useState<WechatLoginSessionDto | null>(null)
  const [status, setStatus] = React.useState<WechatLoginStatus>('pending')
  const [refreshKey, setRefreshKey] = React.useState(0)

  React.useEffect(() => {
    if (!expanded) return
    let cancelled = false
    setStatus('pending')
    setSession(null)
    void createWechatLoginSession().then(
      (next) => { if (!cancelled) setSession(next) },
      () => { if (!cancelled) setStatus('error') },
    )
    return () => { cancelled = true }
  }, [expanded, refreshKey])

  React.useEffect(() => {
    if (!expanded || !session) return
    let cancelled = false
    let timer = 0
    const poll = async (): Promise<void> => {
      try {
        const next = await getWechatLoginStatus(session.sessionId)
        if (cancelled) return
        if (next.status === 'authorized') {
          const { user } = await consumeWechatLoginSession(session.sessionId)
          if (cancelled) return
          setExpanded(false)
          onLoginSuccess(user)
          return
        }
        if (next.status !== 'pending') {
          setStatus(next.status)
          return
        }
      } catch {
        if (cancelled) return
        setStatus('error')
        return
      }
      timer = window.setTimeout(() => { void poll() }, POLL_INTERVAL_MS)
    }
    timer = window.setTimeout(() => { void poll() }, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [expanded, session, onLoginSuccess])

  if (!expanded) {
    return (
      <Button
        className="tc-login-form__wechat"
        fullWidth
        leftSection={<IconBrandWechat size={18} />}
        onClick={() => { setRefreshKey((key) => key + 1); setExpanded(true) }}
      >
        微信扫码登录
      </Button>
    )
  }

  const refreshable = status === 'expired' || status === 'unlinked' || status === 'consumed' || status === 'error'

  return (
    <div className="tc-login-wechat">
      {session && status !== 'error' ? (
        <img className="wechat-login-qrcode" src={session.qrCodeUrl} alt="微信扫码登录二维码" />
      ) : null}
      <p className="tc-login-wechat__status" role="status">{STATUS_MESSAGES[status]}</p>
      {refreshable ? (
        <Button fullWidth variant="default" onClick={() => { setRefreshKey((key) => key + 1) }}>刷新二维码</Button>
      ) : null}
      <button className="tc-login__switch" type="button" onClick={() => setExpanded(false)}>返回其他登录方式</button>
    </div>
  )
}
