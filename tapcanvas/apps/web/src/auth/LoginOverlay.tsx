// 全屏登录覆盖层：左侧创作舞台与后台可配的视频预览，右侧「登录 / 注册」双 Tab 面板与找回密码视图。
import React from 'react'
import ReactDOM from 'react-dom'
import { ActionIcon, FocusTrap } from '@mantine/core'
import { IconX } from '@tabler/icons-react'
import {
  fetchHomepageDecoration,
  getAuthProviders,
  type AuthProvidersDto,
  type HomepageDecoration,
  type LoginVideoItem,
  type RegistrationResultDto,
} from '../api/server'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import { toast } from '../ui/toast'
import { ForgotPasswordForm } from './ForgotPasswordForm'
import { LoginForm } from './LoginForm'
import { LOGIN_STAGE_POSTER, LoginMuseStage } from './LoginMuseStage'
import { RegistrationForm } from './RegistrationForm'
import { capturePendingRefCodeFromUrl, clearPendingRefCode, useAuth, type User } from './store'
import './loginOverlay.css'

// 装修数据模块级缓存：多次打开登录层不重复请求
let decorationPromise: Promise<HomepageDecoration> | null = null
function getDecoration(): Promise<HomepageDecoration> {
  if (!decorationPromise) decorationPromise = fetchHomepageDecoration()
  return decorationPromise
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

function subscribeToMotionPreference(callback: () => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

function prefersReducedMotion(): boolean {
  return window.matchMedia(REDUCED_MOTION).matches
}

function LoginVideoPane({ videos }: { videos: LoginVideoItem[] | null }): JSX.Element {
  const [index, setIndex] = React.useState(0)
  const active = videos?.[index]
  const count = videos?.length ?? 0
  const single = count <= 1
  const reducedMotion = React.useSyncExternalStore(subscribeToMotionPreference, prefersReducedMotion)
  const poster = active?.posterUrl || LOGIN_STAGE_POSTER
  let preview: React.ReactNode

  if (videos === null || (active && reducedMotion)) {
    preview = (
      <img
        className="tc-login-muse__poster"
        src={poster}
        alt=""
        onError={(event) => {
          if (event.currentTarget.getAttribute('src') !== LOGIN_STAGE_POSTER) {
            event.currentTarget.src = LOGIN_STAGE_POSTER
          }
        }}
      />
    )
  } else if (active) {
    preview = (
      <video
        key={active.url}
        className="tc-login__video"
        src={active.url}
        poster={poster}
        autoPlay
        controls
        muted
        playsInline
        preload="metadata"
        loop={single}
        onEnded={() => { if (!single) setIndex((i) => (i + 1) % count) }}
        onError={() => { if (!single) setIndex((i) => (i + 1) % count) }}
      />
    )
  }

  return (
    <div className="tc-login__stage">
      <LoginMuseStage preview={preview} reducedMotion={reducedMotion} />
      {active?.caption ? (
        <div className="tc-login__caption">{active.caption}</div>
      ) : null}
      {videos && !single ? (
        <div className="tc-login__dots" aria-label="登录背景视频">
          {videos.map((v, i) => (
            <button
              key={v.url + i}
              className={`tc-login__dot${i === index ? ' tc-login__dot--active' : ''}`}
              aria-label={`第 ${i + 1} 条视频`} aria-pressed={i === index}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

export type LoginView = 'login' | 'register' | 'forgot'

export interface LoginOverlayProps {
  opened: boolean
  onClose: () => void
  /** 打开后停留的视图，缺省为登录。 */
  initialView?: LoginView
}

export function LoginOverlay({ opened, onClose, initialView = 'login' }: LoginOverlayProps): JSX.Element | null {
  const setAuth = useAuth((s) => s.setAuth)
  const [videos, setVideos] = React.useState<LoginVideoItem[] | null>(null)
  const [providers, setProviders] = React.useState<AuthProvidersDto | null>(null)
  const [view, setView] = React.useState<LoginView>(initialView)
  const [notice, setNotice] = React.useState('')
  const [loginUsername, setLoginUsername] = React.useState('')
  const registerOpen = providers?.emailRegistration === true

  React.useEffect(() => {
    if (!opened) return
    let alive = true
    capturePendingRefCodeFromUrl()
    setView(initialView)
    setNotice('')
    setLoginUsername('')
    setProviders(null)
    void getDecoration().then(
      (decoration) => { if (alive) setVideos(decoration.loginVideos) },
      () => {
        decorationPromise = null
        if (alive) setVideos([])
      },
    )
    void getAuthProviders().then((next) => { if (alive) setProviders(next) }, () => {})
    return () => { alive = false }
  }, [opened, initialView])

  // 直达注册时若后端未开放注册，退回登录并说明原因。
  React.useEffect(() => {
    if (providers && view === 'register' && !providers.emailRegistration) {
      setView('login')
      setNotice('当前未开放注册，请联系管理员。')
    }
  }, [providers, view])

  React.useEffect(() => {
    if (!opened) return
    const previousFocus = document.activeElement
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [opened, onClose])

  const switchView = React.useCallback((next: LoginView): void => {
    setNotice('')
    setView(next)
  }, [])

  const handleLoginSuccess = React.useCallback(
    (user: User) => {
      setAuth(user)
      clearPendingRefCode()
      onClose()
    },
    [setAuth, onClose],
  )

  const handleRegistered = React.useCallback(
    (result: RegistrationResultDto) => {
      toast(
        result.welcomeCreditsGranted > 0 ? `注册成功，已赠送 ${result.welcomeCreditsGranted} 积分` : '注册成功',
        'success',
      )
      handleLoginSuccess(result.user)
    },
    [handleLoginSuccess],
  )

  const handlePasswordReset = React.useCallback((email: string): void => {
    setLoginUsername(email)
    setNotice('密码已重置，请使用新密码登录。')
    setView('login')
  }, [])

  if (!opened) return null

  let form: React.ReactNode
  if (view === 'register') {
    form = registerOpen
      ? <RegistrationForm onRegistered={handleRegistered} />
      : providers ? null : <p role="status">正在加载…</p>
  } else if (view === 'forgot') {
    form = <ForgotPasswordForm onReset={handlePasswordReset} />
  } else {
    form = (
      <LoginForm
        onLoginSuccess={handleLoginSuccess}
        showTitle={false}
        initialUsername={loginUsername}
        emailCodeLogin={providers?.emailCodeLogin}
        passwordReset={providers?.passwordReset}
        onForgotPassword={() => switchView('forgot')}
        wechatOfficial={providers?.wechatOfficial}
      />
    )
  }

  return ReactDOM.createPortal(
    <FocusTrap active>
      <div className="tc-login" role="dialog" aria-modal="true" aria-label="登录或注册 Somnia Studio">
        <LoginVideoPane videos={videos} />
        <div className="tc-login__panel">
          <ActionIcon className="tc-login__close" variant="subtle" color="gray" size="lg" radius="xl" aria-label="关闭" onClick={onClose}>
            <IconX size={18} />
          </ActionIcon>
          <div className="tc-login__panel-inner">
            <div className="tc-login__brand">
              <SomniaBrandMark size={36} />
              <span>Somnia Studio<small>织梦工坊</small></span>
            </div>
            {registerOpen ? (
              <div className="tc-login__tabs" role="tablist" aria-label="登录或注册">
                <button
                  type="button"
                  role="tab"
                  className="tc-login__tab"
                  aria-selected={view !== 'register'}
                  onClick={() => switchView('login')}
                >
                  登录
                </button>
                <button
                  type="button"
                  role="tab"
                  className="tc-login__tab"
                  aria-selected={view === 'register'}
                  onClick={() => switchView('register')}
                >
                  注册
                </button>
              </div>
            ) : (
              <h2 className="tc-login__title" id="somnia-auth-title">{view === 'forgot' ? '找回密码' : '欢迎登录'}</h2>
            )}
            {registerOpen && view !== 'login' ? (
              <h2 className="tc-login__title">{view === 'register' ? '创建账号' : '找回密码'}</h2>
            ) : null}
            {view === 'register' && (providers?.welcomeCredits ?? 0) > 0 ? (
              <p className="tc-login__subtitle">新用户注册即赠 {providers?.welcomeCredits} 积分</p>
            ) : null}
            {notice ? <p className="tc-login__notice" role="status">{notice}</p> : null}
            {form}
          </div>
        </div>
      </div>
    </FocusTrap>,
    document.body,
  )
}
