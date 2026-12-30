// @vitest-environment jsdom

import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./utils/mediaPlayback', () => ({
  installPageMediaLifecycle: () => () => undefined,
}))

vi.mock('./portal/PortalRouter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./portal/PortalRouter')>()
  return {
    ...actual,
    PortalRouter: ({ route, authEntry }: { route: string; authEntry?: string | null }) => (
      <div data-testid="portal-router" data-route={route} data-auth-entry={authEntry ?? ''} />
    ),
  }
})

vi.mock('./portal/LandingPage', () => ({
  default: () => <div data-testid="landing-page" />,
}))

import RouteEntrypoint from './RouteEntrypoint'
import { useAuth } from './auth/store'

beforeEach(() => {
  useAuth.setState({ token: null, user: null })
})

afterEach(() => {
  cleanup()
  useAuth.setState({ token: null, user: null })
})

describe('RouteEntrypoint landing routing', () => {
  it('shows the landing page to guests at the site root', async () => {
    window.history.replaceState({}, '', '/')
    render(<RouteEntrypoint />)

    expect(await screen.findByTestId('landing-page')).toBeInTheDocument()
    expect(screen.queryByTestId('portal-router')).toBeNull()
    expect(window.location.pathname).toBe('/')
  })

  it('sends signed-in visitors from the site root into the workbench at /home', async () => {
    window.history.replaceState({}, '', '/')
    useAuth.setState({ token: 'cookie-session', user: { sub: 'u1', login: 'creator' } })
    render(<RouteEntrypoint />)

    const router = await screen.findByTestId('portal-router')
    expect(router).toHaveAttribute('data-route', 'home')
    expect(router).toHaveAttribute('data-auth-entry', '')
    expect(screen.queryByTestId('landing-page')).toBeNull()
    expect(window.location.pathname).toBe('/home')
  })

  it('leaves /home on the portal router for guests', async () => {
    window.history.replaceState({}, '', '/home')
    render(<RouteEntrypoint />)

    expect(await screen.findByTestId('portal-router')).toHaveAttribute('data-route', 'home')
    expect(screen.queryByTestId('landing-page')).toBeNull()
    expect(window.location.pathname).toBe('/home')
  })

  it('keeps the direct auth entries on the portal router', async () => {
    for (const [path, view] of [['/login', 'login'], ['/register', 'register'], ['/forgot-password', 'forgot']] as const) {
      window.history.replaceState({}, '', path)
      const rendered = render(<RouteEntrypoint />)

      expect(await screen.findByTestId('portal-router')).toHaveAttribute('data-auth-entry', view)
      expect(screen.queryByTestId('landing-page')).toBeNull()
      expect(window.location.pathname).toBe(path)
      rendered.unmount()
    }
  })

  it('switches from the landing page to the workbench as soon as the session appears', async () => {
    window.history.replaceState({}, '', '/')
    render(<RouteEntrypoint />)
    expect(await screen.findByTestId('landing-page')).toBeInTheDocument()

    useAuth.setState({ token: 'cookie-session', user: { sub: 'u1', login: 'creator' } })

    expect(await screen.findByTestId('portal-router')).toHaveAttribute('data-route', 'home')
    expect(screen.queryByTestId('landing-page')).toBeNull()
    expect(window.location.pathname).toBe('/home')
  })
})
