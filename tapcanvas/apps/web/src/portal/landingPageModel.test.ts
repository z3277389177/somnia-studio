import { describe, expect, it, vi } from 'vitest'
import type { PublicAssetDto } from '../api/server'
import type { Product } from '../billing/billingApi'

vi.mock('../api/server', () => ({ API_BASE: '/api' }))

import {
  LANDING_SHOWCASE_COUNT,
  LANDING_SHOWCASE_FALLBACK,
  buildLandingShowcase,
  fetchLandingOfficialShowcase,
  formatLandingDuration,
  pickLandingPlanSummary,
} from './landingPageModel'

function publishedAsset(id: string, overrides: Partial<PublicAssetDto> = {}): PublicAssetDto {
  return {
    id,
    name: `作品 ${id}`,
    type: 'video',
    url: `https://cdn.example.invalid/${id}.mp4`,
    thumbnailUrl: `https://cdn.example.invalid/${id}.cover.jpg`,
    duration: 12.4,
    createdAt: '2026-12-30T00:00:00.000Z',
    ownerName: '创作者甲',
    ...overrides,
  }
}

function product(sku: string, kind: 'PACK' | 'MEMBER', priceFen: number): Product {
  return { id: sku, sku, version: 1, name: sku, kind, priceFen, baseCredits: 100, bonusCredits: 0, terms: '' }
}

describe('formatLandingDuration', () => {
  it('formats seconds as mm:ss and leaves unknown durations blank', () => {
    expect(formatLandingDuration(5.75)).toBe('00:06')
    expect(formatLandingDuration(75)).toBe('01:15')
    expect(formatLandingDuration(null)).toBe('')
    expect(formatLandingDuration(0)).toBe('')
    expect(formatLandingDuration(Number.NaN)).toBe('')
  })
})

describe('buildLandingShowcase', () => {
  it('prefers official picks, marks them and keeps their caption as the title', () => {
    const items = buildLandingShowcase(
      [
        { id: 'o1', name: 'official-one.mp4', url: '/assets/muse/o1', posterUrl: 'https://cdn.example.invalid/o1.jpg', caption: ' 山谷来信 ' },
        { id: 'o2', name: '无封面精选', url: '/assets/muse/o2', posterUrl: null, caption: null },
        { id: 'o3', name: '空地址', url: '  ', posterUrl: null, caption: null },
      ],
      [publishedAsset('p1')],
    )

    expect(items.map((item) => item.id)).toEqual(['o1', 'o2', 'p1'])
    expect(items[0]).toMatchObject({ title: '山谷来信', badge: '官方精选', coverUrl: 'https://cdn.example.invalid/o1.jpg', watchHref: null })
    // 没有封面的官方精选保留下来，由前端用视频首帧代替封面。
    expect(items[1]).toMatchObject({ title: '无封面精选', coverUrl: null })
  })

  it('maps published videos with their watch path and skips images or blank videos', () => {
    const items = buildLandingShowcase(
      [],
      [
        publishedAsset('v1'),
        publishedAsset('img1', { type: 'image' }),
        publishedAsset('blank', { url: '' }),
        publishedAsset('anon', { name: '', thumbnailUrl: null, ownerName: '  ', duration: null }),
      ],
    )

    expect(items.map((item) => item.id)).toEqual(['v1', 'anon'])
    expect(items[0]).toMatchObject({
      title: '作品 v1',
      coverUrl: 'https://cdn.example.invalid/v1.cover.jpg',
      videoUrl: 'https://cdn.example.invalid/v1.mp4',
      durationLabel: '00:12',
      badge: '创作者甲',
      watchHref: '/neo-tv?watch=v1',
    })
    expect(items[1]).toMatchObject({ title: '未命名作品', coverUrl: null, durationLabel: '', badge: '' })
  })

  it('dedupes against official picks and caps the list', () => {
    const official = [{ id: 'shared', name: 'shared', url: '/assets/muse/shared', posterUrl: null, caption: null }]
    const published = Array.from({ length: 10 }, (_, index) => publishedAsset(index === 0 ? 'shared' : `p${index}`))

    const items = buildLandingShowcase(official, published)

    expect(items).toHaveLength(LANDING_SHOWCASE_COUNT)
    expect(items.filter((item) => item.id === 'shared')).toHaveLength(1)
    expect(items[0].badge).toBe('官方精选')
  })

  it('falls back to the local demo film when nothing is published', () => {
    expect(buildLandingShowcase([], [])).toEqual(LANDING_SHOWCASE_FALLBACK)
    expect(LANDING_SHOWCASE_FALLBACK.every((item) => item.videoUrl.endsWith('brand/auth-stage/tide-loop.mp4'))).toBe(true)
  })
})

describe('fetchLandingOfficialShowcase', () => {
  it('reads only the home-showcase slot and tolerates unconfigured or malformed responses', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: {
            'home-showcase': {
              assets: [
                { id: 'a1', name: '成片一', url: '/assets/muse/a1', posterUrl: '/assets/muse/a1.jpg', caption: null },
                { id: 42 },
                { name: '缺 id' },
              ],
            },
            'login-video': { assets: [{ id: 'other', name: 'other', url: '/x', posterUrl: null, caption: null }] },
          },
        }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: {} }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)

    expect(await fetchLandingOfficialShowcase()).toEqual([
      { id: 'a1', name: '成片一', url: '/assets/muse/a1', posterUrl: '/assets/muse/a1.jpg', caption: null },
    ])
    expect(fetchMock.mock.calls[0][0]).toContain('/site/showcase?slot=home-showcase')
    expect(await fetchLandingOfficialShowcase()).toEqual([])
    expect(await fetchLandingOfficialShowcase()).toEqual([])

    vi.unstubAllGlobals()
  })
})

describe('pickLandingPlanSummary', () => {
  it('picks the cheapest pack and membership independently', () => {
    const summary = pickLandingPlanSummary([
      product('pack-large', 'PACK', 9800),
      product('member-year', 'MEMBER', 29900),
      product('pack-small', 'PACK', 1200),
      product('member-month', 'MEMBER', 2900),
    ])

    expect(summary.pack?.sku).toBe('pack-small')
    expect(summary.member?.sku).toBe('member-month')
  })

  it('returns null for kinds that are not on sale', () => {
    const summary = pickLandingPlanSummary([product('pack-small', 'PACK', 1200)])

    expect(summary.pack?.sku).toBe('pack-small')
    expect(summary.member).toBeNull()
  })
})
