// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  token: null as string | null,
  setSkillFavorite: vi.fn(),
  listSkillFavorites: vi.fn(),
}))

vi.mock('../api/server', () => ({
  listSkillFavorites: mocks.listSkillFavorites,
  setSkillFavorite: mocks.setSkillFavorite,
}))
vi.mock('../auth/store', () => ({
  useAuth: () => ({ token: mocks.token }),
}))
vi.mock('../ui/skills/useSkillLibraryData', () => ({
  useSkillLibraryData: () => ({
    load: vi.fn(),
    marketplaceItems: [],
    loading: false,
    error: '',
    creditBalance: 0,
    purchasingProductId: null,
    purchaseSkill: vi.fn(),
  }),
}))
vi.mock('./useProjectLibrary', () => ({ useProjectLibrary: () => ({ createProject: vi.fn() }) }))
vi.mock('../utils/useRouteNavigationLease', () => ({
  useRouteNavigationLease: () => () => ({ isCurrent: () => true }),
}))
vi.mock('../utils/spaNavigate', () => ({ spaNavigate: vi.fn() }))
vi.mock('./PortalHeader', () => ({ PortalHeader: () => null }))
vi.mock('./SkillMakerDialog', () => ({
  SkillMakerDialog: ({ opened }: { opened: boolean }) => (opened ? <div data-testid="skill-maker" /> : null),
}))
vi.mock('./SkillCasePlayer', () => ({ SkillCasePlayer: () => null }))

import { renderWithMantine } from '../../_test/authTestRender'
import SkillPortalPage from './SkillPortalPage'
import { PortalShellContext } from './PortalShellContext'

function renderPage(requestLogin: () => void) {
  return renderWithMantine(
    <PortalShellContext.Provider value={{ insidePortalShell: true, requestLogin, openMobileSidebar: () => {} }}>
      <SkillPortalPage />
    </PortalShellContext.Provider>,
  )
}

describe('SkillPortalPage sign-in gating', () => {
  beforeEach(() => {
    mocks.listSkillFavorites.mockResolvedValue([])
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('opens the login overlay instead of a text notice when signed out', async () => {
    const requestLogin = vi.fn()
    renderPage(requestLogin)

    fireEvent.click(screen.getByRole('button', { name: '创建我的 Skill' }))
    expect(screen.queryByTestId('skill-maker')).toBeNull()

    fireEvent.click((await screen.findAllByRole('button', { name: /^收藏 / }))[0])
    expect(mocks.setSkillFavorite).not.toHaveBeenCalled()

    fireEvent.click(screen.getAllByRole('button', { name: '试试看' })[0])
    fireEvent.click(await screen.findByRole('button', { name: '继续' }))

    expect(requestLogin).toHaveBeenCalledTimes(3)
    expect(screen.queryByText(/请先登录/)).toBeNull()
  })

  it('opens the skill maker directly when signed in', () => {
    mocks.token = 'cookie-session'
    const requestLogin = vi.fn()
    renderPage(requestLogin)

    fireEvent.click(screen.getByRole('button', { name: '创建我的 Skill' }))

    expect(screen.getByTestId('skill-maker')).toBeTruthy()
    expect(requestLogin).not.toHaveBeenCalled()
  })
})
