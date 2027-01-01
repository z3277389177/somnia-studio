import React from 'react'
import { MantineProvider } from '@mantine/core'
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { VideoComposeContent } from './VideoComposeContent'

const baseProps = {
  upstreamVideos: [{ url: 'https://assets.example/a.mp4' }],
  composedVideoUrl: 'blob:http://localhost/abc',
  videoSurface: 'transparent',
  mediaFallbackText: '',
  onOpenEditor: vi.fn(),
  onDownload: vi.fn(),
}

describe('VideoComposeContent 成片持久化提示', () => {
  it('持久化失败时常驻「未持久化 + 重试」入口，点击重试触发回调', () => {
    const onRetry = vi.fn()
    const { getByText, getByRole } = render(
      <MantineProvider>
        <VideoComposeContent
          {...baseProps}
          persistFailure={{ message: 'upload asset failed: 500', retrying: false, onRetry }}
        />
      </MantineProvider>,
    )
    expect(getByText('成片未持久化，刷新后会丢失')).toBeInTheDocument()
    fireEvent.click(getByRole('button', { name: /重试/ }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('持久化正常时不显示提示', () => {
    const { queryByText } = render(
      <MantineProvider>
        <VideoComposeContent {...baseProps} />
      </MantineProvider>,
    )
    expect(queryByText('成片未持久化，刷新后会丢失')).toBeNull()
  })
})
