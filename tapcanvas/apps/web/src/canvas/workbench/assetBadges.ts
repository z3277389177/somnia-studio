import type { WorkbenchItem } from './workbenchModel'

export type AssetBadge = Readonly<{
  key: 'locked' | 'referenced' | 'library'
  label: string
  tone: 'accent' | 'neutral'
}>

const ASSET_CATEGORIES: ReadonlySet<string> = new Set(['character', 'scene', 'prop'])

/** How many clips read each asset: through a wire, or through a persisted scene binding. */
export function countClipReferences(items: readonly WorkbenchItem[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>()
  for (const clip of items) {
    if (clip.category !== 'video') continue
    for (const id of new Set([...clip.upstreamIds, ...clip.sceneRefs.map((ref) => ref.nodeId)])) {
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  }
  return counts
}

/** What a character, scene or prop card tells at a glance: whether it is locked, how much it is used, where it came from. */
export function assetBadges(item: WorkbenchItem, clipReferences: number): AssetBadge[] {
  if (!ASSET_CATEGORIES.has(item.category)) return []
  return [
    ...(item.locked ? [{ key: 'locked', label: '已锁定', tone: 'accent' } as const] : []),
    ...(clipReferences > 0 ? [{ key: 'referenced', label: `被 ${clipReferences} 镜头引用`, tone: 'neutral' } as const] : []),
    ...(item.library ? [{ key: 'library', label: item.library === 'character' ? '来自角色库' : '来自资产库', tone: 'neutral' } as const] : []),
  ]
}
