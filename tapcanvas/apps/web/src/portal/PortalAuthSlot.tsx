import React from 'react'
import { getAuthProviders } from '../api/server'
import { useAuth } from '../auth/store'

const PortalAccountRuntime = React.lazy(() => import('./PortalAccountRuntime'))

type PortalAuthSlotProps = {
  onRequestLogin: () => void
  onRequestRegister: () => void
}

/** 门户右上角的统一账户槽位：未登录并排「登录」「注册」，已登录为头像与积分下拉菜单。 */
export default function PortalAuthSlot({ onRequestLogin, onRequestRegister }: PortalAuthSlotProps): JSX.Element {
  const token = useAuth((state) => state.token)
  if (token) {
    return (
      <div className="somnia-shell-floating-auth">
        <React.Suspense fallback={null}>
          <PortalAccountRuntime onRequestLogin={onRequestLogin} />
        </React.Suspense>
      </div>
    )
  }
  return <PortalGuestActions onRequestLogin={onRequestLogin} onRequestRegister={onRequestRegister} />
}

function PortalGuestActions({ onRequestLogin, onRequestRegister }: PortalAuthSlotProps): JSX.Element {
  const [registrationOpen, setRegistrationOpen] = React.useState(false)

  React.useEffect(() => {
    const request = new AbortController()
    void getAuthProviders(request.signal).then(
      (providers) => { if (!request.signal.aborted) setRegistrationOpen(providers.emailRegistration) },
      () => {},
    )
    return () => request.abort()
  }, [])

  return (
    <div className="somnia-shell-floating-auth">
      <button type="button" className="somnia-shell-floating-login" onClick={onRequestLogin}>
        登录
      </button>
      {registrationOpen ? (
        <button type="button" className="somnia-shell-floating-register" onClick={onRequestRegister}>
          注册
        </button>
      ) : null}
    </div>
  )
}
