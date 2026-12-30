// @vitest-environment jsdom

import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaterialAssetDto } from '../../api/server'

const mocks = vi.hoisted(() => ({
  listMaterialAssets: vi.fn(),
}))

vi.mock('../../api/server', () => ({
  listMaterialAssets: mocks.listMaterialAssets,
}))

import { LockedAssetSummary } from './LockedAssetSummary'

const assets: MaterialAssetDto[] = [
  {
    id: 'char-1',
    projectId: '',
    scope: 'personal',
    kind: 'character',
    name: '夜班女刑警',
    currentVersion: 1,
    latestVersion: {
      id: 'v-1',
      assetId: 'char-1',
      projectId: '',
      version: 1,
      data: {
        imageUrl: 'https://cdn.example.com/char.png',
        characterAssetRole: 'identity_anchor',
        approvalStatus: 'approved',
        identityAnchors: ['短发', '长风衣'],
      },
      note: null,
      createdAt: '2026-12-24T03:00:00.000Z',
    },
    createdAt: '2026-12-24T03:00:00.000Z',
    updatedAt: '2026-12-24T03:00:00.000Z',
  },
  {
    id: 'style-1',
    projectId: '',
    scope: 'personal',
    kind: 'style',
    name: '冷色胶片',
    currentVersion: 1,
    latestVersion: {
      id: 'v-2',
      assetId: 'style-1',
      projectId: '',
      version: 1,
      data: { imageUrl: 'https://cdn.example.com/style.png', approvalStatus: 'approved' },
      note: null,
      createdAt: '2026-12-24T03:00:00.000Z',
    },
    createdAt: '2026-12-24T03:00:00.000Z',
    updatedAt: '2026-12-24T03:00:00.000Z',
  },
]

beforeEach(() => {
  mocks.listMaterialAssets.mockResolvedValue(assets)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('LockedAssetSummary', () => {
  it('shows the locked style and character cards with Chinese labels', async () => {
    render(
      <LockedAssetSummary
        active
        style={{ styleId: 'material:style-1', styleName: '冷色胶片', referenceImageUrl: null, stylePrompt: '' }}
      />,
    )

    await waitFor(() => expect(screen.getByText('夜班女刑警')).toBeInTheDocument())
    expect(screen.getByRole('region', { name: '已锁定资产' })).toBeInTheDocument()
    expect(screen.getByText('风格 · 已确认')).toBeInTheDocument()
    expect(screen.getByText('冷色胶片')).toBeInTheDocument()
    expect(screen.getByText('主身份锚 · 已确认')).toBeInTheDocument()
  })

  it('stays empty when nothing is locked and does not fetch while inactive', () => {
    const { container } = render(<LockedAssetSummary active={false} style={null} />)
    expect(container).toBeEmptyDOMElement()
    expect(mocks.listMaterialAssets).not.toHaveBeenCalled()
  })
})
