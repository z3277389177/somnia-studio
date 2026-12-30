import { describe, expect, it } from 'vitest'
import { resolveSkillCoverFallback } from './skillCoverFallback'

describe('resolveSkillCoverFallback', () => {
  it('maps keys and categories to the matching theme cover', () => {
    expect(resolveSkillCoverFallback({ key: 'tapcanvas-character-card', name: '角色卡' }).coverUrl)
      .toBe('/theme-assets/skill-character.webp')
    expect(resolveSkillCoverFallback({ key: 'tapcanvas-storyboard-expert', name: '分镜' }).coverUrl)
      .toBe('/theme-assets/skill-storyboard.webp')
    expect(resolveSkillCoverFallback({ key: 'tvc-ad-director', name: '广告导演' }).coverUrl)
      .toBe('/theme-assets/skill-screenplay.webp')
  })

  it('is stable for the same key and varies initials by name', () => {
    const first = resolveSkillCoverFallback({ key: 'custom-skill-alpha', name: 'Alpha Skill' })
    const second = resolveSkillCoverFallback({ key: 'custom-skill-alpha', name: 'Alpha Skill' })
    expect(first).toEqual(second)
    expect(first.coverUrl).toMatch(/^\/skill-cases\/covers\//)
    expect(first.initial).toBe('A')

    const chinese = resolveSkillCoverFallback({ key: 'custom-skill-beta', name: '视频提示词' })
    expect(chinese.initial).toBe('视')
  })

  it('falls back to the productivity cover when there is no key', () => {
    const fallback = resolveSkillCoverFallback({ name: '未命名技能' })
    expect(fallback.coverUrl).toBe('/theme-assets/skill-productivity.webp')
    expect(fallback.initial).toBe('未')
  })
})
