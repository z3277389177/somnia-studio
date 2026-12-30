// @vitest-environment jsdom
import React from 'react'
import { MantineProvider } from '@mantine/core'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getCapabilityBay = vi.hoisted(() => vi.fn())
vi.mock('../../api/server', () => ({ getCapabilityBay }))

import { useProjectRoleSkillConfigStore } from '../../ui/chat/roleSkillConfigStore'
import { FilmSkillLoadoutModal, mergeFilmSkillOptions } from './FilmSkillLoadoutModal'

describe('mergeFilmSkillOptions', () => {
  it('项目技能优先、同 key 去重、全局技能只保留用户未停用的', () => {
    const options = mergeFilmSkillOptions({
      baySkills: [
        { key: 'tapcanvas-screenwriter', name: '编剧', description: '', logoUrl: null, enabled: true },
        { key: 'tapcanvas-dramatic-adapter', name: '戏剧改编', description: 'd', logoUrl: 'x.png', enabled: true },
        { key: 'disabled-skill', name: '已停用', description: '', logoUrl: null, enabled: false },
      ],
      projectAssignments: [{ roleName: '编剧', skillKey: 'tapcanvas-screenwriter', skillName: '编剧（项目）' }],
    })
    expect(options).toEqual([
      { key: 'tapcanvas-screenwriter', name: '编剧（项目）', description: '', logoUrl: null, scope: 'project', roleName: '编剧' },
      { key: 'tapcanvas-dramatic-adapter', name: '戏剧改编', description: 'd', logoUrl: 'x.png', scope: 'global' },
    ])
  })

  it('没有 skillKey 的自定义角色技能不可装配，直接跳过', () => {
    expect(mergeFilmSkillOptions({ baySkills: [], projectAssignments: [{ roleName: '导演', skillName: '自定义内容' }] })).toEqual([])
  })
})

describe('FilmSkillLoadoutModal', () => {
  beforeEach(() => {
    getCapabilityBay.mockReset()
    useProjectRoleSkillConfigStore.setState({
      byProjectId: {
        'proj-1': {
          kind: 'projectAgentRoleSkills',
          version: 1,
          assignments: {
            writer: { roleId: 'writer', roleName: '编剧', source: 'system', skillKey: 'tapcanvas-dramatic-adapter', skillName: '戏剧改编' },
          },
        },
      },
      loadedProjectIds: { 'proj-1': true },
      loadingProjectIds: {},
    })
  })

  it('列出项目技能与全局技能，确认时只返回当前列表里存在的 key', async () => {
    getCapabilityBay.mockResolvedValue({
      skills: [
        { id: '1', key: 'tapcanvas-video-prompt-writer', name: '视频提示词', description: null, logoUrl: null, category: '系统技能', enabled: true, disabledReason: null, replacedByCapabilityId: null },
        { id: '2', key: 'gone', name: '已消失', description: null, logoUrl: null, category: '系统技能', enabled: false, disabledReason: 'user', replacedByCapabilityId: null },
      ],
    })
    const onConfirm = vi.fn()
    render(
      <MantineProvider env="test">
        <FilmSkillLoadoutModal opened projectId="proj-1" selectedKeys={['gone']} onClose={vi.fn()} onConfirm={onConfirm} />
      </MantineProvider>,
    )
    expect(await screen.findByText('编剧 · 戏剧改编')).toBeInTheDocument()
    expect(screen.getByText('视频提示词')).toBeInTheDocument()
    expect(screen.queryByText('已消失')).not.toBeInTheDocument()
    expect(screen.getByText('已装配 0 / 20')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: /编剧 · 戏剧改编/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /视频提示词/ }))
    fireEvent.click(screen.getByRole('button', { name: '保存装配' }))
    expect(onConfirm).toHaveBeenCalledWith(['tapcanvas-dramatic-adapter', 'tapcanvas-video-prompt-writer'])
  })

  it('全局技能加载失败时显示原因，项目技能仍可装配', async () => {
    getCapabilityBay.mockRejectedValue(new Error('网络异常'))
    const onConfirm = vi.fn()
    render(
      <MantineProvider env="test">
        <FilmSkillLoadoutModal opened projectId="proj-1" selectedKeys={[]} onClose={vi.fn()} onConfirm={onConfirm} />
      </MantineProvider>,
    )
    expect(await screen.findByText('网络异常')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('checkbox', { name: /编剧 · 戏剧改编/ }))
    fireEvent.click(screen.getByRole('button', { name: '保存装配' }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(['tapcanvas-dramatic-adapter']))
  })
})
