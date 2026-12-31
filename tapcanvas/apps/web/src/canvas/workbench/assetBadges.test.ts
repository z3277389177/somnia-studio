import { describe, expect, it } from 'vitest'
import { assetBadges, countClipReferences } from './assetBadges'
import type { WorkbenchItem } from './workbenchModel'

function item(id: string, values: Partial<WorkbenchItem>): WorkbenchItem {
  return {
    id, label: id, category: 'character', kind: 'image', status: 'success', busy: false,
    imageUrl: null, videoUrl: null, audioUrl: null, text: '', error: null,
    hasResult: true, canGenerate: false, upstreamIds: [],
    clipIds: [], clipIndex: null, shotScript: '', durationSeconds: null, sceneRefs: [],
    productionLayer: '', locked: false, library: null, frameInputIds: [], ...values,
  }
}

describe('asset badges', () => {
  it('counts the clips that read an asset through a wire or a persisted scene binding', () => {
    const counts = countClipReferences([
      item('hero', {}),
      item('shop', { category: 'scene' }),
      item('clip-a', { category: 'video', upstreamIds: ['hero', 'shop'] }),
      item('clip-b', { category: 'video', upstreamIds: ['hero', 'hero'], sceneRefs: [{ nodeId: 'shop', name: '杂货店' }] }),
      item('board', { category: 'storyboard', upstreamIds: ['hero'] }),
      item('clip-c', { category: 'video', sceneRefs: [{ nodeId: 'shop', name: '杂货店' }] }),
    ])
    expect(counts.get('hero')).toBe(2)
    expect(counts.get('shop')).toBe(3)
    expect(counts.has('board')).toBe(false)
  })

  it('reads lock, use and origin off the asset, and leaves other cards and unused assets plain', () => {
    expect(assetBadges(item('a', { locked: true, library: 'character' }), 3).map((badge) => badge.label)).toEqual(['已锁定', '被 3 镜头引用', '来自角色库'])
    expect(assetBadges(item('b', { library: 'material', category: 'scene' }), 1).map((badge) => badge.label)).toEqual(['被 1 镜头引用', '来自资产库'])
    expect(assetBadges(item('c', {}), 0)).toEqual([])
    expect(assetBadges(item('d', { locked: true, category: 'video' }), 2)).toEqual([])
  })
})
