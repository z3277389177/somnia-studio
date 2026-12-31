import { describe, expect, it } from 'vitest'
import { buildKeyframeNode, emptyStageAction } from './StageEmptyAction'
import type { WorkbenchItem } from './workbenchModel'

const script: WorkbenchItem = {
  id: 'chapter-seed-c1', label: '第一章', category: 'script', kind: 'text', status: 'idle', busy: false,
  imageUrl: null, videoUrl: null, audioUrl: null, text: '', error: null, hasResult: true, canGenerate: false, upstreamIds: [],
  clipIds: [], clipIndex: null, shotScript: '', durationSeconds: null, sceneRefs: [], productionLayer: '', locked: false, library: null, frameInputIds: [],
}
const board: WorkbenchItem = { ...script, id: 'board', label: '分镜板', category: 'storyboard', kind: 'storyboardImage', imageUrl: 'https://cdn.test/b.png' }

describe('empty stage action', () => {
  it('leads back to whatever the empty step is missing', () => {
    expect(emptyStageAction('script', [], 'c1')).toEqual({ key: 'import', label: '导入小说' })
    expect(emptyStageAction('delivery', [script], 'c1')).toEqual({ key: 'clips-first', label: '先生成视频片段' })
    expect(emptyStageAction('assets', [], 'c1')).toEqual({ key: 'import', label: '导入小说' })
    expect(emptyStageAction('storyboard', [], 'c1')).toEqual({ key: 'import', label: '导入小说' })
    expect(emptyStageAction('clips', [], 'c1')).toEqual({ key: 'script-first', label: '先导入小说' })
    expect(emptyStageAction('clips', [script], 'c1')).toEqual({ key: 'storyboard-first', label: '先生成分镜' })
  })

  it('names the intent that fills the step once its input exists, preferring the chapter script', () => {
    const loose: WorkbenchItem = { ...script, id: 'loose' }
    expect(emptyStageAction('assets', [loose, script], 'c1')).toEqual({ key: 'scene', label: '生成角色卡', sourceId: 'chapter-seed-c1' })
    expect(emptyStageAction('storyboard', [loose, script], 'c1')).toEqual({ key: 'storyboard', label: '生成分镜', sourceId: 'chapter-seed-c1' })
    expect(emptyStageAction('clips', [loose, script], null)).toEqual({ key: 'storyboard-first', label: '先生成分镜' })
    expect(emptyStageAction('clips', [script, board], 'c1')).toEqual({ key: 'video', label: '生成视频', sourceId: 'board' })
  })

  it('wires a new keyframe to the clip with the same references and the first shot as its prompt', () => {
    const scene: WorkbenchItem = { ...script, id: 'scene', category: 'scene', imageUrl: 'https://cdn.test/s.png' }
    const design = {
      ...script, id: 'shot-design:v', label: 'Clip 2', category: 'storyboard', clipIds: ['c2'], clipIndex: 1,
      text: '【第二场：石拱桥头，傍晚】\n镜头1：桥头全景，柳枝低垂。\n镜头2：特写。',
      shotDesign: { clipId: 'c2', staging: [], keyframes: [], references: [scene], videoId: 'v' },
    }
    expect(buildKeyframeNode(design as never)).toEqual({
      label: 'Clip 2 · 关键帧',
      data: { kind: 'image', autoLabel: false, prompt: '【第二场：石拱桥头，傍晚】\n镜头1：桥头全景，柳枝低垂。', productionLayer: 'keyframe', clipIds: ['c2'], clipIndex: 1 },
      referenceIds: ['scene'],
      videoId: 'v',
    })
  })
})
