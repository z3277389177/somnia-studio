// 登录相关组件单测的公共渲染壳：Mantine 暗色 Provider + jsdom 缺失的浏览器 API。
import React from 'react'
import { MantineProvider } from '@mantine/core'
import { render } from '@testing-library/react'
import { installMantineDomMocks } from './testMantineDomMocks'

export function renderWithMantine(ui: React.ReactElement) {
  installMantineDomMocks()
  return render(<MantineProvider defaultColorScheme="dark" forceColorScheme="dark">{ui}</MantineProvider>)
}
