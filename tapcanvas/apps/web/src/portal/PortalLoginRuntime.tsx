import { LoginModal } from '../auth/LoginModal'
import type { LoginView } from '../auth/LoginOverlay'
import { MantineRuntimeProvider } from '../runtime/MantineRuntimeProvider'

type PortalLoginRuntimeProps = {
  opened: boolean
  onClose: () => void
  initialView?: LoginView
}

export default function PortalLoginRuntime({ opened, onClose, initialView }: PortalLoginRuntimeProps): JSX.Element {
  return (
    <MantineRuntimeProvider>
      <LoginModal opened={opened} onClose={onClose} initialView={initialView} />
    </MantineRuntimeProvider>
  )
}
