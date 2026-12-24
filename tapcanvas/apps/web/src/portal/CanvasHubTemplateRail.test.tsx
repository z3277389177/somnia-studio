// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../domain/resource-runtime/components/ManagedImage', () => ({
  ManagedImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}))

import { CanvasHubTemplateRail, type ConfiguredCanvasTemplate } from './CanvasHubTemplateRail'

const template = {
  id: 'template-1',
  name: '短片模板',
  templateCoverUrl: 'https://cdn.example.com/cover.jpg',
  templateTitle: '三幕短片',
} as ConfiguredCanvasTemplate

function renderRail(overrides: Partial<Parameters<typeof CanvasHubTemplateRail>[0]> = {}) {
  return render(
    <CanvasHubTemplateRail
      templates={[]}
      loading={false}
      error=""
      cloningTemplateId={null}
      onUseTemplate={vi.fn()}
      {...overrides}
    />,
  )
}

afterEach(cleanup)

describe('CanvasHubTemplateRail', () => {
  it('renders nothing once the empty template list has loaded without errors', () => {
    const { container } = renderRail()

    expect(container).toBeEmptyDOMElement()
  })

  it('keeps the skeleton while loading and the message when loading failed', () => {
    const { container, rerender } = renderRail({ loading: true })
    expect(container.querySelectorAll('.canvas-hub-template-card--skeleton')).toHaveLength(6)

    rerender(
      <CanvasHubTemplateRail templates={[template]} loading={false} error="公开模板加载失败" cloningTemplateId={null} onUseTemplate={vi.fn()} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('公开模板加载失败')
  })

  it('shows configured templates and forwards the choice', () => {
    const onUseTemplate = vi.fn()
    renderRail({ templates: [template], onUseTemplate })

    fireEvent.click(screen.getByRole('button', { name: /使用模板.*三幕短片/ }))
    expect(onUseTemplate).toHaveBeenCalledWith(template)
  })
})
