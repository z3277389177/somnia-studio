import { describe, expect, it } from 'vitest'
import type { Node } from '@xyflow/react'
import { projectWorkbench } from './workbenchModel'
import { isShotDesign, keyframePrompt, withShotDesigns } from './shotDesign'

function task(id: string, data: Record<string, unknown>): Node {
  return { id, type: 'taskNode', position: { x: 0, y: 0 }, data }
}

const SCRIPT = [
  '【第一场：百花酒楼二楼雅间，午后，暖琥珀色，顾观棋坐于东侧主位】',
  '镜头1：雅间全景，机位静止，午后阳光洒入雅间。',
  '镜头2：顾观棋正面中近景，顾观棋（坦诚从容）说：“沈百户，我先自我介绍一下。”',
  '【第二场：石拱桥头，傍晚】',
  '镜头1：桥头全景，柳枝低垂。',
].join('\n')

describe('shot design', () => {
  it('makes one entry per workflow clip and attaches the staging diagrams that cover it', () => {
    const items = projectWorkbench([
      task('video-2', { kind: 'video', workflowClipId: 'clip-02', clipIndex: 1, workflowSourcePrompt: SCRIPT, videoDurationSeconds: 30 }),
      task('video-1', { kind: 'video', workflowClipId: 'clip-01', clipIndex: 0, workflowSourcePrompt: SCRIPT }),
      task('staging-1', { kind: 'image', productionLayer: 'blocking_diagram', clipId: 'clip-01', clipIds: ['clip-01', 'clip-02'], imageUrl: 'https://cdn.test/s1.png' }),
      task('loose-board', { kind: 'image', productionLayer: 'keyframe', imageUrl: 'https://cdn.test/k.png' }),
    ], [])
    const storyboard = withShotDesigns(items).filter((item) => item.category === 'storyboard')
    expect(storyboard.map((item) => item.label)).toEqual(['Clip 1', 'Clip 2', 'loose-board'])
    const [first, second] = storyboard
    if (!isShotDesign(first) || !isShotDesign(second)) throw new Error('expected shot designs')
    expect(first.text).toBe(SCRIPT)
    expect(first.shotDesign.staging.map((item) => item.id)).toEqual(['staging-1'])
    expect(second.shotDesign.staging.map((item) => item.id)).toEqual(['staging-1'])
    expect(second).toMatchObject({ durationSeconds: 30, hasResult: true, canGenerate: false, imageUrl: 'https://cdn.test/s1.png' })
    // The clip's video node itself stays in the clips step.
    expect(withShotDesigns(items).filter((item) => item.category === 'video').map((item) => item.id)).toEqual(['video-2', 'video-1'])
  })

  it('keeps a manually retried clip through its staging edge', () => {
    const items = projectWorkbench([
      task('retried', { kind: 'video', workflowSourcePrompt: SCRIPT }),
      task('staging-3', { kind: 'image', productionLayer: 'blocking_diagram', clipId: 'clip-03', clipIds: ['clip-03'], clipIndex: 2, imageUrl: 'https://cdn.test/s3.png' }),
    ], [{ id: 'e', source: 'staging-3', target: 'retried' }])
    const [design] = withShotDesigns(items).filter((item) => item.category === 'storyboard')
    if (!isShotDesign(design)) throw new Error('expected a shot design')
    expect(design).toMatchObject({ label: 'Clip 3', clipIndex: 2 })
    expect(design.shotDesign.staging.map((item) => item.id)).toEqual(['staging-3'])
  })

  it('collects a clip\'s keyframes from its frame ports and tied stills, keeping blocking diagrams as staging', () => {
    const items = projectWorkbench([
      task('clip', { kind: 'video', workflowClipId: 'clip-01', clipIndex: 0, workflowSourcePrompt: SCRIPT }),
      task('first', { kind: 'image', imageUrl: 'https://cdn.test/first.png' }),
      task('still', { kind: 'storyboardImage', clipId: 'clip-01', imageUrl: 'https://cdn.test/still.png' }),
      task('diagram', { kind: 'image', productionLayer: 'blocking_diagram', clipId: 'clip-01', imageUrl: 'https://cdn.test/d.png' }),
      task('scene', { kind: 'image', referenceType: 'scene', imageUrl: 'https://cdn.test/scene.png' }),
    ], [
      { id: 'frame', source: 'first', target: 'clip', targetHandle: 'in-first-frame' },
      { id: 'staging', source: 'diagram', target: 'clip' },
      { id: 'scene', source: 'scene', target: 'clip' },
    ])
    const storyboard = withShotDesigns(items).filter((item) => item.category === 'storyboard')
    expect(storyboard.map((item) => item.id)).toEqual(['shot-design:clip'])
    const [design] = storyboard
    if (!isShotDesign(design)) throw new Error('expected a shot design')
    expect(design.shotDesign.keyframes.map((item) => item.id)).toEqual(['first', 'still'])
    expect(design.shotDesign.staging.map((item) => item.id)).toEqual(['diagram'])
    expect(design.shotDesign.references.map((item) => item.id)).toEqual(['scene'])
    expect(design.imageUrl).toBe('https://cdn.test/first.png')
    // Everything the clip absorbed leaves the standalone list; the scene reference stays where it is.
    const remaining = withShotDesigns(items).map((item) => item.id)
    expect(remaining).toEqual(['shot-design:clip', 'clip', 'scene'])
  })

  it('pictures the first shot of a clip as its opening keyframe prompt', () => {
    expect(keyframePrompt(SCRIPT)).toBe('【第一场：百花酒楼二楼雅间，午后，暖琥珀色，顾观棋坐于东侧主位】\n镜头1：雅间全景，机位静止，午后阳光洒入雅间。')
    expect(keyframePrompt('  雨夜，林青推开旧书店的门。  ')).toBe('雨夜，林青推开旧书店的门。')
  })

  it('leaves canvases without clip scripts unchanged', () => {
    const items = projectWorkbench([task('staging', { kind: 'image', productionLayer: 'blocking_diagram', clipId: 'clip-01' })], [])
    expect(withShotDesigns(items)).toEqual(items)
  })
})
