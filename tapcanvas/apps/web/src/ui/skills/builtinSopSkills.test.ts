import { describe, expect, it } from 'vitest'
import type { SkillMarketplaceItemDto } from '../../api/server'
import {
  BUILTIN_SOP_CATEGORY,
  BUILTIN_SOP_SKILL_ITEMS,
  BUILTIN_SOP_SKILL_SEEDS,
  buildBuiltinSkillChatPrompt,
  getBuiltinSopSkillSeed,
  isBuiltinSopSkill,
  isBuiltinSopSkillKey,
} from './builtinSopSkills'
import { filterAndSortMarketplaceItems } from './skillMarketplaceViewModel'

describe('builtin SOP skills', () => {
  it('ships 6-8 curated skills with Chinese copy, covers and cases', () => {
    expect(BUILTIN_SOP_SKILL_SEEDS.length).toBeGreaterThanOrEqual(6)
    expect(BUILTIN_SOP_SKILL_SEEDS.length).toBeLessThanOrEqual(8)
    expect(new Set(BUILTIN_SOP_SKILL_SEEDS.map((seed) => seed.key)).size).toBe(BUILTIN_SOP_SKILL_SEEDS.length)
    for (const seed of BUILTIN_SOP_SKILL_SEEDS) {
      expect(seed.name.trim()).not.toBe('')
      expect(seed.description.trim()).not.toBe('')
      expect(seed.contentSummary.trim()).not.toBe('')
      expect(seed.useCases.length).toBeGreaterThan(0)
      expect(seed.logoUrl.startsWith('/theme-assets/') || seed.logoUrl.startsWith('/skill-cases/')).toBe(true)
      expect(seed.cases.length).toBeGreaterThanOrEqual(2)
      for (const caseItem of seed.cases) {
        expect(caseItem.craftNotes.length).toBeGreaterThan(0)
        expect(caseItem.prompt).toContain(seed.name)
        expect(['image', 'video']).toContain(caseItem.mediaKind)
      }
    }
    expect(BUILTIN_SOP_SKILL_ITEMS.every((item) => item.skill.category === BUILTIN_SOP_CATEGORY)).toBe(true)
    expect(BUILTIN_SOP_SKILL_ITEMS.every((item) => item.pinned && item.purchasable === false && item.owned)).toBe(true)
  })

  it('resolves builtin keys and builds a fallback chat prompt', () => {
    const seed = BUILTIN_SOP_SKILL_SEEDS[0]
    expect(isBuiltinSopSkillKey(seed.key)).toBe(true)
    expect(isBuiltinSopSkill({ skill: { ...BUILTIN_SOP_SKILL_ITEMS[0].skill } })).toBe(true)
    expect(isBuiltinSopSkillKey('tapcanvas-unknown')).toBe(false)
    expect(getBuiltinSopSkillSeed(seed.key)?.cases[0]).toBe(seed.cases[0])
    expect(buildBuiltinSkillChatPrompt(seed.name, seed.cases[0])).toBe(seed.cases[0].prompt)
    expect(buildBuiltinSkillChatPrompt(seed.name)).toContain(seed.name)
  })

  it('keeps builtin SOP skills pinned above marketplace items in every sort', () => {
    const marketplaceItem = {
      ...BUILTIN_SOP_SKILL_ITEMS[0],
      skill: { ...BUILTIN_SOP_SKILL_ITEMS[0].skill, id: 'market-1', key: 'market-skill', name: '商城技能', category: '自媒体' },
      pinned: false,
      displayOrder: 0,
      rank: 1,
      realPurchaseCount: 999,
      listedAt: '2026-12-30T00:00:00.000Z',
    } satisfies SkillMarketplaceItemDto
    const items = [...BUILTIN_SOP_SKILL_ITEMS, marketplaceItem]
    for (const sort of ['ranking', 'popular', 'latest', 'price-asc'] as const) {
      const sorted = filterAndSortMarketplaceItems({ items, category: '全部', query: '', sort })
      expect(sorted.slice(0, BUILTIN_SOP_SKILL_ITEMS.length).map((item) => item.skill.key))
        .toEqual(BUILTIN_SOP_SKILL_SEEDS.map((seed) => seed.key))
      expect(sorted[sorted.length - 1]?.skill.key).toBe('market-skill')
    }
  })
})
