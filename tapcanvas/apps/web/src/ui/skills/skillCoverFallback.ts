// 技能封面兜底：无 logoUrl 时按 key/分类稳定映射中性科技灰封面，并用首字渐变作为加载占位与最终兜底。
export type SkillCoverFallbackInput = {
  key?: string | null
  name?: string | null
  category?: string | null
}

export type SkillCoverFallback = {
  coverUrl: string
  initial: string
  from: string
  to: string
}

const THEME_COVERS = {
  character: '/theme-assets/skill-character.webp',
  storyboard: '/theme-assets/skill-storyboard.webp',
  screenplay: '/theme-assets/skill-screenplay.webp',
  productivity: '/theme-assets/skill-productivity.webp',
} as const

const CATEGORY_COVERS: readonly { pattern: RegExp; url: string }[] = [
  { pattern: /角色|人物|定妆|造型|character|role|identity|casting/i, url: THEME_COVERS.character },
  { pattern: /剧本|短剧|小说|故事|对白|广告|营销|screenplay|drama|story(?!board)|tvc/i, url: THEME_COVERS.screenplay },
  { pattern: /分镜|导演|镜头|影视|电影|storyboard|shot|director|cinematic/i, url: THEME_COVERS.storyboard },
]

// 分类无法匹配时按 key 稳定取本地案例封面，避免所有兜底卡长得一模一样。
const LOCAL_CASE_COVERS = [
  '/skill-cases/covers/05-8c204e239981cd71.jpg',
  '/skill-cases/covers/08-2b35624d1538bc9c.jpg',
  '/skill-cases/covers/12-dd0bcb75c4aabfac.jpg',
  '/skill-cases/covers/15-ad51167ba76fed80.jpg',
  '/skill-cases/covers/18-c7a6f290038ea5c1.jpg',
  '/skill-cases/covers/23-0291dbcfb2068d85.jpg',
  '/skill-cases/covers/27-032d75820c8bbd69.jpg',
  '/skill-cases/covers/30-573b3c32c80d5b92.jpg',
] as const

const GRADIENTS: readonly (readonly [string, string])[] = [
  ['#1c1f24', '#343b46'],
  ['#181b20', '#2b333d'],
  ['#20211f', '#3a3a35'],
  ['#1a2024', '#2d3a42'],
  ['#231f1a', '#3d3328'],
  ['#1b1d21', '#30353e'],
]

function stableHash(value: string): number {
  let hash = 5381
  for (const character of value) {
    hash = ((hash << 5) + hash + (character.codePointAt(0) ?? 0)) >>> 0
  }
  return hash
}

function normalizeText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function resolveSkillCoverFallback(skill: SkillCoverFallbackInput): SkillCoverFallback {
  const key = normalizeText(skill.key)
  const name = normalizeText(skill.name)
  const category = normalizeText(skill.category)
  const searchable = `${category} ${key} ${name}`
  const matched = CATEGORY_COVERS.find((candidate) => candidate.pattern.test(searchable))
  const identity = key || name || category || 'skill'
  const hash = stableHash(identity)
  const coverUrl = matched
    ? matched.url
    : key
      ? LOCAL_CASE_COVERS[hash % LOCAL_CASE_COVERS.length] ?? THEME_COVERS.productivity
      : THEME_COVERS.productivity
  const initial = Array.from(name || key || category || '技')[0]?.toUpperCase() ?? '技'
  const [from, to] = GRADIENTS[hash % GRADIENTS.length] ?? GRADIENTS[0]
  return { coverUrl, initial, from, to }
}
