// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { HomeMedia } from './HomeMedia'
import { BROKEN_MEDIA_PLACEHOLDER } from './useMediaSource'

const IMAGE = 'http://127.0.0.1:8788/assets/local/gen/images/u/20261223/out.png'
const VIDEO = 'http://127.0.0.1:8788/assets/local/gen/videos/u/20261224/clip.mp4'
const AUDIO = 'http://127.0.0.1:8788/assets/local/gen/audio/u/20261224/voice.mp3'

afterEach(cleanup)

describe('HomeMedia', () => {
  it('renders generated images, videos and audio from their hosted urls', () => {
    const { container } = render(
      <HomeMedia assets={[
        { type: 'video', url: VIDEO, thumbnailUrl: `${VIDEO}.jpg` },
        { type: 'audio', url: AUDIO },
        { type: 'image', url: IMAGE, title: '夜色' },
        { type: 'file', url: 'http://127.0.0.1:8788/assets/local/a.pdf' },
        { type: 'image', url: 'javascript:alert(1)' },
      ]} />,
    )

    expect(container.querySelector('video')).toHaveAttribute('poster', `${VIDEO}.jpg`)
    expect(container.querySelector('audio')).toHaveAttribute('src', AUDIO)
    expect(screen.getByRole('img', { name: '夜色' })).toHaveAttribute('src', IMAGE)
    expect(container.querySelectorAll('img, video, audio')).toHaveLength(3)
  })

  it('swaps an image that fails to load for the placeholder instead of the broken-image icon', () => {
    render(<HomeMedia assets={[{ type: 'image', url: IMAGE, title: '夜色' }]} />)

    const image = screen.getByRole('img', { name: '夜色' })
    expect(image).toHaveAttribute('src', IMAGE)
    fireEvent.error(image)
    expect(image).toHaveAttribute('src', BROKEN_MEDIA_PLACEHOLDER)
    // 外层链接仍指向原图，方便在新标签页重试。
    expect(image.closest('a')).toHaveAttribute('href', IMAGE)
  })
})
