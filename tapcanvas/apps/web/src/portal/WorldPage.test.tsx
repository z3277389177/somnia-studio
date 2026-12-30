// @vitest-environment jsdom

import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaterialAssetDto, WorldInfoPreviewDto, WorldInfoWorkspaceDto } from '../api/server'

const mocks = vi.hoisted(() => ({
  token: 'session' as string | null,
  requestLogin: vi.fn(),
  spaNavigate: vi.fn(),
  toast: vi.fn(),
  getWorldInfoWorkspace: vi.fn(),
  saveWorldInfoEntry: vi.fn(),
  createWorldInfoEntry: vi.fn(),
  deleteWorldInfoEntry: vi.fn(),
  previewWorldInfo: vi.fn(),
  listAiCharacterLibraryCharacters: vi.fn(),
  uploadServerAssetFile: vi.fn(),
}))

vi.mock('../api/server', () => ({
  getWorldInfoWorkspace: mocks.getWorldInfoWorkspace,
  saveWorldInfoEntry: mocks.saveWorldInfoEntry,
  createWorldInfoEntry: mocks.createWorldInfoEntry,
  deleteWorldInfoEntry: mocks.deleteWorldInfoEntry,
  previewWorldInfo: mocks.previewWorldInfo,
  listAiCharacterLibraryCharacters: mocks.listAiCharacterLibraryCharacters,
  uploadServerAssetFile: mocks.uploadServerAssetFile,
}))

vi.mock('../auth/store', () => ({
  useAuth: (selector?: (state: { token: string | null }) => unknown) => {
    const state = { token: mocks.token }
    return selector ? selector(state) : state
  },
}))

vi.mock('./PortalHeader', () => ({ PortalHeader: () => <header data-testid="portal-header" /> }))
vi.mock('./PortalShellContext', () => ({
  usePortalShell: () => ({
    insidePortalShell: true,
    requestLogin: mocks.requestLogin,
    openMobileSidebar: vi.fn(),
  }),
}))
vi.mock('./useProjectLibrary', () => ({
  useProjectLibrary: () => ({
    projects: [{ id: 'p1', name: '雨夜短片', createdAt: 't', updatedAt: 't' }],
    projectCovers: {},
    loading: false,
    error: '',
    createProject: vi.fn(),
    registerProject: vi.fn(),
    unregisterProject: vi.fn(),
    reload: vi.fn(),
  }),
}))
vi.mock('../ui/toast', () => ({ toast: mocks.toast }))
vi.mock('../utils/spaNavigate', () => ({ spaNavigate: mocks.spaNavigate }))

import WorldPage from './WorldPage'

const characterEntry: MaterialAssetDto = {
  id: 'asset-char',
  projectId: 'p1',
  teamId: null,
  folderId: null,
  scope: 'personal',
  kind: 'character',
  name: '李医生',
  favorite: false,
  currentVersion: 1,
  latestVersion: {
    id: 'v1',
    assetId: 'asset-char',
    projectId: 'p1',
    version: 1,
    data: {
      imageUrl: 'https://cdn.example.com/li.png',
      wi: { triggerKeys: ['老李', '李医生'], lockText: '白大褂·金丝眼镜', negativeText: '眼镜反光', tailReinforce: true, priority: 100 },
    },
    note: null,
    createdAt: '2026-12-30T00:00:00.000Z',
  },
  createdAt: '2026-12-30T00:00:00.000Z',
  updatedAt: '2026-12-30T00:00:00.000Z',
}

const sceneEntry: MaterialAssetDto = {
  ...characterEntry,
  id: 'asset-scene',
  kind: 'scene',
  name: '民国客厅',
  latestVersion: {
    id: 'v2',
    assetId: 'asset-scene',
    projectId: 'p1',
    version: 1,
    data: { imageUrl: 'https://cdn.example.com/room.png', wi: { triggerKeys: ['客厅'], lockText: '木质楼梯' } },
    note: null,
    createdAt: '2026-12-30T00:00:00.000Z',
  },
}

const workspace: WorldInfoWorkspaceDto = {
  projectId: 'p1',
  entries: [characterEntry, sceneEntry],
  injectionEnabled: true,
  style: {
    styleImages: ['https://cdn.example.com/style.png'],
    styleLock: { styleId: 'style-1', styleName: '胶片暖调', stylePrompt: '柔和暖光' },
  },
  lookBible: {
    assetId: 'look-1',
    assetName: '视觉圣经',
    revision: 2,
    name: '民国影调',
    summary: '低饱和暖调',
    sectionCount: 3,
    activatedAt: '2026-12-30T00:00:00.000Z',
    sourceNodeId: 'n1',
    sourceFlowId: null,
    sourceChapterId: null,
  },
}

const preview: WorldInfoPreviewDto = {
  prompt: '白大褂·金丝眼镜\n老李走进客厅',
  negativePrompt: '眼镜反光',
  referenceImages: [{ url: 'https://cdn.example.com/li.png', role: 'character', label: '李医生' }],
  hitCount: 1,
  hits: [{ id: 'asset-char', name: '李医生', kind: 'character', hitKey: '老李', constant: false }],
  injectionEnabled: true,
}

beforeEach(() => {
  mocks.token = 'session'
  mocks.getWorldInfoWorkspace.mockResolvedValue(workspace)
  mocks.previewWorldInfo.mockResolvedValue(preview)
  mocks.saveWorldInfoEntry.mockImplementation(async (assetId: string, payload: { name?: string; wi?: Record<string, unknown> }) => ({
    asset: {
      ...characterEntry,
      name: payload.name ?? characterEntry.name,
      currentVersion: 2,
      latestVersion: {
        ...characterEntry.latestVersion!,
        version: 2,
        data: {
          imageUrl: 'https://cdn.example.com/li.png',
          wi: payload.wi ?? {},
        },
      },
    },
  }))
  mocks.createWorldInfoEntry.mockImplementation(async (payload: { name: string; kind: string; imageUrl?: string; wi?: Record<string, unknown> }) => ({
    asset: {
      ...characterEntry,
      id: 'asset-new',
      name: payload.name,
      kind: payload.kind,
      latestVersion: null,
    },
    version: {
      id: 'v-new',
      assetId: 'asset-new',
      projectId: 'p1',
      version: 1,
      data: {
        ...(payload.imageUrl ? { imageUrl: payload.imageUrl } : {}),
        ...(payload.wi ? { wi: payload.wi } : {}),
      },
      note: null,
      createdAt: '2026-12-31T00:00:00.000Z',
    },
  }))
  mocks.deleteWorldInfoEntry.mockResolvedValue(undefined)
  mocks.listAiCharacterLibraryCharacters.mockResolvedValue({
    characters: [{
      id: 'char-1',
      name: '李医生',
      identity_hint: '白大褂医生',
      outfit: '白大褂',
      distinctive_features: '金丝眼镜',
      era: '民国',
      full_body_image_url: 'https://cdn.example.com/lib.png',
      filter_worldview: '民国',
    }],
    total: 1,
    syncState: null,
  })
  mocks.uploadServerAssetFile.mockResolvedValue({ id: 'up-1', name: 'li.png', data: { url: 'https://cdn.example.com/uploaded.png' }, createdAt: 't', updatedAt: 't', userId: 'u1' })
  window.history.replaceState({}, '', '/world')
  window.localStorage.clear()
  mocks.requestLogin.mockReset()
  mocks.spaNavigate.mockReset()
  mocks.toast.mockReset()
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function renderLoaded(): Promise<void> {
  render(<WorldPage />)
  await screen.findByRole('button', { name: /李医生/ })
  await screen.findByLabelText('正向上下文')
}

describe('WorldPage 角色与世界工作台', () => {
  it('未登录时提示登录且不请求工作台数据', () => {
    mocks.token = null
    render(<WorldPage />)
    expect(screen.getByText('登录后管理项目的角色与世界')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    expect(mocks.requestLogin).toHaveBeenCalledTimes(1)
    expect(mocks.getWorldInfoWorkspace).not.toHaveBeenCalled()
  })

  it('展示条目列表、选中条目编辑表单、实时注入预览与风格上下文', async () => {
    await renderLoaded()
    expect(mocks.getWorldInfoWorkspace).toHaveBeenCalledWith('p1')
    expect(screen.getByRole('heading', { name: '角色与世界' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /民国客厅/ })).toBeTruthy()
    expect(screen.getByText('注入已开启')).toBeTruthy()
    expect(screen.getByText('胶片暖调')).toBeTruthy()
    expect(screen.getByText('民国影调 · 第 2 版')).toBeTruthy()
    expect(screen.getByRole('img', { name: '项目风格图' }).getAttribute('src')).toBe('https://cdn.example.com/style.png')

    expect((screen.getByLabelText('名称') as HTMLInputElement).value).toBe('李医生')
    expect((screen.getByLabelText('正向锁定') as HTMLTextAreaElement).value).toBe('白大褂·金丝眼镜')
    expect((screen.getByLabelText('负向提示') as HTMLTextAreaElement).value).toBe('眼镜反光')

    await waitFor(() => {
      expect(mocks.previewWorldInfo).toHaveBeenCalledWith('p1', '主角走进客厅，镜头缓缓推进')
    }, { timeout: 2000 })
    expect(screen.getByLabelText('正向上下文')).toHaveTextContent('老李走进客厅')
    expect(screen.getByLabelText('负向上下文')).toHaveTextContent('眼镜反光')
    expect(document.querySelector('.world-preview__ref img')?.getAttribute('src')).toBe('https://cdn.example.com/li.png')
    expect(screen.getByText('命中「老李」', { exact: false })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /民国客厅/ }))
    await waitFor(() => {
      expect((screen.getByLabelText('名称') as HTMLInputElement).value).toBe('民国客厅')
    })
    const saveButton = screen.getByRole('button', { name: /保存修改/ })
    expect((saveButton as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('正向锁定'), { target: { value: '木质楼梯·暖黄壁灯' } })
    expect((saveButton as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(saveButton)

    await waitFor(() => {
      expect(mocks.saveWorldInfoEntry).toHaveBeenCalledWith('asset-scene', {
        name: '民国客厅',
        imageUrl: 'https://cdn.example.com/room.png',
        wi: {
          triggerKeys: ['客厅'],
          lockText: '木质楼梯·暖黄壁灯',
          constant: false,
          tailReinforce: false,
          priority: 100,
        },
      })
    })
    expect(mocks.toast).toHaveBeenCalledWith('已保存', 'success')
  })

  it('新建条目弹窗提交后写入并选中新条目', async () => {
    await renderLoaded()
    fireEvent.click(screen.getByRole('button', { name: '新建条目' }))
    const dialog = screen.getByRole('dialog', { name: '新建条目' })
    fireEvent.change(within(dialog).getByLabelText('名称'), { target: { value: '旧怀表' } })
    fireEvent.change(within(dialog).getByLabelText('类型'), { target: { value: 'prop' } })
    fireEvent.change(within(dialog).getByLabelText('触发词'), { target: { value: '怀表，金表' } })
    fireEvent.change(within(dialog).getByLabelText('正向锁定'), { target: { value: '黄铜旧怀表' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '创建' }))

    await waitFor(() => {
      expect(mocks.createWorldInfoEntry).toHaveBeenCalledWith({
        projectId: 'p1',
        kind: 'prop',
        name: '旧怀表',
        wi: {
          triggerKeys: ['怀表', '金表'],
          lockText: '黄铜旧怀表',
          constant: false,
          tailReinforce: true,
          priority: 100,
        },
      })
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '新建条目' })).toBeNull()
    })
    expect(screen.getByRole('button', { name: /旧怀表/ })).toBeTruthy()
    expect((screen.getByLabelText('名称') as HTMLInputElement).value).toBe('旧怀表')
  })

  it('从角色库导入时把角色设定落成世界书角色条目', async () => {
    await renderLoaded()
    fireEvent.click(screen.getByRole('button', { name: '从角色库导入' }))
    const dialog = await screen.findByRole('dialog', { name: '从角色库导入' })
    expect(mocks.listAiCharacterLibraryCharacters).toHaveBeenCalledWith({ limit: 200, withTotal: false })
    const importButton = await within(dialog).findByRole('button', { name: /白大褂医生/ })
    fireEvent.click(importButton)

    await waitFor(() => {
      expect(mocks.createWorldInfoEntry).toHaveBeenCalledWith({
        projectId: 'p1',
        kind: 'character',
        name: '白大褂医生',
        imageUrl: 'https://cdn.example.com/lib.png',
        wi: {
          triggerKeys: ['白大褂医生', '李医生'],
          lockText: '白大褂医生 · 白大褂 · 金丝眼镜 · 民国',
          tailReinforce: true,
          priority: 100,
        },
      })
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '从角色库导入' })).toBeNull()
    })
  })

  it('删除条目需要二次确认，确认后从列表移除', async () => {
    await renderLoaded()
    fireEvent.click(screen.getByRole('button', { name: '删除条目' }))
    expect(screen.getByRole('button', { name: /确认删除/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /确认删除/ }))

    await waitFor(() => {
      expect(mocks.deleteWorldInfoEntry).toHaveBeenCalledWith('asset-char')
    })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^李医生/ })).toBeNull()
    })
    expect(mocks.toast).toHaveBeenCalledWith('已删除', 'success')
  })

  it('注入开关关闭时展示提示但仍给出预览上下文', async () => {
    mocks.getWorldInfoWorkspace.mockResolvedValue({ ...workspace, injectionEnabled: false })
    mocks.previewWorldInfo.mockResolvedValue({ ...preview, injectionEnabled: false })
    await renderLoaded()
    expect(screen.getByText('注入开关关闭')).toBeTruthy()
    expect(screen.getByText('开启 WORLD_INFO_INJECT 后生成时生效')).toBeTruthy()
  })
})
