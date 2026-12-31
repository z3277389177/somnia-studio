// @vitest-environment jsdom
import React from 'react'
import '@testing-library/jest-dom/vitest'
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Node } from '@xyflow/react'
import {
  getActiveProjectLookBible,
  getProjectCinematicCamera,
  getProjectStyleImages,
  listMaterialAssets,
  listProjectChapters,
  setProjectStyleImages,
  updateChapter,
  type MaterialAssetDto,
} from '../../../api/server'
import { useRFStore } from '../../store'
import { useChatCommandStore } from '../../../ui/chat/chatCommandStore'
import { useUIStore } from '../../../ui/uiStore'
import { runNodeDagToTarget } from '../../../runner/dag'
import { saveCurrentCanvasSnapshot } from '../../persistence/saveCurrentCanvasSnapshot'
import VisualDirectionStudio from './VisualDirectionStudio'

const { openConfirmModal } = vi.hoisted(() => ({ openConfirmModal: vi.fn() }))

vi.mock('@mantine/modals', () => ({
  ModalsProvider: ({ children }: { children: React.ReactNode }) => children,
  openConfirmModal,
}))

vi.mock('../../../api/server', () => ({
  listMaterialAssets: vi.fn(),
  getActiveProjectLookBible: vi.fn(),
  listProjectChapters: vi.fn(),
  updateChapter: vi.fn(),
  listLlmNodePresets: vi.fn().mockResolvedValue([]),
  getProjectStyleImages: vi.fn(),
  setProjectStyleImages: vi.fn(),
  getProjectCinematicCamera: vi.fn(),
}))

vi.mock('../../../config/useModelOptions', () => ({
  useModelOptionsState: () => ({
    options: [{ value: 'gpt-image-2', label: 'gpt-image-2' }],
    loading: false,
    error: null,
    retry: vi.fn(),
  }),
}))

vi.mock('../../../domain/resource-runtime/components/ManagedImage', () => ({
  ManagedImage: ({ alt }: { alt?: string }) => <div className="managed-image-test-double">{alt}</div>,
}))

vi.mock('../../../runner/dag', () => ({ runNodeDagToTarget: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../../persistence/saveCurrentCanvasSnapshot', () => ({ saveCurrentCanvasSnapshot: vi.fn().mockResolvedValue(true) }))

const IDENTITY_BOARD_SPEC = {
  layout: 'identity_board_four_view',
  faceViews: ['front', 'profile'],
  fullBodyViews: ['front', 'back'],
  crossViewConsistency: true,
  referenceRoleIsolation: true,
  neutralReferenceBackground: true,
  readableTextVisible: true,
  brandingVisible: false,
  neutralBaseState: true,
  canonicalNameVisible: false,
  ipSafeOriginal: true,
}

function asset(
  id: string,
  kind: MaterialAssetDto['kind'],
  name: string,
  data: Record<string, unknown>,
): MaterialAssetDto {
  return {
    id,
    projectId: 'project-1',
    scope: 'project',
    kind,
    name,
    currentVersion: 1,
    latestVersion: { id: `${id}-v1`, assetId: id, projectId: 'project-1', version: 1, data, note: null, createdAt: '2026-12-30T00:00:00.000Z' },
    createdAt: '2026-12-30T00:00:00.000Z',
    updatedAt: '2026-12-30T00:00:00.000Z',
  }
}

const ASSETS: MaterialAssetDto[] = [
  asset('anchor-1', 'character', '沈青', {
    imageUrl: 'https://cdn.example.invalid/anchor.png',
    characterAssetRole: 'identity_anchor',
    roleName: '沈青',
    approvalStatus: 'approved',
    identityAnchors: ['银色发簪'],
    prohibitedDrift: ['不得改变发色'],
    identityBoardSpec: IDENTITY_BOARD_SPEC,
  }),
  asset('variant-1', 'character', '沈青', {
    imageUrl: 'https://cdn.example.invalid/variant.png',
    characterAssetRole: 'state_variant',
    roleName: '沈青',
    stateKey: 'rain',
    stateDescription: '雨夜湿发',
  }),
  asset('style-1', 'style', '低饱和胶片', {
    imageUrl: 'https://cdn.example.invalid/film.png',
    prompt: '低饱和胶片颗粒',
  }),
]

const CANVAS_NODE: Node = {
  id: 'img-1',
  type: 'taskNode',
  position: { x: 0, y: 0 },
  data: { kind: 'image', status: 'success', imageUrl: 'https://cdn.example.invalid/canvas-a.png', imageResults: [{ url: 'https://cdn.example.invalid/canvas-a.png' }] },
}

function renderStudio() {
  return render(
    <MantineProvider>
      <VisualDirectionStudio />
    </MantineProvider>,
  )
}

describe('VisualDirectionStudio', () => {
  beforeEach(() => {
    useRFStore.getState().reset()
    useRFStore.setState({ nodes: [CANVAS_NODE], edges: [] })
    useUIStore.setState({
      activePanel: 'visual-direction-studio',
      currentProject: { id: 'project-1', name: '定妆板测试项目' },
      currentChapter: null,
      viewOnly: false,
    })
    useChatCommandStore.setState({ dispatchSend: vi.fn() } as never)
    vi.mocked(listMaterialAssets).mockResolvedValue(ASSETS)
    vi.mocked(getActiveProjectLookBible).mockResolvedValue(null)
    vi.mocked(listProjectChapters).mockResolvedValue([])
    vi.mocked(updateChapter).mockResolvedValue({ id: 'chapter-1', styleProfileOverride: null } as never)
    vi.mocked(getProjectStyleImages).mockResolvedValue({ styleImages: [], styleLock: null })
    vi.mocked(getProjectCinematicCamera).mockResolvedValue(null)
    vi.mocked(setProjectStyleImages).mockResolvedValue({ styleImages: [], styleLock: null })
    vi.mocked(runNodeDagToTarget).mockResolvedValue(undefined)
    vi.mocked(saveCurrentCanvasSnapshot).mockResolvedValue(true)
    openConfirmModal.mockReset()
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    useRFStore.getState().reset()
    useUIStore.setState({ activePanel: null, currentProject: null, currentChapter: null })
  })

  it('opens an illustrated asset first and still allows selection of a text-only anchor', async () => {
    const textOnly = asset('brief', 'character', '沈青', {
      characterAssetRole: 'identity_anchor', roleName: '沈青', identityAnchors: ['文字设定'],
    })
    vi.mocked(listMaterialAssets).mockResolvedValue([textOnly, ...ASSETS])
    renderStudio()
    expect(await screen.findByText('银色发簪')).toBeInTheDocument()
    const thumbs = document.querySelectorAll('.vds-thumb')
    expect(thumbs[1]).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(thumbs[0])
    expect(await screen.findByText('文字设定')).toBeInTheDocument()
  })

  it('shows the casting board with the four-view contract and switches character states', async () => {
    renderStudio()

    const rail = await screen.findByRole('listbox', { name: '角色' })
    expect(within(rail).getByRole('option', { name: /沈青/ })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByText('四视图定妆合同')).toBeInTheDocument()
    expect(screen.getByText('面部 · 侧面')).toBeInTheDocument()
    expect(screen.getByText('全身 · 背面')).toBeInTheDocument()
    expect(screen.getByText('银色发簪')).toBeInTheDocument()
    expect(screen.getByText('不得改变发色')).toBeInTheDocument()
    expect(screen.getByText('已确认')).toBeInTheDocument()

    fireEvent.click(screen.getByText('变装'))
    expect(await screen.findByText('rain · 雨夜湿发')).toBeInTheDocument()
    expect(screen.queryByText('四视图定妆合同')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '应用到画布' }))
    await waitFor(() => {
      const created = useRFStore.getState().nodes.find((node) => node.data.sourceMaterialAssetId === 'variant-1')
      expect(created?.data.characterAssetRole).toBe('state_variant')
      expect(created?.data.roleName).toBe('沈青')
    })
  })

  it('compares visual directions side by side and reuses existing canvas results', async () => {
    renderStudio()

    fireEvent.click(screen.getByText('视觉方向'))
    const tray = await screen.findByRole('group', { name: '视觉方向候选' })
    const candidates = await within(tray).findAllByRole('button')
    expect(candidates).toHaveLength(2)

    expect(screen.getByText('从上方选择最多 4 个方案并排对比')).toBeInTheDocument()
    fireEvent.click(candidates[0])
    fireEvent.click(candidates[1])
    expect(await screen.findByRole('button', { name: '方案 1：节点 image' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '方案 2：低饱和胶片' })).toBeInTheDocument()
    expect(screen.getByText('锁定为项目风格')).toBeInTheDocument()
  })

  it('locks the focused direction as the project style through the existing style lock contract', async () => {
    renderStudio()

    fireEvent.click(screen.getByText('视觉方向'))
    const tray = await screen.findByRole('group', { name: '视觉方向候选' })
    const candidates = await within(tray).findAllByRole('button')
    fireEvent.click(candidates[1])
    fireEvent.click(await screen.findByRole('button', { name: '锁定为项目风格' }))

    await waitFor(() => {
      expect(setProjectStyleImages).toHaveBeenCalledWith('project-1', ['https://cdn.example.invalid/film.png'], {
        styleId: 'visual-direction:material:style-1',
        styleName: '低饱和胶片',
        stylePrompt: '低饱和胶片颗粒',
      })
    })
    expect(updateChapter).not.toHaveBeenCalled()
    expect(useChatCommandStore.getState().dispatchSend).not.toHaveBeenCalled()
  })

  it('locks the direction as the chapter style only inside a chapter canvas', async () => {
    useUIStore.setState({ currentChapter: { projectId: 'project-1', bookId: null, chapterId: 'chapter-1' } })
    vi.mocked(listProjectChapters).mockResolvedValue([{ id: 'chapter-1', styleProfileOverride: null }] as never)
    renderStudio()

    fireEvent.click(screen.getByText('视觉方向'))
    const tray = await screen.findByRole('group', { name: '视觉方向候选' })
    fireEvent.click((await within(tray).findAllByRole('button'))[1])
    fireEvent.click(within(document.querySelector('.vds-lock__target') as HTMLElement).getByText('本章风格'))
    fireEvent.click(await screen.findByRole('button', { name: '锁定为本章风格' }))

    await waitFor(() => {
      expect(updateChapter).toHaveBeenCalledWith('chapter-1', {
        styleProfileOverride: {
          styleId: 'visual-direction:material:style-1',
          styleName: '低饱和胶片',
          stylePrompt: '低饱和胶片颗粒',
          referenceImages: ['https://cdn.example.invalid/film.png'],
        },
      })
    })
    expect(setProjectStyleImages).not.toHaveBeenCalled()
  })

  it('hands the direction document to the look bible compiler instead of writing a look bible directly', async () => {
    renderStudio()

    fireEvent.click(screen.getByText('视觉方向'))
    const tray = await screen.findByRole('group', { name: '视觉方向候选' })
    fireEvent.click((await within(tray).findAllByRole('button'))[1])
    fireEvent.click(within(document.querySelector('.vds-lock__target') as HTMLElement).getByText('视觉圣经'))
    fireEvent.click(await screen.findByRole('button', { name: '编译为项目视觉圣经' }))

    await waitFor(() => {
      const source = useRFStore.getState().nodes.find((node) => node.data.semanticKind === 'projectLookBible')
      expect(source?.data).toMatchObject({ kind: 'text', productionLayer: 'anchors', sourceKind: 'pasted_text' })
      expect(String(source?.data.content)).toContain('# 项目视觉方向｜低饱和胶片')
      expect(useChatCommandStore.getState().dispatchSend).toHaveBeenCalledWith(expect.objectContaining({
        displayText: '应用视觉方向：低饱和胶片',
        requiredSkills: ['tapcanvas-style-pack'],
        executionToolPolicy: {
          mode: 'restricted',
          allowedTools: ['tapcanvas_project_look_bible_get', 'tapcanvas_project_look_bible_confirm'],
        },
      }))
    })
    expect(setProjectStyleImages).not.toHaveBeenCalled()
    expect(updateChapter).not.toHaveBeenCalled()
  })

  it('runs a controlled comparison through the existing imageEdit node contract', async () => {
    openConfirmModal.mockImplementation((props: { onConfirm: () => void }) => { props.onConfirm() })
    renderStudio()

    fireEvent.click(screen.getByText('视觉方向'))
    const tray = await screen.findByRole('group', { name: '视觉方向候选' })
    fireEvent.click((await within(tray).findAllByRole('button'))[1])
    fireEvent.click(await screen.findByRole('button', { name: '生成对比图 · 1 张' }))

    await waitFor(() => {
      const compareNode = useRFStore.getState().nodes.find((node) => node.data.visualDirectionCompare)
      expect(compareNode?.data).toMatchObject({
        kind: 'imageEdit',
        imageModel: 'gpt-image-2',
        referenceImages: ['https://cdn.example.invalid/anchor.png'],
        characterAssetRole: 'design_candidate',
        productionEligible: false,
      })
      expect(runNodeDagToTarget).toHaveBeenCalledWith(compareNode?.id, expect.any(Function), expect.any(Function), { concurrency: 1 })
    })
    const anchorNode = useRFStore.getState().nodes.find((node) => node.data.sourceMaterialAssetId === 'anchor-1')
    expect(anchorNode).toBeDefined()
    expect(useRFStore.getState().edges.some((edge) => edge.source === anchorNode?.id)).toBe(true)
  })
})
