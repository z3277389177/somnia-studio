import { describe, expect, it } from 'vitest'
import type { ModelOption } from '../config/models'
import {
  buildCanvasPromptWithReferences,
  buildHomeGenerationTaskPayload,
  extractUploadedAssetUrl,
  isHttpAssetUrl,
  resolveHomeVideoDurations,
  sanitizeReferenceImageUrls,
  selectPreferredModelOption,
} from './homeComposerModel'

describe('homeComposerModel', () => {
  it('validates hosted HTTP(S) asset URLs and rejects Base64 / blob URIs', () => {
    expect(isHttpAssetUrl('https://assets.example.com/ref.png')).toBe(true)
    expect(isHttpAssetUrl('http://127.0.0.1:8788/assets/ref.jpg')).toBe(true)
    expect(isHttpAssetUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(false)
    expect(isHttpAssetUrl('blob:http://localhost:5175/abc')).toBe(false)
    expect(isHttpAssetUrl('')).toBe(false)

    expect(extractUploadedAssetUrl({ url: 'https://assets.example.com/a.webp' })).toBe('https://assets.example.com/a.webp')
    expect(extractUploadedAssetUrl({ imageUrl: 'https://assets.example.com/b.png' })).toBe('https://assets.example.com/b.png')
    expect(extractUploadedAssetUrl({ url: 'data:image/jpeg;base64,/9j/4AAQ' })).toBeNull()
  })

  it('throws when Base64 data URIs are passed as reference images', () => {
    expect(() => sanitizeReferenceImageUrls(['data:image/png;base64,AAAA'])).toThrow(/Base64/)
    expect(sanitizeReferenceImageUrls([
      ' https://assets.example.com/1.png ',
      'https://assets.example.com/1.png',
      'https://assets.example.com/2.png',
    ])).toEqual([
      'https://assets.example.com/1.png',
      'https://assets.example.com/2.png',
    ])
  })

  it('prefers muse-spark, muse-image-2.0, and muse-video-2.0 from the live catalog', () => {
    const textModels: ModelOption[] = [
      { value: 'gpt-4o', label: 'GPT-4o', modelKey: 'gpt-4o' },
      { value: 'muse-spark', label: 'Muse Spark', modelKey: 'muse-spark' },
    ]
    const imageModels: ModelOption[] = [
      { value: 'flux-pro', label: 'Flux Pro', modelKey: 'flux-pro' },
      { value: 'muse-image-2.0', label: 'Muse Image 2.0', modelKey: 'muse-image-2.0' },
    ]
    const videoModels: ModelOption[] = [
      { value: 'kling-v2', label: 'Kling v2', modelKey: 'kling-v2' },
      { value: 'muse-video-2.0', label: 'Muse Video 2.0', modelKey: 'muse-video-2.0' },
    ]

    expect(selectPreferredModelOption(textModels, 'chat')?.value).toBe('muse-spark')
    expect(selectPreferredModelOption(imageModels, 'image')?.value).toBe('muse-image-2.0')
    expect(selectPreferredModelOption(videoModels, 'video')?.value).toBe('muse-video-2.0')
  })

  it('builds image and image-to-video payloads with hosted URLs only', () => {
    const t2i = buildHomeGenerationTaskPayload({
      mode: 'image',
      prompt: '雨夜霓虹街角',
      modelKey: 'muse-image-2.0',
      aspectRatio: '16:9',
      referenceImageUrls: [],
    })
    expect(t2i.request.kind).toBe('text_to_image')
    expect(t2i.request.extras?.modelKey).toBe('muse-image-2.0')
    expect(t2i.request.extras?.referenceImages).toBeUndefined()

    const i2i = buildHomeGenerationTaskPayload({
      mode: 'image',
      prompt: '保持角色风格换成雪景',
      modelKey: 'muse-image-2.0',
      aspectRatio: '1:1',
      referenceImageUrls: ['https://cdn.example.com/char.png'],
    })
    expect(i2i.request.kind).toBe('image_edit')
    expect(i2i.request.extras?.referenceImages).toEqual(['https://cdn.example.com/char.png'])

    const i2v = buildHomeGenerationTaskPayload({
      mode: 'video',
      prompt: '缓慢推镜',
      modelKey: 'muse-video-2.0',
      aspectRatio: '16:9',
      durationSeconds: 15,
      referenceImageUrls: ['https://cdn.example.com/frame1.png'],
    })
    expect(i2v.request.kind).toBe('image_to_video')
    expect(i2v.request.extras?.firstFrameUrl).toBe('https://cdn.example.com/frame1.png')
    expect(i2v.request.extras?.durationSeconds).toBe(15)

    expect(() => buildHomeGenerationTaskPayload({
      mode: 'video',
      prompt: '图生视频',
      modelKey: 'muse-video-2.0',
      aspectRatio: '16:9',
      referenceImageUrls: ['data:image/png;base64,abc123'],
    })).toThrow(/Base64/)
  })

  it('resolves the home video durations from the selected model catalog and pricing', () => {
    const durations = [4, 5, 6, 8, 10, 12, 15, 20, 30]
    const catalogOption: ModelOption = {
      value: 'muse-video-2.0',
      label: 'Muse Video 2.0',
      modelKey: 'muse-video-2.0',
      meta: {
        videoOptions: {
          durationOptions: durations.map((value) => ({ value, label: `${value}s` })),
          resolutionOptions: [{ value: '720p', label: '720P' }],
        },
      },
      pricing: {
        cost: 1,
        enabled: true,
        specCosts: durations.map((value) => ({ specKey: `video:720p:${value}s`, cost: 1, enabled: true })),
      },
    }

    expect(resolveHomeVideoDurations([catalogOption], 'muse-video-2.0')).toEqual(durations)

    const pricedOnly: ModelOption = {
      ...catalogOption,
      pricing: {
        cost: 1,
        enabled: true,
        specCosts: [
          { specKey: 'video:720p:6s', cost: 1, enabled: true },
          { specKey: 'video:720p:15s', cost: 2, enabled: true },
        ],
      },
    }
    expect(resolveHomeVideoDurations([pricedOnly], 'muse-video-2.0')).toEqual([6, 15])
    expect(resolveHomeVideoDurations([], 'muse-video-2.0')).toEqual([6, 10, 15])
    expect(resolveHomeVideoDurations([{ value: 'muse-video-2.0', label: 'Muse Video 2.0' }], 'muse-video-2.0')).toEqual([6, 10, 15])
  })

  it('appends hosted reference URLs when forwarding prompts into canvas', () => {
    expect(buildCanvasPromptWithReferences('分镜脚本', [])).toBe('分镜脚本')
    expect(buildCanvasPromptWithReferences('分镜脚本', ['https://cdn.example.com/ref.png'])).toBe(
      '分镜脚本\n\n参考图：\nhttps://cdn.example.com/ref.png',
    )
  })
})
