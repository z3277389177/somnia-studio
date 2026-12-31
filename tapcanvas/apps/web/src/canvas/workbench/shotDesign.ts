import type { WorkbenchItem } from './workbenchModel'

/** One clip's shot design: its shot breakdown, the keyframes that picture it and the staging diagrams that place its cast. */
export type ShotDesign = Readonly<{
  clipId: string
  staging: readonly WorkbenchItem[]
  /** Frame images feeding the clip: its first/last-frame inputs and the storyboard stills tied to it. */
  keyframes: readonly WorkbenchItem[]
  /** Character, scene and prop cards the clip is wired to; a new keyframe inherits them. */
  references: readonly WorkbenchItem[]
  /** The workflow video node whose prompt is this design. */
  videoId: string
}>

export type ShotDesignItem = WorkbenchItem & Readonly<{ shotDesign: ShotDesign }>

export function isShotDesign(item: WorkbenchItem): item is ShotDesignItem {
  return 'shotDesign' in item
}

/**
 * The storyboard step shows what each clip will shoot. Workflow video nodes carry that script,
 * so each one yields a shot-design entry; staging diagrams attach to the clips they cover
 * instead of standing alone. A diagram belongs to a clip through its persisted staging edge
 * (which survives a manual retry) or a shared clip id. Storyboard items that match no clip stay as they are.
 */
export function withShotDesigns(items: readonly WorkbenchItem[]): WorkbenchItem[] {
  const videos = items.filter((item) => item.category === 'video' && item.shotScript)
  if (!videos.length) return [...items]
  const byId = new Map(items.map((item) => [item.id, item]))
  const attached = new Set<string>()
  const designs = videos.flatMap((video): ShotDesignItem[] => {
    const upstream = new Set(video.upstreamIds)
    const tied = items.filter((item) => item.category === 'storyboard'
      && (upstream.has(item.id) || video.clipIds.some((clipId) => item.clipIds.includes(clipId))))
    const frames = video.frameInputIds.flatMap((id) => byId.get(id) ?? [])
    // A manually retried video loses its workflow clip id; a single-clip diagram still names it.
    const soleClip = tied.find((item) => item.clipIds.length === 1)
    const clipId = video.clipIds[0] ?? soleClip?.clipIds[0]
    if (!clipId) return []
    const staging = tied.filter((item) => item.productionLayer === 'blocking_diagram')
    const keyframes = [...new Set([...frames, ...tied.filter((item) => item.imageUrl && item.productionLayer !== 'blocking_diagram')])]
    const references = video.upstreamIds.flatMap((id) => byId.get(id) ?? [])
      .filter((item) => item.category === 'character' || item.category === 'scene' || item.category === 'prop')
    for (const item of [...tied, ...frames]) attached.add(item.id)
    const clipIndex = video.clipIndex ?? soleClip?.clipIndex ?? null
    return [{
      ...video,
      id: `shot-design:${video.id}`,
      label: clipIndex === null ? `${video.label} · 镜头设计` : `Clip ${clipIndex + 1}`,
      category: 'storyboard',
      kind: 'shotDesign',
      status: 'success',
      busy: false,
      imageUrl: keyframes.find((item) => item.imageUrl)?.imageUrl ?? staging.find((item) => item.imageUrl)?.imageUrl ?? null,
      videoUrl: null,
      audioUrl: null,
      text: video.shotScript,
      error: null,
      hasResult: true,
      canGenerate: false,
      upstreamIds: [],
      clipIds: [clipId],
      clipIndex,
      frameInputIds: [],
      shotDesign: { clipId, staging, keyframes, references, videoId: video.id },
    }]
  }).sort((left, right) => (left.clipIndex ?? Infinity) - (right.clipIndex ?? Infinity))
  return [...designs, ...items.filter((item) => !attached.has(item.id))]
}

/** The first shot of a clip script is what its opening keyframe pictures; unstructured text is the prompt as is. */
export function keyframePrompt(script: string): string {
  const lines = script.split('\n').map((line) => line.trim()).filter(Boolean)
  const firstShot = lines.findIndex((line) => /^镜头\s*\d+/.test(line))
  if (firstShot < 0) return script.trim()
  const heading = firstShot > 0 && /^【.*】$/.test(lines[firstShot - 1] ?? '') ? lines[firstShot - 1] : ''
  return [heading, lines[firstShot]].filter(Boolean).join('\n')
}
