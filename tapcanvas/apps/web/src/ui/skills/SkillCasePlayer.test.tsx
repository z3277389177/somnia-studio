// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SkillCasePlayer } from './SkillCasePlayer'
import type { BuiltinSopSkillCase } from './builtinSopSkills'

const cases: BuiltinSopSkillCase[] = [
  {
    id: 'case-1',
    title: '案例一',
    summary: '第一个案例摘要',
    mediaKind: 'image',
    mediaUrl: '/skill-cases/covers/01.jpg',
    craftNotes: ['要点 A', '要点 B'],
    prompt: '提示词一',
  },
  {
    id: 'case-2',
    title: '案例二',
    summary: '第二个案例摘要',
    mediaKind: 'video',
    mediaUrl: '/skill-cases/cases/demo.mp4',
    posterUrl: '/skill-cases/covers/02.jpg',
    craftNotes: ['要点 C'],
    prompt: '提示词二',
  },
]

afterEach(cleanup)

describe('SkillCasePlayer', () => {
  it('switches cases and emits bring-to-chat for the active case', () => {
    const onBring = vi.fn()
    render(
      <SkillCasePlayer
        skillName="视频提示词诊断与优化"
        cases={cases}
        favorited={false}
        onToggleFavorite={vi.fn()}
        onBringToChat={onBring}
      />,
    )

    expect(screen.getByText('案例一', { selector: '.skill-case-player__title' })).toBeInTheDocument()
    expect(screen.getByText('第一个案例摘要')).toBeInTheDocument()
    expect(screen.getByText('要点 A')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: '案例二' }))
    expect(screen.getByText('第二个案例摘要')).toBeInTheDocument()
    expect(document.querySelector('.skill-case-player__video')).toHaveAttribute('src', '/skill-cases/cases/demo.mp4')

    fireEvent.click(screen.getByRole('button', { name: '带入新对话' }))
    expect(onBring).toHaveBeenCalledWith(cases[1])
  })

  it('toggles favorite state and reflects favorited styling', () => {
    const onToggleFavorite = vi.fn()
    const { rerender } = render(
      <SkillCasePlayer
        skillName="分镜导演"
        cases={cases}
        favorited={false}
        onToggleFavorite={onToggleFavorite}
        onBringToChat={vi.fn()}
      />,
    )

    const favorite = screen.getByRole('button', { name: '收藏' })
    expect(favorite).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(favorite)
    expect(onToggleFavorite).toHaveBeenCalledTimes(1)

    rerender(
      <SkillCasePlayer
        skillName="分镜导演"
        cases={cases}
        favorited
        favoriteBusy
        onToggleFavorite={onToggleFavorite}
        onBringToChat={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: '已收藏' })).toBeDisabled()
  })
})
