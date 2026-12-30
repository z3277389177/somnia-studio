import { describe, expect, it } from 'vitest'

import type { MemoryEntryDto } from '../api/server'
import {
  buildMemoryReferencePrompt,
  filterMemoryEntries,
  groupMemoryEntriesByScope,
  memoryContentPreview,
  memoryHeadline,
} from './memoryPageModel'

function entry(id: string, patch: Partial<MemoryEntryDto> = {}): MemoryEntryDto {
  return {
    id,
    scopeType: 'project',
    scopeId: 'project-1',
    memoryType: 'domain_fact',
    title: null,
    summaryText: `${id} 摘要`,
    content: {},
    importance: 0.8,
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    tags: [],
    ...patch,
  }
}

describe('memoryHeadline', () => {
  it('优先摘要，其次标题，最后回退到 content 预览', () => {
    expect(memoryHeadline(entry('a'))).toBe('a 摘要')
    expect(memoryHeadline(entry('b', { summaryText: ' ', title: '标题' }))).toBe('标题')
    expect(memoryHeadline(entry('c', { summaryText: null, title: null, content: { kind: 'x' } }))).toBe('{"kind":"x"}')
    expect(memoryHeadline(entry('d', { summaryText: null, title: null }))).toBe('未命名记忆')
  })
})

describe('memoryContentPreview', () => {
  it('空对象与超长 JSON 的处理', () => {
    expect(memoryContentPreview({})).toBe('')
    expect(memoryContentPreview({ a: 'x'.repeat(50) }, 10)).toBe('{"a":"xxxx…')
  })
})

describe('buildMemoryReferencePrompt', () => {
  it('包含范围、内容、详情与标签', () => {
    const prompt = buildMemoryReferencePrompt(entry('m', {
      scopeType: 'book',
      memoryType: 'artifact_ref',
      tags: ['storyboard', 'continuity'],
      content: { kind: 'tail_frame', url: 'https://cdn.example.invalid/f.png' },
    }))
    expect(prompt).toContain('范围：书籍 / 资产线索')
    expect(prompt).toContain('内容：m 摘要')
    expect(prompt).toContain('详情：{"kind":"tail_frame"')
    expect(prompt).toContain('标签：storyboard、continuity')
  })
})

describe('filterMemoryEntries', () => {
  const items = [
    entry('p', { scopeType: 'project', memoryType: 'domain_fact' }),
    entry('u', { scopeType: 'user', memoryType: 'preference' }),
    entry('c', { scopeType: 'chapter', memoryType: 'summary' }),
  ]

  it('按范围类型与记忆类型取交集', () => {
    expect(filterMemoryEntries(items, {}).map((i) => i.id)).toEqual(['p', 'u', 'c'])
    expect(filterMemoryEntries(items, { scopeType: 'user' }).map((i) => i.id)).toEqual(['u'])
    expect(filterMemoryEntries(items, { memoryType: 'domain_fact' }).map((i) => i.id)).toEqual(['p'])
    expect(filterMemoryEntries(items, { scopeType: 'user', memoryType: 'summary' })).toEqual([])
  })
})

describe('groupMemoryEntriesByScope', () => {
  it('按固定顺序分组，组内按更新时间倒序', () => {
    const groups = groupMemoryEntriesByScope([
      entry('old', { updatedAt: '2026-12-01T00:00:00.000Z' }),
      entry('new', { updatedAt: '2026-12-03T00:00:00.000Z' }),
      entry('pref', { scopeType: 'user' }),
    ])
    expect(groups.map((g) => g.key)).toEqual(['user', 'project'])
    expect(groups[0].label).toBe('我的偏好')
    expect(groups[1].items.map((i) => i.id)).toEqual(['new', 'old'])
  })
})
