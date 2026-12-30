import { describe, expect, it } from 'vitest'
import { prepareSoraVideoReferenceAssets } from './videoReferenceAssetPrep'

describe('prepareSoraVideoReferenceAssets first/last frame inputs', () => {
  it('keeps firstFrameUrl/lastFrameUrl separate from generic reference images', async () => {
    const result = await prepareSoraVideoReferenceAssets({
      firstFrameUrl: 'https://tos.example.invalid/first.png',
      lastFrameUrl: 'https://tos.example.invalid/last.png',
      referenceImages: ['https://tos.example.invalid/ref.png'],
      aspectRatio: '16:9',
      size: '1280x720',
      vendor: 'sora',
      modelKey: 'sora-2',
      taskKind: 'text_to_video',
    })
    expect(result.firstFrameAsset).toMatchObject({
      url: 'https://tos.example.invalid/first.png',
      role: 'target',
      sourceUrl: 'https://tos.example.invalid/first.png',
      width: 1280,
      height: 720,
    })
    expect(result.lastFrameAsset).toMatchObject({
      url: 'https://tos.example.invalid/last.png',
      sourceUrl: 'https://tos.example.invalid/last.png',
      width: 1280,
      height: 720,
    })
    expect(result.referenceAssets).toHaveLength(1)
    expect(result.referenceAssets[0]).toMatchObject({
      url: 'https://tos.example.invalid/ref.png',
      role: 'reference',
    })
  })
})
