import type { MemoryEntryDto, MemoryEntryType, MemoryScopeType } from '../api/server'

export const MEMORY_TYPE_LABELS: Record<MemoryEntryType, string> = {
  preference: '偏好',
  domain_fact: '事实',
  artifact_ref: '资产线索',
  summary: '摘要',
}

export const MEMORY_SCOPE_LABELS: Record<MemoryScopeType, string> = {
  user: '我的偏好',
  project: '项目',
  book: '书籍',
  chapter: '章节',
  session: '会话',
  task: '任务',
}

export type MemoryStatusFilter = 'active' | 'archived'

export type MemoryPageFilters = Readonly<{
  scopeType: MemoryScopeType | ''
  memoryType: MemoryEntryType | ''
  status: MemoryStatusFilter
  keyword: string
}>

export const EMPTY_MEMORY_PAGE_FILTERS: MemoryPageFilters = { scopeType: '', memoryType: '', status: 'active', keyword: '' }

export function memoryHeadline(item: Pick<MemoryEntryDto, 'title' | 'summaryText' | 'content'>): string {
  const summary = item.summaryText?.trim()
  if (summary) return summary
  const title = item.title?.trim()
  if (title) return title
  const preview = memoryContentPreview(item.content, 120)
  return preview || '未命名记忆'
}

/** content 是结构化 JSON，卡片上只露一行压缩预览，详情再展开。 */
export function memoryContentPreview(content: Record<string, unknown>, max = 240): string {
  let text: string
  try {
    text = JSON.stringify(content)
  } catch {
    return ''
  }
  if (!text || text === '{}') return ''
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** 一键引用：把一条记忆包成可直接发给对话/画布 Agent 的参考文本。 */
export function buildMemoryReferencePrompt(item: MemoryEntryDto): string {
  const lines = [
    '请把下面这条创作记忆作为本次创作的参考：',
    `- 范围：${MEMORY_SCOPE_LABELS[item.scopeType] ?? item.scopeType} / ${MEMORY_TYPE_LABELS[item.memoryType] ?? item.memoryType}`,
    `- 内容：${memoryHeadline(item)}`,
  ]
  const preview = memoryContentPreview(item.content)
  if (preview && preview !== memoryHeadline(item)) lines.push(`- 详情：${preview}`)
  if (item.tags.length) lines.push(`- 标签：${item.tags.join('、')}`)
  return lines.join('\n')
}

/**
 * 后端 search 只接 query/status/scopes(精确 id)，scope 类型与记忆类型在前端二次筛选；
 * 结果按 scope 分组、组内按更新时间倒序。
 */
export function filterMemoryEntries(
  items: readonly MemoryEntryDto[],
  filters: Partial<Pick<MemoryPageFilters, 'scopeType' | 'memoryType'>>,
): MemoryEntryDto[] {
  return items.filter((item) => (
    (!filters.scopeType || item.scopeType === filters.scopeType)
    && (!filters.memoryType || item.memoryType === filters.memoryType)
  ))
}

export type MemoryScopeGroup = Readonly<{ key: MemoryScopeType; label: string; items: MemoryEntryDto[] }>

const SCOPE_ORDER: readonly MemoryScopeType[] = ['user', 'project', 'book', 'chapter', 'session', 'task']

export function groupMemoryEntriesByScope(items: readonly MemoryEntryDto[]): MemoryScopeGroup[] {
  const byScope = new Map<MemoryScopeType, MemoryEntryDto[]>()
  for (const item of items) {
    const bucket = byScope.get(item.scopeType) ?? []
    bucket.push(item)
    byScope.set(item.scopeType, bucket)
  }
  return SCOPE_ORDER
    .filter((scope) => byScope.has(scope))
    .map((scope) => {
      const groupItems = [...byScope.get(scope)!]
      groupItems.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
      return { key: scope, label: MEMORY_SCOPE_LABELS[scope], items: groupItems }
    })
}
