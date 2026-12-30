import { describe, expect, it } from 'vitest'
import type { MaterialAssetDto } from '../api/server'
import {
  buildCharacterImportPayload,
  entryToFormValues,
  filterWorldEntries,
  formValuesToSavePayload,
  readWorldInfoPrompt,
  splitTriggerKeys,
  worldKindGroup,
  worldKindLabel,
} from './worldPageModel'

const asset = (overrides: Partial<MaterialAssetDto> & { data?: Record<string, unknown> } = {}): MaterialAssetDto => {
  const { data, ...rest } = overrides
  return {
    id: 'a1',
    projectId: 'p1',
    teamId: null,
    folderId: null,
    scope: 'personal',
    kind: 'character',
    name: '李医生',
    favorite: false,
    currentVersion: 1,
    latestVersion: {
      id: 'v1',
      assetId: 'a1',
      projectId: 'p1',
      version: 1,
      data: data ?? {},
      note: null,
      createdAt: '2026-12-30T00:00:00.000Z',
    },
    createdAt: '2026-12-30T00:00:00.000Z',
    updatedAt: '2026-12-30T00:00:00.000Z',
    ...rest,
  }
}

describe('worldPageModel', () => {
  it('解析 wi 并过滤空触发词/非法类型', () => {
    const prompt = readWorldInfoPrompt({
      wi: { triggerKeys: [' 老李 ', '', '李医生'], lockText: ' 白大褂 ', negativeText: ' 眼镜 ', constant: true, tailReinforce: false, priority: 5000 },
    })
    expect(prompt).toEqual({
      triggerKeys: ['老李', '李医生'],
      lockText: '白大褂',
      negativeText: '眼镜',
      constant: true,
      tailReinforce: false,
      priority: 1000,
    })
  })

  it('entryToFormValues 读取参考图与 wi，无 wi 时给出默认值', () => {
    const values = entryToFormValues(asset({ data: { imageUrl: 'https://x/li.png', wi: { triggerKeys: ['老李'], lockText: '白大褂', constant: true, priority: 120 } } }))
    expect(values).toMatchObject({
      name: '李医生',
      kind: 'character',
      imageUrl: 'https://x/li.png',
      triggerKeysText: '老李',
      lockText: '白大褂',
      constant: true,
      tailReinforce: false,
      priority: 120,
    })
    expect(entryToFormValues(asset({ data: { url: 'https://x/fallback.png' } }))).toMatchObject({
      imageUrl: 'https://x/fallback.png',
      triggerKeysText: '',
      constant: false,
      tailReinforce: false,
      priority: 100,
    })
  })

  it('splitTriggerKeys 支持中英文逗号、顿号与换行并去重', () => {
    expect(splitTriggerKeys('老李，李医生, 老李、小白\n  ')).toEqual(['老李', '李医生', '小白'])
  })

  it('formValuesToSavePayload 规范化内容，空白 wi 返回 null，空参考图返回 null', () => {
    expect(formValuesToSavePayload({
      name: ' 李医生 ',
      kind: 'character',
      imageUrl: '  ',
      triggerKeysText: ' 老李 ，老李',
      lockText: ' 白大褂 ',
      negativeText: ' ',
      constant: true,
      tailReinforce: true,
      priority: 130.6,
    })).toEqual({
      name: '李医生',
      imageUrl: null,
      wi: {
        triggerKeys: ['老李'],
        lockText: '白大褂',
        constant: true,
        tailReinforce: true,
        priority: 131,
      },
    })
    expect(formValuesToSavePayload({
      name: '空条目',
      kind: 'scene',
      imageUrl: 'https://x/room.png',
      triggerKeysText: '',
      lockText: '',
      negativeText: '',
      constant: false,
      tailReinforce: false,
      priority: 100,
    })).toEqual({ name: '空条目', imageUrl: 'https://x/room.png', wi: null })
  })

  it('filterWorldEntries 按类型分组与名称/触发词/提示词检索', () => {
    const entries = [
      asset({ id: 'c1', name: '李医生', data: { wi: { triggerKeys: ['老李'], lockText: '白大褂' } } }),
      asset({ id: 's1', name: '民国客厅', kind: 'scene' }),
      asset({ id: 'e1', name: '群像站位', kind: 'ensemble' }),
    ]
    expect(filterWorldEntries({ entries, kind: 'all', query: '' })).toHaveLength(3)
    expect(filterWorldEntries({ entries, kind: 'character', query: '' }).map((entry) => entry.id)).toEqual(['c1'])
    expect(filterWorldEntries({ entries, kind: 'other', query: '' }).map((entry) => entry.id)).toEqual(['e1'])
    expect(filterWorldEntries({ entries, kind: 'all', query: '老李' }).map((entry) => entry.id)).toEqual(['c1'])
    expect(filterWorldEntries({ entries, kind: 'all', query: '白大褂' }).map((entry) => entry.id)).toEqual(['c1'])
    expect(filterWorldEntries({ entries, kind: 'all', query: '不存在' })).toEqual([])
  })

  it('kind 展示与分组兜底未知类型', () => {
    expect(worldKindLabel('character')).toBe('角色')
    expect(worldKindLabel('ensemble')).toBe('群像')
    expect(worldKindLabel('unknown')).toBe('其他')
    expect(worldKindGroup('style')).toBe('style')
    expect(worldKindGroup('pose')).toBe('other')
  })

  it('buildCharacterImportPayload 从 AI 角色库构造角色条目种子', () => {
    const seed = buildCharacterImportPayload({
      id: 'char-1',
      character_id: 'char-1',
      name: '李医生',
      identity_hint: '白大褂医生',
      outfit: '白大褂',
      distinctive_features: '金丝眼镜',
      era: '民国',
      full_body_image_url: 'https://x/full.png',
      filter_worldview: '民国',
      createTime: '2026-12-30T00:00:00.000Z',
    } as never)
    expect(seed).toEqual({
      name: '白大褂医生',
      imageUrl: 'https://x/full.png',
      wi: {
        triggerKeys: ['白大褂医生', '李医生'],
        lockText: '白大褂医生 · 白大褂 · 金丝眼镜 · 民国',
        tailReinforce: true,
        priority: 100,
      },
    })
  })
})
