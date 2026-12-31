// @vitest-environment jsdom

import React from 'react'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithMantine } from '../../_test/authTestRender'
import type { ProjectDto } from '../api/server'
import { HomeFilmLauncher } from './HomeFilmLauncher'

const mocks = vi.hoisted(() => ({ listProjectChapters: vi.fn() }))

vi.mock('../api/server', () => ({ listProjectChapters: mocks.listProjectChapters }))

const projects: ProjectDto[] = [
  { id: 'p1', name: '国风漫剧', createdAt: 'now', updatedAt: 'now' },
  { id: 'p2', name: '雨夜侦探', createdAt: 'now', updatedAt: 'now' },
]

function renderLauncher(patch: Partial<React.ComponentProps<typeof HomeFilmLauncher>> = {}) {
  const onLaunch = vi.fn()
  const onClose = vi.fn()
  const view = renderWithMantine(<HomeFilmLauncher opened initialIdea="雨夜古巷" projects={projects} busy={false} onClose={onClose} onLaunch={onLaunch} {...patch} />)
  return { ...view, onLaunch, onClose }
}

describe('HomeFilmLauncher', () => {
  beforeEach(() => {
    mocks.listProjectChapters.mockReset()
  })

  afterEach(() => cleanup())

  it('renders nothing while closed', () => {
    renderLauncher({ opened: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers the four film sources and launches a one-line film with the composer draft', () => {
    const { onLaunch } = renderLauncher()

    expect(screen.getAllByRole('tab')).toHaveLength(4)
    expect(screen.getByRole('tab', { name: '一句话' }).getAttribute('aria-selected')).toBe('true')
    const idea = screen.getByRole('textbox', { name: '一句话故事或画面描述' }) as HTMLTextAreaElement
    expect(idea.value).toBe('雨夜古巷')

    fireEvent.change(screen.getByRole('combobox', { name: '画幅' }), { target: { value: '9:16' } })
    fireEvent.click(screen.getByRole('button', { name: '开始成片' }))

    expect(onLaunch).toHaveBeenCalledWith({ source: 'idea', idea: '雨夜古巷', aspectRatio: '9:16' })
  })

  it('blocks an empty one-line film', () => {
    const { onLaunch } = renderLauncher({ initialIdea: '' })

    expect((screen.getByRole('button', { name: '开始成片' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.submit(document.querySelector('.somnia-film') as HTMLFormElement)
    expect(onLaunch).not.toHaveBeenCalled()
  })

  it('lets novel-by-chapter start on a new canvas or an existing one', () => {
    const { onLaunch } = renderLauncher()

    fireEvent.click(screen.getByRole('tab', { name: '小说按章' }))
    const select = screen.getByRole('combobox', { name: '选择画布' }) as HTMLSelectElement
    expect(select.value).toBe('__new__')
    expect(screen.getByRole('option', { name: '新建画布' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '去上传小说' }))
    expect(onLaunch).toHaveBeenLastCalledWith({ source: 'novel', projectId: null })

    fireEvent.change(select, { target: { value: 'p2' } })
    fireEvent.click(screen.getByRole('button', { name: '去上传小说' }))
    expect(onLaunch).toHaveBeenLastCalledWith({ source: 'novel', projectId: 'p2' })
  })

  it('defaults canvas-script to the most recent canvas and requires at least one', () => {
    const { onLaunch } = renderLauncher()
    fireEvent.click(screen.getByRole('tab', { name: '画布剧本' }))
    expect((screen.getByRole('combobox', { name: '选择画布' }) as HTMLSelectElement).value).toBe('p1')
    fireEvent.click(screen.getByRole('button', { name: '打开画布' }))
    expect(onLaunch).toHaveBeenCalledWith({ source: 'script', projectId: 'p1' })

    cleanup()
    const empty = renderLauncher({ projects: [] })
    fireEvent.click(screen.getByRole('tab', { name: '画布剧本' }))
    expect(screen.getByText('还没有画布，先去「我的画布」新建一个')).toBeTruthy()
    expect((screen.getByRole('button', { name: '打开画布' }) as HTMLButtonElement).disabled).toBe(true)
    expect(empty.onLaunch).not.toHaveBeenCalled()
  })

  it('loads chapters for the current-chapter source and launches into the chosen chapter', async () => {
    mocks.listProjectChapters.mockResolvedValue([
      { id: 'c1', projectId: 'p1', index: 1, title: '雨夜来客', sortOrder: 0, status: 'draft' },
      { id: 'c2', projectId: 'p1', index: 2, title: '', sortOrder: 1, status: 'draft' },
    ])
    const { onLaunch } = renderLauncher()

    fireEvent.click(screen.getByRole('tab', { name: '当前章节' }))
    await waitFor(() => expect(mocks.listProjectChapters).toHaveBeenCalledWith('p1'))
    const chapterSelect = screen.getByRole('combobox', { name: '章节' }) as HTMLSelectElement
    await waitFor(() => expect(chapterSelect.value).toBe('c1'))
    expect(screen.getByRole('option', { name: '第 2 章' })).toBeTruthy()

    fireEvent.change(chapterSelect, { target: { value: 'c2' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '进入章节' }))
    })
    expect(onLaunch).toHaveBeenCalledWith({ source: 'chapter', projectId: 'p1', chapterId: 'c2' })
  })

  it('cancels without launching and disables actions while busy', () => {
    const { onClose, onLaunch } = renderLauncher({ busy: true })

    expect((screen.getByRole('button', { name: '开始成片' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '取消' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('tab', { name: '小说按章' }))
    fireEvent.click(screen.getByRole('button', { name: '去上传小说' }))
    expect(onLaunch).not.toHaveBeenCalled()

    cleanup()
    const idle = renderLauncher()
    fireEvent.click(idle.getByRole('button', { name: '取消' }))
    expect(idle.onClose).toHaveBeenCalledTimes(1)
  })
})
