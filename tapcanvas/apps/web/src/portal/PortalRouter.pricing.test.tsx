// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  authState: { token: null as string | null },
}))

vi.mock('../auth/store', () => {
  const useAuth = Object.assign(
    () => mocks.authState,
    { getState: () => mocks.authState },
  )
  return { useAuth }
})
vi.mock('./PortalSidebar', () => ({ PortalSidebar: () => null }))
vi.mock('./PortalAtmosphere', () => ({ PortalAtmosphere: () => null }))
vi.mock('./PortalAuthSlot', () => ({
  default: ({ onRequestLogin }: { onRequestLogin: () => void }) => (
    <button type="button" onClick={onRequestLogin}>open-login</button>
  ),
}))
vi.mock('./PortalLoginRuntime', () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <button type="button" onClick={onClose}>cancel-login</button>
  ),
}))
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
import {
  clearPricingLoginIntent,
  clearPricingOrigin,
  hasPricingLoginIntent,
  markPricingLoginIntent,
} from '../utils/spaNavigate'

beforeEach(() => {
  mocks.authState.token = null
  window.history.replaceState({}, '', '/home')
  clearPricingLoginIntent()
  clearPricingOrigin()
})

afterEach(() => {
  cleanup()
  clearPricingLoginIntent()
  clearPricingOrigin()
})

describe('PortalRouter pricing login intent', () => {
  it('continues to /pricing right after a successful login', async () => {
    markPricingLoginIntent()
    const view = render(<PortalRouter route="home" />)
    expect(window.location.pathname).toBe('/home')

    mocks.authState.token = 'cookie-session'
    view.rerender(<PortalRouter route="home" />)

    expect(window.location.pathname).toBe('/pricing')
    expect(hasPricingLoginIntent()).toBe(false)
  })

  it('clears the pricing intent when the login layer is cancelled', async () => {
    markPricingLoginIntent()
    render(<PortalRouter route="home" />)

    fireEvent.click(await screen.findByRole('button', { name: 'open-login' }))
    fireEvent.click(await screen.findByRole('button', { name: 'cancel-login' }))

    expect(hasPricingLoginIntent()).toBe(false)
    expect(window.location.pathname).toBe('/home')
  })
})
