// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { MantineProvider } from '@mantine/core'
import { render } from '@testing-library/react'
import type { ModelOption } from '../../../config/models'
import { IntentConfigModal } from './IntentConfigModal'

const catalog = vi.hoisted(() => ({ models: [] as ModelOption[] }))

vi.mock('../../../config/useModelOptions', () => ({
  useModelOptions: () => catalog.models,
}))

const MUSE_IMAGE_MODEL: ModelOption = {
  value: 'muse-image-2.0',
  label: 'muse-image-2.0',
  modelKey: 'muse-image-2.0',
  meta: {
    imageOptions: {
      defaultAspectRatio: '1:1',
      defaultResolution: '1K',
      aspectRatioOptions: ['1:1', '16:9', '9:16'],
      resolutionOptions: [{ value: '1K', label: '原图直出 · 约 250 万像素' }],
    },
  },
}

const SECOND_MODEL: ModelOption = {
  value: 'second-image-display',
  label: 'Second Image',
  modelKey: 'second-image-model',
  meta: {
    imageOptions: {
      defaultImageSize: '2K',
      imageSizeOptions: [
        { value: '1K', label: '1K' },
        { value: '2K', label: '2K' },
      ],
      aspectRatioOptions: ['16:9'],
    },
  },
}

function renderModal(onConfirm = vi.fn(), intent: 'generate_scene_references' | 'generate_shot_placeholders' = 'generate_scene_references') {
  render(
    <MantineProvider env="test">
      <IntentConfigModal opened intent={intent} onConfirm={onConfirm} onCancel={vi.fn()} />
    </MantineProvider>,
  )
  return onConfirm
}

beforeEach(() => {
  catalog.models = [MUSE_IMAGE_MODEL]
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('IntentConfigModal catalog-driven generation settings', () => {
  it('shows only the resolutions supported by the selected model and submits the real default', () => {
    const onConfirm = renderModal()
    expect(document.querySelector('.intent-config-modal .mantine-Modal-content')).not.toBeNull()
    expect(document.querySelector('.intent-config-modal .intent-config-modal-submit-button')).not.toBeNull()
    const resolution = screen.getByLabelText('分辨率', { selector: 'input' })
    expect(resolution).not.toBeDisabled()
    expect(resolution).toHaveValue('1K · 原图直出 · 约 250 万像素')

    fireEvent.click(resolution)
    expect(screen.getByRole('option', { name: '1K · 原图直出 · 约 250 万像素' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: '2K' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: '4K' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '开始生成' }))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({
      imageModel: 'muse-image-2.0',
      imageSize: '1K',
      imageAspect: '1:1',
    }))
  })

  it('switches the available resolutions when the selected model changes', () => {
    catalog.models = [MUSE_IMAGE_MODEL, SECOND_MODEL]
    const onConfirm = renderModal()

    fireEvent.click(screen.getByLabelText('图片模型', { selector: 'input' }))
    fireEvent.click(screen.getByRole('option', { name: /Second Image/ }))

    const resolution = screen.getByLabelText('分辨率', { selector: 'input' })
    expect(resolution).toHaveValue('2K')
    fireEvent.click(resolution)
    expect(screen.getByRole('option', { name: '1K' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '2K' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: '4K' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '开始生成' }))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({
      imageModel: 'second-image-model',
      imageSize: '2K',
      imageAspect: '16:9',
    }))
  })

  it('disables size controls and omits undeclared specs for a model without capability metadata', () => {
    catalog.models = [{ value: 'plain-image', label: 'plain-image', modelKey: 'plain-image' }]
    const onConfirm = renderModal()

    expect(screen.getByLabelText('分辨率', { selector: 'input' })).toBeDisabled()
    expect(screen.getByLabelText('比例', { selector: 'input' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '开始生成' }))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ imageModel: 'plain-image' }))
    const submitted = onConfirm.mock.calls[0]?.[0] as Record<string, unknown>
    expect(submitted).not.toHaveProperty('imageSize')
    expect(submitted).not.toHaveProperty('imageAspect')
  })

  it('defaults shot placeholders to the model 16:9 aspect when supported', () => {
    const onConfirm = renderModal(undefined, 'generate_shot_placeholders')

    expect(screen.getByLabelText('比例', { selector: 'input' })).toHaveValue('16:9')
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({
      imageModel: 'muse-image-2.0',
      imageSize: '1K',
      imageAspect: '16:9',
    }))
  })
})
