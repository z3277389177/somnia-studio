// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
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

import { renderWithMantine } from '../../_test/authTestRender'
import SkillPortalPage from './SkillPortalPage'
import { PortalShellContext } from './PortalShellContext'
import { clearHomeComposerSeed, peekHomeComposerSeed } from './homeSessionsStore'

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
    clearHomeComposerSeed()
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

  it('pins builtin SOP skills, opens the case player and brings a case into a new conversation', async () => {
    mocks.token = 'cookie-session'
    renderPage(vi.fn())

    const cards = screen.getAllByRole('article')
    expect(cards[0]).toHaveTextContent('视频提示词诊断与优化')
    expect(cards[0]).toHaveTextContent('置顶')
    expect(cards[0]).toHaveTextContent('内置 SOP')

    fireEvent.click(within(cards[0]).getByRole('button', { name: '查看案例' }))
    expect(await screen.findByText('代表案例')).toBeInTheDocument()
    expect(screen.getByText('雨夜巷口回头镜头', { selector: '.skill-case-player__title' })).toBeInTheDocument()
    expect(screen.getByText('先写主体与动作，再补镜头焦段和运动')).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: '带入新对话' })[0])
    expect(peekHomeComposerSeed()?.prompt).toContain('视频提示词诊断与优化')
  })
})
