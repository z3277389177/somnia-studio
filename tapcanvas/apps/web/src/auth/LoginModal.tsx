import { LoginOverlay, type LoginView } from './LoginOverlay'

export interface LoginModalProps {
  opened: boolean
  onClose: () => void
  /** 打开后停留的视图，缺省为登录。 */
  initialView?: LoginView
}

/** 历史命名保留：现渲染全屏视频背景登录覆盖层（LoginOverlay）。 */
export function LoginModal({ opened, onClose, initialView }: LoginModalProps): JSX.Element {
  return <LoginOverlay opened={opened} onClose={onClose} initialView={initialView} />
}
