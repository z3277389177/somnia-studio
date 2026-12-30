// @vitest-environment jsdom

import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../auth/store', () => ({ useAuth: () => ({ token: 'session' }) }))
vi.mock('./PortalSidebar', () => ({ PortalSidebar: () => null }))
vi.mock('./PortalAtmosphere', () => ({ PortalAtmosphere: () => null }))
vi.mock('./PortalAuthSlot', () => ({ default: () => null }))
vi.mock('../ui/CanvasLoadingScreen', () => ({ CanvasLoadingScreen: () => null }))
vi.mock('../ui/toast', () => ({ ToastHost: () => null }))
vi.mock('./portalRouteModules', () => {
  const page = (name: string) => async () => ({ default: () => <div>{name}</div> })
  return {
    loadNeoHomePage: page('home page'),
    loadNeoTvPage: page('neo tv'),
    loadCanvasHubPage: page('canvas hub'),
    loadAssetLibraryPage: page('asset library'),
    loadWorldPage: page('world'),
    loadSkillPortalPage: page('skills'),
    loadPromptLibraryPage: page('prompts'),
    loadPromptDetailPage: page('prompt detail'),
    loadVoiceLibraryPage: page('voice library'),
    loadMemoryPage: page('memory'),
  }
})

import { PortalRouter } from './PortalRouter'

afterEach(() => {
  cleanup()
  document.title = 'Somnia Studio'
})

describe('portal document titles', () => {
  it('names the canvas and asset library pages and resets everywhere else', async () => {
    const view = render(<PortalRouter route="canvas-hub" />)
    expect(await screen.findByText('canvas hub')).toBeInTheDocument()
    expect(document.title).toBe('我的画布 · Somnia Studio')

    view.rerender(<PortalRouter route="asset-library" />)
    expect(await screen.findByText('asset library')).toBeInTheDocument()
    expect(document.title).toBe('我的资产库 · Somnia Studio')

    view.rerender(<PortalRouter route="home" />)
    expect(await screen.findByText('home page')).toBeInTheDocument()
    expect(document.title).toBe('Somnia Studio')

    view.rerender(<PortalRouter route="canvas-hub" />)
    await screen.findByText('canvas hub')
    // 离开门户后（如进入画布）不再沿用门户页的标题。
    view.unmount()
    expect(document.title).toBe('Somnia Studio')
  })
})
