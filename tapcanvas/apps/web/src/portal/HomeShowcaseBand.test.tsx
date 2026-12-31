// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeShowcaseBand } from './HomeShowcaseBand'

vi.mock('../domain/resource-runtime/components/ManagedImage', () => ({
  ManagedImage: ({ src }: { src: string }) => <img src={src} alt="" />,
}))

const cards = [
  { id: 'a', title: '银环海岸预告', coverUrl: 'https://cdn.example.com/a.jpg', tag: '视频', durationSeconds: 83, href: '/neo-tv?watch=a' },
  { id: 'b', title: '国风漫剧模板', coverUrl: 'https://cdn.example.com/b.jpg', tag: '画布模板', durationSeconds: null, href: '/canvas' },
] as const

describe('HomeShowcaseBand', () => {
  afterEach(() => cleanup())

  it('renders showcase cards with cover, type tag and duration', () => {
    const onNavigate = vi.fn()
    const view = render(<HomeShowcaseBand cards={cards} loading={false} onNavigate={onNavigate} onViewAll={vi.fn()} />)

    expect(screen.getByRole('region', { name: '精选与模板' })).toBeTruthy()
    expect(view.container.querySelectorAll('.somnia-showcase__card:not(.is-skeleton)')).toHaveLength(2)
    expect(view.container.querySelector('img[src="https://cdn.example.com/a.jpg"]')).not.toBeNull()
    expect(screen.getByText('视频')).toBeTruthy()
    expect(screen.getByText('1:23')).toBeTruthy()
    expect(screen.getByText('画布模板')).toBeTruthy()
    expect(screen.queryByText('0:00')).toBeNull()

    fireEvent.click(screen.getByTitle('银环海岸预告'))
    expect(onNavigate).toHaveBeenCalledWith('/neo-tv?watch=a')
  })

  it('takes no space when there is nothing to show', () => {
    const view = render(<HomeShowcaseBand cards={[]} loading={false} onNavigate={vi.fn()} onViewAll={vi.fn()} />)

    expect(view.container.firstChild).toBeNull()
  })

  it('shows a skeleton rail while loading', () => {
    const view = render(<HomeShowcaseBand cards={[]} loading onNavigate={vi.fn()} onViewAll={vi.fn()} />)

    expect(screen.getByRole('region', { name: '精选与模板' }).getAttribute('aria-busy')).toBe('true')
    expect(view.container.querySelectorAll('.somnia-showcase__card.is-skeleton')).toHaveLength(6)
  })
})
