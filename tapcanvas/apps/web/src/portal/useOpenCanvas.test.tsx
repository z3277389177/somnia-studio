// @vitest-environment jsdom

import React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '../ui/uiStore'
import { useWorkbenchViewStore } from '../canvas/workbench/workbenchViewStore'
import { useOpenCanvas } from './useOpenCanvas'

const mocks = vi.hoisted(() => ({
  upsertProject: vi.fn(),
  writeHomePendingPrompt: vi.fn(),
  spaNavigate: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('../api/server', () => ({ upsertProject: mocks.upsertProject }))
vi.mock('../utils/homePendingPrompt', () => ({ writeHomePendingPrompt: mocks.writeHomePendingPrompt }))
vi.mock('../utils/spaNavigate', () => ({ spaNavigate: mocks.spaNavigate }))
vi.mock('../ui/toast', () => ({ toast: mocks.toast }))
vi.mock('../auth/store', () => ({ useAuth: (selector: (state: { token: string | null }) => unknown) => selector({ token: 'cookie-session' }) }))
vi.mock('../ui/team/activeTeam', () => ({ useActiveTeamId: () => 'personal_user-1' }))
vi.mock('../utils/useRouteNavigationLease', () => ({ useRouteNavigationLease: () => () => ({ isCurrent: () => true }) }))

function Probe(): JSX.Element {
  const { creating, openCanvas, openProject } = useOpenCanvas({ onRequestLogin: vi.fn() })
  return (
    <>
      <span data-testid="creating">{String(creating)}</span>
      <button type="button" onClick={() => void openCanvas('一句话成片指令', [], { name: '雨夜古巷', requiredSkills: ['tapcanvas-video-workflow'] })}>idea</button>
      <button type="button" onClick={() => void openCanvas('', [], { name: '小说按章成片', panel: 'asset-catalog' })}>novel-new</button>
      <button type="button" onClick={() => void openCanvas('参考图续画', ['http://localhost:41000/assets/local/uploads/user/u/ref.png'], { name: '参考图画布' })}>refs</button>
      <button type="button" onClick={() => openProject('p1', { panel: 'one-click-film' })}>script</button>
      <button type="button" onClick={() => openProject('p1', { panel: 'one-click-film', chapterId: 'c1' })}>chapter</button>
      <button type="button" onClick={() => openProject('p2', { panel: 'asset-catalog' })}>novel-existing</button>
    </>
  )
}

describe('useOpenCanvas', () => {
  beforeEach(() => {
    mocks.upsertProject.mockReset()
    mocks.upsertProject.mockResolvedValue({ id: 'p-new', name: 'x', createdAt: 'now', updatedAt: 'now' })
    mocks.writeHomePendingPrompt.mockReset()
    mocks.spaNavigate.mockReset()
    useUIStore.setState({ activePanel: null, assetManagerOpen: false, assetManagerTab: 'canvas' })
    useWorkbenchViewStore.setState({ view: 'canvas' })
  })

  afterEach(() => cleanup())

  it('passes required skills through the pending-prompt bridge when creating a canvas', async () => {
    const view = render(<Probe />)
    await act(async () => { view.getByText('idea').click() })

    expect(mocks.upsertProject).toHaveBeenCalledWith({ name: '雨夜古巷', teamId: 'personal_user-1' })
    expect(mocks.writeHomePendingPrompt).toHaveBeenCalledWith('p-new', '一句话成片指令', ['tapcanvas-video-workflow'], [])
    expect(mocks.spaNavigate).toHaveBeenCalledWith('/studio?projectId=p-new&ownerType=project&ownerId=p-new')
    expect(view.getByTestId('creating').textContent).toBe('false')
  })

  it('passes reference image urls through the pending-prompt bridge', async () => {
    const view = render(<Probe />)
    await act(async () => { view.getByText('refs').click() })

    expect(mocks.writeHomePendingPrompt).toHaveBeenCalledWith(
      'p-new',
      '参考图续画\n\n参考图：\nhttp://localhost:41000/assets/local/uploads/user/u/ref.png',
      [],
      ['http://localhost:41000/assets/local/uploads/user/u/ref.png'],
    )
  })

  it('opens the asset catalog drawer when launching a new canvas for novel-by-chapter', async () => {
    const view = render(<Probe />)
    await act(async () => { view.getByText('novel-new').click() })

    expect(mocks.writeHomePendingPrompt).not.toHaveBeenCalled()
    expect(useUIStore.getState()).toMatchObject({ assetManagerOpen: true, assetManagerTab: 'catalog' })
    expect(useUIStore.getState().activePanel).toBeNull()
    expect(mocks.spaNavigate).toHaveBeenCalledWith('/studio?projectId=p-new&ownerType=project&ownerId=p-new')
  })

  it('opens an existing canvas with the one-click film dock on the canvas view', () => {
    useWorkbenchViewStore.getState().setView('workbench')
    const view = render(<Probe />)
    view.getByText('script').click()

    expect(mocks.upsertProject).not.toHaveBeenCalled()
    expect(useWorkbenchViewStore.getState().view).toBe('canvas')
    expect(useUIStore.getState().activePanel).toBe('one-click-film')
    expect(mocks.spaNavigate).toHaveBeenCalledWith('/studio?projectId=p1&ownerType=project&ownerId=p1')
  })

  it('deep-links into a chapter canvas with the film dock', () => {
    const view = render(<Probe />)
    view.getByText('chapter').click()

    expect(useUIStore.getState().activePanel).toBe('one-click-film')
    expect(mocks.spaNavigate).toHaveBeenCalledWith('/projects/p1/chapters/c1/canvas')
  })

  it('opens the asset catalog on an existing canvas without creating anything', () => {
    const view = render(<Probe />)
    view.getByText('novel-existing').click()

    expect(mocks.upsertProject).not.toHaveBeenCalled()
    expect(useUIStore.getState()).toMatchObject({ assetManagerOpen: true, assetManagerTab: 'catalog' })
    expect(mocks.spaNavigate).toHaveBeenCalledWith('/studio?projectId=p2&ownerType=project&ownerId=p2')
  })

  it('toasts and stays put when the canvas cannot be created', async () => {
    mocks.upsertProject.mockRejectedValue(new Error('quota'))
    const view = render(<Probe />)
    await act(async () => { view.getByText('novel-new').click() })

    expect(mocks.toast).toHaveBeenCalledWith('quota', 'error')
    expect(mocks.spaNavigate).not.toHaveBeenCalled()
    expect(useUIStore.getState().assetManagerOpen).toBe(false)
  })
})
