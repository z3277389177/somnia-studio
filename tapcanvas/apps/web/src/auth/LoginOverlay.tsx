// 全屏登录覆盖层：左侧后台可配的视频背景轮播，右侧登录面板。
// 替代旧 LoginModal 的 Mantine Modal 外壳；表单逻辑完全复用 LoginForm。
import React from 'react'
import ReactDOM from 'react-dom'
import { ActionIcon, FocusTrap } from '@mantine/core'
import { IconX } from '@tabler/icons-react'
import {
  clearPendingRefCode,
  fetchHomepageDecoration,
  type HomepageDecoration,
  type LoginVideoItem,
} from '../api/server'
import { LoginForm } from './LoginForm'
import { RegistrationForm } from './RegistrationForm'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import { useAuth } from './store'
import './loginOverlay.css'

// 装修数据模块级缓存：多次打开登录层不重复请求
let decorationPromise: Promise<HomepageDecoration> | null = null
function getDecoration(): Promise<HomepageDecoration> {
  if (!decorationPromise) decorationPromise = fetchHomepageDecoration()
  return decorationPromise
}

function LoginVideoPane({ videos }: { videos: LoginVideoItem[] }): JSX.Element {
  const [index, setIndex] = React.useState(0)
  const active = videos[index] ?? null
  const single = videos.length <= 1
  const autoplay = !window.matchMedia('(prefers-reduced-motion: reduce)').matches

  return (
    <div className="tc-login__stage">
      {active ? (
        <video
          key={active.url}
          className="tc-login__video"
          src={active.url}
          poster={active.posterUrl || undefined}
          autoPlay={autoplay}
          controls
          muted
          playsInline
          preload="metadata"
          loop={single}
          onEnded={() => { if (!single) setIndex((i) => (i + 1) % videos.length) }}
          onError={() => { if (!single) setIndex((i) => (i + 1) % videos.length) }}
        />
      ) : (
        <div className="tc-login__fallback" aria-hidden="true"><SomniaBrandMark size={184} /></div>
      )}
      <div className="tc-login__stage-shade" />
      {active?.caption ? (
        <div className="tc-login__caption">{active.caption}</div>
      ) : null}
      {videos.length > 1 ? (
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

export interface LoginOverlayProps {
  opened: boolean
  onClose: () => void
}

export function LoginOverlay({ opened, onClose }: LoginOverlayProps): JSX.Element | null {
	const setAuth = useAuth((s) => s.setAuth)
  const [videos, setVideos] = React.useState<LoginVideoItem[]>([])
  const [registering, setRegistering] = React.useState(false)
  const [registeredUsername, setRegisteredUsername] = React.useState('')

  React.useEffect(() => {
    if (!opened) return
    let alive = true
    setRegistering(false)
    setRegisteredUsername('')
    void getDecoration().then((d) => { if (alive) setVideos(d.loginVideos) }, () => { decorationPromise = null })
    return () => { alive = false }
  }, [opened])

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

  const handleLoginSuccess = React.useCallback(
		(user: Parameters<typeof setAuth>[0]) => {
			setAuth(user)
			clearPendingRefCode()
			onClose()
    },
    [setAuth, onClose],
  )

  if (!opened) return null

  return ReactDOM.createPortal(
    <FocusTrap active>
      <div className="tc-login" role="dialog" aria-modal="true" aria-labelledby="somnia-auth-title">
        <LoginVideoPane videos={videos} />
        <div className="tc-login__panel">
          <ActionIcon className="tc-login__close" variant="subtle" color="gray" size="lg" radius="xl" aria-label="关闭" onClick={onClose}>
            <IconX size={18} />
          </ActionIcon>
          <div className="tc-login__panel-inner">
            <div className="tc-login__brand"><SomniaBrandMark size={35} />Somnia Studio</div>
            <h2 className="tc-login__title" id="somnia-auth-title">{registering ? '注册账号' : '登录工作台'}</h2>
            {registering ? (
              <RegistrationForm onRegistered={(username) => {
                setRegisteredUsername(username)
                setRegistering(false)
              }} />
            ) : (
              <>
                {registeredUsername && <p className="tc-login__success" role="status">账号已创建，请使用新密码登录。</p>}
                <LoginForm onLoginSuccess={handleLoginSuccess} showTitle={false} initialUsername={registeredUsername} />
              </>
            )}
            <button className="tc-login__switch" type="button" onClick={() => setRegistering((value) => !value)}>
              {registering ? '已有账号，返回登录' : '创建新账号'}
            </button>
          </div>
        </div>
      </div>
    </FocusTrap>,
    document.body,
  )
}
