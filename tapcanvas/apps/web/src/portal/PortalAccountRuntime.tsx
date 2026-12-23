import { MantineRuntimeProvider } from '../runtime/MantineRuntimeProvider'
import { PortalAccountMenu, type PortalAccountMenuProps } from './PortalAccountMenu'

export default function PortalAccountRuntime(props: PortalAccountMenuProps): JSX.Element {
  return (
    <MantineRuntimeProvider>
      <PortalAccountMenu {...props} />
    </MantineRuntimeProvider>
  )
}
