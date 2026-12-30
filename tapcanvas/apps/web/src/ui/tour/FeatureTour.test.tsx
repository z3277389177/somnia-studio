import React from 'react'
import '@testing-library/jest-dom/vitest'
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeHighlight, computeTooltipPosition, FeatureTour } from './FeatureTour'

const viewport = { width: 1440, height: 900 }
const tooltip = { width: 360, height: 160 }
const dock = { left: 520, top: 840, width: 400, height: 44 }

afterEach(() => cleanup())

describe('feature tour spotlight geometry', () => {
  it('pads the target and keeps the hole inside the viewport', () => {
    expect(computeHighlight({ left: 100, top: 100, width: 200, height: 80 }, viewport)).toEqual({ left: 90, top: 90, width: 220, height: 100 })
    expect(computeHighlight({ left: -40, top: -40, width: 2000, height: 2000 }, viewport)).toEqual({ left: 8, top: 8, width: 1424, height: 884 })
  })

  it('places the card where there is the most room and never over the bottom dock', () => {
    const addButton = { left: 700, top: 848, width: 90, height: 30 }
    const position = computeTooltipPosition({ highlight: addButton, tooltip, viewport, avoid: dock, gap: 14, margin: 12 })
    expect(position.placement).toBe('top')
    expect(position.top + tooltip.height).toBeLessThanOrEqual(dock.top)
    expect(position.left).toBeGreaterThanOrEqual(12)
  })

  it('drops a roomier placement that would cover the dock in favour of one that would not', () => {
    // The canvas fills the viewport: every side is short, so the card would normally be clamped into the dock.
    const canvas = { left: 0, top: 64, width: 1440, height: 836 }
    const position = computeTooltipPosition({ highlight: canvas, tooltip, viewport, avoid: dock, gap: 14, margin: 12 })
    const card = { left: position.left, top: position.top, width: tooltip.width, height: tooltip.height }
    const overlapsDock = card.left < dock.left + dock.width && card.left + card.width > dock.left
      && card.top < dock.top + dock.height && card.top + card.height > dock.top
    expect(overlapsDock).toBe(false)
  })

  it('centers the card when the target is missing', () => {
    expect(computeTooltipPosition({ highlight: null, tooltip, viewport, avoid: null, gap: 14, margin: 12 }))
      .toEqual({ placement: 'center', left: 540, top: 370 })
  })
})

describe('feature tour interaction', () => {
  it('lets clicks pass through to the highlighted control and closes on Esc or 跳过', async () => {
    const addClick = vi.fn()
    const onClose = vi.fn()
    render(<MantineProvider>
      <button type="button" data-tour="add-button" onClick={addClick}>+</button>
      <div data-tour="floating-nav" style={{ position: 'fixed', bottom: 18, left: 500, width: 400, height: 44 }}>dock</div>
      <FeatureTour opened steps={[{ id: 'add', target: 'add-button', title: '添加节点', description: '点击 + 添加节点。' }]} onClose={onClose} />
    </MantineProvider>)
    const overlay = document.querySelector('.feature-tour') as HTMLElement
    expect(overlay).toHaveStyle({ pointerEvents: 'none' })
    expect(document.querySelector('.feature-tour-spotlight__dim')).toBeInTheDocument()
    expect(document.querySelector('.feature-tour-backdrop')).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /跳过|Skip/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '+' }))
    expect(addClick).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /跳过|Skip/ }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
