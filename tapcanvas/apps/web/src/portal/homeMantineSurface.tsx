import React from 'react'
import { MantineProvider, MantineThemeProvider } from '@mantine/core'
import '@mantine/core/styles.css'
import { buildTapCanvasTheme } from '../theme/tapCanvasTheme'

const darkTheme = buildTapCanvasTheme('dark')

type HomeMantineSurfaceProps = {
  children: React.ReactNode
}

// 首页路由不挂全局 Mantine 运行时（保游客首屏体积）；
// 登录态才出现的画布卡片菜单与一键成片弹层按需包一层最小 Provider。
export default function HomeMantineSurface({ children }: HomeMantineSurfaceProps): JSX.Element {
  return (
    <MantineProvider defaultColorScheme="dark" forceColorScheme="dark">
      <MantineThemeProvider theme={darkTheme}>
        {children}
      </MantineThemeProvider>
    </MantineProvider>
  )
}
