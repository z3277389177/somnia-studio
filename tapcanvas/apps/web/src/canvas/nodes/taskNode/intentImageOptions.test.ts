import { describe, expect, it } from 'vitest'
import type { ModelOption } from '../../../config/models'
import { resolveIntentImageControls } from './intentImageOptions'

function model(overrides: Partial<ModelOption> = {}): ModelOption {
  return {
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
    ...overrides,
  }
}

describe('resolveIntentImageControls', () => {
  it('derives only real catalog resolutions and aspects with the model default', () => {
    const controls = resolveIntentImageControls(model(), { intent: 'generate_scene_references' })

    expect(controls.modelKey).toBe('muse-image-2.0')
    expect(controls.resolutionOptions).toEqual([
      { value: '1K', label: '1K · 原图直出 · 约 250 万像素' },
    ])
    expect(controls.defaultResolution).toBe('1K')
    expect(controls.aspectRatioOptions.map((option) => option.value)).toEqual(['1:1', '16:9', '9:16'])
    expect(controls.defaultAspectRatio).toBe('1:1')
  })

  it('uses explicit imageSizeOptions defaults when the catalog declares them', () => {
    const controls = resolveIntentImageControls(model({
      meta: {
        imageOptions: {
          imageSizeOptions: [
            { value: '1K', label: '1K' },
            { value: '2K', label: '2K' },
          ],
          defaultImageSize: '2K',
          aspectRatioOptions: ['16:9'],
        },
      },
    }))

    expect(controls.resolutionOptions.map((option) => option.value)).toEqual(['1K', '2K'])
    expect(controls.defaultResolution).toBe('2K')
    expect(controls.defaultAspectRatio).toBe('16:9')
  })

  it('prefers 16:9 for shot placeholders when the model supports it', () => {
    expect(resolveIntentImageControls(model(), { intent: 'generate_shot_placeholders' }).defaultAspectRatio).toBe('16:9')
  })

  it('surfaces the executable request model key when it differs from the display alias', () => {
    const controls = resolveIntentImageControls(model({
      value: 'muse-image-2.0-display',
      label: 'Muse Image 2.0',
      modelKey: 'muse-image-2.0',
    }))

    expect(controls.modelKey).toBe('muse-image-2.0')
  })

  it('keeps unsupported options empty when the model declares no capability metadata', () => {
    const controls = resolveIntentImageControls({ value: 'plain-model', label: 'plain-model' })

    expect(controls.modelKey).toBe('plain-model')
    expect(controls.resolutionOptions).toEqual([])
    expect(controls.aspectRatioOptions).toEqual([])
    expect(controls.defaultResolution).toBe('')
    expect(controls.defaultAspectRatio).toBe('')
  })
})
