import { MantineRuntimeProvider } from '../../runtime/MantineRuntimeProvider'
import ChangelogDialog from './ChangelogDialog'

type ChangelogRuntimeProps = {
  onClose: () => void
  onRead: () => void
  storageError: string | null
}

// /home 路由不包 Mantine provider（首屏不加载 Mantine），更新日志弹窗和登录层、账户中心一样自带一层。
export default function ChangelogRuntime({ onClose, onRead, storageError }: ChangelogRuntimeProps): JSX.Element {
  return (
    <MantineRuntimeProvider>
      <ChangelogDialog onClose={onClose} onRead={onRead} storageError={storageError} />
    </MantineRuntimeProvider>
  )
}
