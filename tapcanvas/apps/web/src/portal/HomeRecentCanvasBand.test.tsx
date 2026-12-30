// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectDto } from '../api/server'
import { HomeRecentCanvasBand, filterRecentCanvasProjects } from './HomeRecentCanvasBand'
import type { ProjectLibrary } from './useProjectLibrary'

vi.mock('../domain/resource-runtime/components/ManagedImage', () => ({ ManagedImage: () => null }))
vi.mock('./ProjectCardActionsMenu', () => ({ ProjectCardActionsMenu: () => null }))

function project(id: string, name: string, patch: Partial<ProjectDto> = {}): ProjectDto {
  return { id, name, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z', ...patch }
}

const projects = [
  project('p1', '国风漫剧'),
  project('p2', '团队短片', { access: 'team_edit' }),
  project('p3', '赛博短片', { teamShared: true }),
  project('p4', '雨夜侦探'),
  project('p5', '第五个画布'),
]

function library(patch: Partial<ProjectLibrary> = {}): ProjectLibrary {
  return {
    projects,
    projectCovers: { p1: 'https://cdn.example.com/p1.jpg' },
    loading: false,
    error: '',
    createProject: vi.fn(),
    registerProject: vi.fn(),
    unregisterProject: vi.fn(),
    reload: vi.fn(),
    ...patch,
  }
}

describe('HomeRecentCanvasBand', () => {
  afterEach(() => cleanup())

  it('filters by scope and search, caps at the four most recent canvases', () => {
    expect(filterRecentCanvasProjects(projects, {}, 'all', '').map((entry) => entry.project.id)).toEqual(['p1', 'p2', 'p3', 'p4'])
    expect(filterRecentCanvasProjects(projects, {}, 'collab', '').map((entry) => entry.project.id)).toEqual(['p2', 'p3'])
    expect(filterRecentCanvasProjects(projects, {}, 'personal', '').map((entry) => entry.project.id)).toEqual(['p1', 'p4', 'p5'])
    expect(filterRecentCanvasProjects(projects, {}, 'all', '短片').map((entry) => entry.project.name)).toEqual(['团队短片', '赛博短片'])
    expect(filterRecentCanvasProjects(projects, { p1: 'cover.jpg' }, 'all', '')[0].cover).toBe('cover.jpg')
  })

  it('renders the create card with the four most recent canvases and scope tabs', () => {
    const onOpenProject = vi.fn()
    render(<HomeRecentCanvasBand library={library()} creatingProject={false} onCreateProject={vi.fn()} onOpenProject={onOpenProject} onViewAll={vi.fn()} />)

    const grid = screen.getByRole('region', { name: '画布列表' })
    expect(within(grid).getByRole('button', { name: /新建无限画布/ })).toBeTruthy()
    expect(within(grid).getAllByRole('article')).toHaveLength(4)
    expect(screen.getByText('最近画布')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '协作' }).getAttribute('aria-selected')).toBe('false')

    const firstCard = within(grid).getByRole('article', { name: '画布：国风漫剧' })
    expect(within(firstCard).getByText('国风漫剧')).toBeTruthy()
    expect(within(firstCard).queryByRole('button', { name: /管理画布/ })).toBeNull()
    fireEvent.click(within(firstCard).getByRole('button', { name: /国风漫剧/ }))
    expect(onOpenProject).toHaveBeenCalledWith('p1')
  })

  it('switches scope and search from the band header', () => {
    render(<HomeRecentCanvasBand library={library()} creatingProject={false} onCreateProject={vi.fn()} onOpenProject={vi.fn()} onViewAll={vi.fn()} />)

    fireEvent.click(screen.getByRole('tab', { name: '协作' }))
    expect(screen.getByRole('tab', { name: '协作' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getAllByRole('article')).toHaveLength(2)

    fireEvent.change(screen.getByRole('searchbox', { name: '搜索画布' }), { target: { value: '团队' } })
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.getByText('团队短片')).toBeTruthy()
  })

  it('shows only the create card when there are no canvases', () => {
    const onCreateProject = vi.fn()
    render(<HomeRecentCanvasBand library={library({ projects: [], projectCovers: {} })} creatingProject={false} onCreateProject={onCreateProject} onOpenProject={vi.fn()} onViewAll={vi.fn()} />)

    const grid = screen.getByRole('region', { name: '画布列表' })
    expect(within(grid).queryAllByRole('article')).toHaveLength(0)
    fireEvent.click(within(grid).getByRole('button', { name: /新建无限画布/ }))
    expect(onCreateProject).toHaveBeenCalledTimes(1)
  })

  it('surfaces library errors without blocking the create card', () => {
    const onViewAll = vi.fn()
    render(<HomeRecentCanvasBand library={library({ projects: [], error: '画布加载失败' })} creatingProject={false} onCreateProject={vi.fn()} onOpenProject={vi.fn()} onViewAll={onViewAll} />)

    expect(screen.getByRole('alert').textContent).toBe('画布加载失败')
    fireEvent.click(screen.getByRole('button', { name: /所有画布/ }))
    expect(onViewAll).toHaveBeenCalledTimes(1)
  })
})
