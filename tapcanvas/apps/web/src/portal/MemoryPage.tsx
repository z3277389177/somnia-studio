import React from 'react'
import {
  IconArchive,
  IconArchiveOff,
  IconBrain,
  IconCopy,
  IconLayoutGridAdd,
  IconLoader2,
  IconMessageCirclePlus,
  IconPencil,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import { deleteMemoryEntry, searchMemoryEntries, updateMemoryEntry, type MemoryEntryDto } from '../api/server'
import { LoginModal } from '../auth/LoginModal'
import { useAuth } from '../auth/store'
import BodyPortal from '../ui/BodyPortal'
import { toast } from '../ui/toast'
import {
  buildMemoryReferencePrompt,
  EMPTY_MEMORY_PAGE_FILTERS,
  filterMemoryEntries,
  groupMemoryEntriesByScope,
  memoryContentPreview,
  memoryHeadline,
  MEMORY_SCOPE_LABELS,
  MEMORY_TYPE_LABELS,
  type MemoryPageFilters,
  type MemoryScopeGroup,
} from './memoryPageModel'
import { startHomeConversation } from './homeSessionsStore'
import { PortalFooter } from './PortalFooter'
import { PortalHeader } from './PortalHeader'
import { useOpenCanvas } from './useOpenCanvas'
import './portal.css'
import './MemoryPage.css'

const SEARCH_DEBOUNCE_MS = 260
const PAGE_LIMIT = 100

const SCOPE_TYPES = Object.keys(MEMORY_SCOPE_LABELS) as Array<keyof typeof MEMORY_SCOPE_LABELS>
const MEMORY_TYPES = Object.keys(MEMORY_TYPE_LABELS) as Array<keyof typeof MEMORY_TYPE_LABELS>

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date)
}

function useDesktopBarSafeArea(): boolean {
  const [desktop, setDesktop] = React.useState(() => (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(min-width: 961px)').matches
  ))
  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(min-width: 961px)')
    const update = (): void => setDesktop(query.matches)
    update()
    query.addEventListener?.('change', update)
    return () => query.removeEventListener?.('change', update)
  }, [])
  return desktop
}

function useMemoryEntries(filters: MemoryPageFilters, enabled: boolean): Readonly<{
  items: MemoryEntryDto[]
  loading: boolean
  error: string | null
  reload: () => void
  /** 编辑保存后就地替换一条，避免整页重拉。 */
  upsert: (next: MemoryEntryDto) => void
}> {
  const [items, setItems] = React.useState<MemoryEntryDto[]>([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [token, setToken] = React.useState(0)
  const keyword = filters.keyword.trim()
  React.useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError(null)
      void searchMemoryEntries({
        ...(keyword ? { query: keyword } : {}),
        status: filters.status,
        limit: PAGE_LIMIT,
      }).then((response) => {
        if (cancelled) return
        setItems(response.items)
      }).catch((reason: unknown) => {
        if (cancelled) return
        setError(reason instanceof Error ? reason.message : String(reason))
      }).finally(() => {
        if (!cancelled) setLoading(false)
      })
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [enabled, keyword, filters.status, token])
  return {
    items,
    loading,
    error,
    reload: React.useCallback(() => setToken((n) => n + 1), []),
    upsert: React.useCallback((next: MemoryEntryDto) => {
      setItems((current) => current.map((item) => (item.id === next.id ? next : item)))
    }, []),
  }
}

type EntryActions = Readonly<{
  onBring: () => void
  onCanvas: () => void
  onCopy: () => void
  onEdit: () => void
  onToggleArchive: () => void
  onDelete: () => void
}>

function MemoryCard({ item, actions, expanded, onToggleExpand }: Readonly<{
  item: MemoryEntryDto
  actions: EntryActions
  expanded: boolean
  onToggleExpand: () => void
}>): JSX.Element {
  const headline = memoryHeadline(item)
  const preview = memoryContentPreview(item.content)
  const archived = item.status === 'archived'
  return (
    <article className={`memory-card${archived ? ' is-archived' : ''}`}>
      <button type="button" className="memory-card__headline" onClick={onToggleExpand} title={preview ? '展开详情' : headline}>
        {headline}
      </button>
      <div className="memory-card__meta">
        <span className={`memory-card__type memory-card__type--${item.memoryType}`}>{MEMORY_TYPE_LABELS[item.memoryType]}</span>
        <span className="memory-card__scope" title={item.scopeId}>{MEMORY_SCOPE_LABELS[item.scopeType]} · {item.scopeId}</span>
        <time className="memory-card__time" dateTime={item.updatedAt}>{formatTime(item.updatedAt)}</time>
        {archived ? <span className="memory-card__archived">已归档</span> : null}
      </div>
      {item.tags.length ? (
        <div className="memory-card__tags">
          {item.tags.map((tag) => <span key={tag} className="memory-card__tag">{tag}</span>)}
        </div>
      ) : null}
      {expanded && preview ? <pre className="memory-card__content">{JSON.stringify(item.content, null, 2)}</pre> : null}
      <div className="memory-card__actions">
        <button type="button" className="memory-card__action" onClick={actions.onBring} title="引用到新对话">
          <IconMessageCirclePlus size={15} stroke={1.9} aria-hidden="true" />对话
        </button>
        <button type="button" className="memory-card__action" onClick={actions.onCanvas} title="带入新画布">
          <IconLayoutGridAdd size={15} stroke={1.9} aria-hidden="true" />画布
        </button>
        <button type="button" className="memory-card__icon" onClick={actions.onCopy} aria-label="复制引用文本" title="复制引用文本">
          <IconCopy size={15} stroke={1.9} aria-hidden="true" />
        </button>
        <button type="button" className="memory-card__icon" onClick={actions.onEdit} aria-label="编辑记忆" title="编辑">
          <IconPencil size={15} stroke={1.9} aria-hidden="true" />
        </button>
        <button type="button" className="memory-card__icon" onClick={actions.onToggleArchive} aria-label={archived ? '恢复记忆' : '归档记忆'} title={archived ? '恢复' : '归档'}>
          {archived ? <IconArchiveOff size={15} stroke={1.9} aria-hidden="true" /> : <IconArchive size={15} stroke={1.9} aria-hidden="true" />}
        </button>
        <button type="button" className="memory-card__icon memory-card__icon--danger" onClick={actions.onDelete} aria-label="删除记忆" title="删除">
          <IconTrash size={15} stroke={1.9} aria-hidden="true" />
        </button>
      </div>
    </article>
  )
}

function MemoryGroup({ group, actionsFor, expandedId, onToggleExpand }: Readonly<{
  group: MemoryScopeGroup
  actionsFor: (item: MemoryEntryDto) => EntryActions
  expandedId: string | null
  onToggleExpand: (id: string) => void
}>): JSX.Element {
  return (
    <section className="memory-group" aria-labelledby={`memory-group-${group.key}`}>
      <div className="memory-group__head">
        <h2 className="memory-group__title" id={`memory-group-${group.key}`}>{group.label}</h2>
        <span className="memory-group__count">{group.items.length}</span>
      </div>
      <div className="memory-group__list">
        {group.items.map((item) => (
          <MemoryCard
            key={item.id}
            item={item}
            actions={actionsFor(item)}
            expanded={expandedId === item.id}
            onToggleExpand={() => onToggleExpand(item.id)}
          />
        ))}
      </div>
    </section>
  )
}

function MemoryEditDialog({ item, onClose, onSaved }: Readonly<{
  item: MemoryEntryDto
  onClose: () => void
  onSaved: (next: MemoryEntryDto) => void
}>): JSX.Element {
  const [title, setTitle] = React.useState(item.title ?? '')
  const [summaryText, setSummaryText] = React.useState(item.summaryText ?? '')
  const [tags, setTags] = React.useState(item.tags.join('、'))
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const submit = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const next = await updateMemoryEntry(item.id, {
        title: title.trim() || null,
        summaryText: summaryText.trim() || null,
        tags: tags.split(/[、,，\s]+/).map((t) => t.trim()).filter(Boolean),
      })
      onSaved(next)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="memory-dialog" role="dialog" aria-modal="true" aria-label="编辑记忆">
      <div className="memory-dialog__backdrop" onClick={onClose} />
      <div className="memory-dialog__panel">
        <header className="memory-dialog__head">
          <h3>编辑记忆</h3>
          <button type="button" className="memory-dialog__close" aria-label="关闭" onClick={onClose}>
            <IconX size={16} stroke={2} aria-hidden="true" />
          </button>
        </header>
        <label className="memory-dialog__field">
          <span>标题</span>
          <input value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder="可选" />
        </label>
        <label className="memory-dialog__field">
          <span>摘要</span>
          <textarea value={summaryText} maxLength={2000} rows={4} onChange={(event) => setSummaryText(event.target.value)} placeholder="这条记忆的一句话内容" />
        </label>
        <label className="memory-dialog__field">
          <span>标签</span>
          <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="用顿号或逗号分隔" />
        </label>
        {error ? <p className="memory-dialog__error" role="alert">{error}</p> : null}
        <footer className="memory-dialog__actions">
          <button type="button" className="memory-dialog__btn" onClick={onClose} disabled={saving}>取消</button>
          <button type="button" className="memory-dialog__btn memory-dialog__btn--primary" onClick={() => void submit()} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  )
}

// 创作记忆：浏览 / 搜索 / 管理 Somnia 在对话与画布里沉淀的记忆，一键引用到新对话或画布。
export default function MemoryPage(): JSX.Element {
  const token = useAuth((state) => state.token)
  const desktopBarSafeArea = useDesktopBarSafeArea()
  const [filters, setFilters] = React.useState<MemoryPageFilters>(EMPTY_MEMORY_PAGE_FILTERS)
  const [loginOpen, setLoginOpen] = React.useState(false)
  const [expandedId, setExpandedId] = React.useState<string | null>(null)
  const [editing, setEditing] = React.useState<MemoryEntryDto | null>(null)
  const [deleting, setDeleting] = React.useState<MemoryEntryDto | null>(null)
  const [deletingBusy, setDeletingBusy] = React.useState(false)
  const query = useMemoryEntries(filters, Boolean(token))
  const { openCanvas } = useOpenCanvas({ onRequestLogin: () => setLoginOpen(true) })
  const requestLogin = React.useCallback((): void => setLoginOpen(true), [])

  const visible = React.useMemo(() => filterMemoryEntries(query.items, filters), [query.items, filters])
  const groups = React.useMemo(() => groupMemoryEntriesByScope(visible), [visible])
  const filtered = Boolean(filters.scopeType || filters.memoryType || filters.keyword.trim())

  const actionsFor = (item: MemoryEntryDto): EntryActions => ({
    onBring: () => startHomeConversation({ prompt: buildMemoryReferencePrompt(item), referenceUrls: [] }),
    onCanvas: () => { void openCanvas(buildMemoryReferencePrompt(item), [], { name: `记忆 · ${memoryHeadline(item)}` }) },
    onCopy: () => {
      void navigator.clipboard.writeText(buildMemoryReferencePrompt(item))
        .then(() => toast('引用文本已复制', 'success'))
        .catch(() => toast('复制失败', 'error'))
    },
    onEdit: () => setEditing(item),
    onToggleArchive: () => {
      const nextStatus = item.status === 'archived' ? 'active' : 'archived'
      void updateMemoryEntry(item.id, { status: nextStatus })
        .then(() => { toast(nextStatus === 'archived' ? '已归档' : '已恢复', 'success'); query.reload() })
        .catch((reason: unknown) => toast(reason instanceof Error ? reason.message : '操作失败', 'error'))
    },
    onDelete: () => setDeleting(item),
  })

  const confirmDelete = async () => {
    if (!deleting) return
    setDeletingBusy(true)
    try {
      await deleteMemoryEntry(deleting.id)
      toast('记忆已删除', 'success')
      setDeleting(null)
      query.reload()
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : '删除失败', 'error')
    } finally {
      setDeletingBusy(false)
    }
  }

  return (
    <div className="memory-page">
      <PortalHeader active="memory" onRequestLogin={requestLogin} />
      <div className="tc-portal-scroll-area">
        <main className="memory-library">
          <header className="memory-library__bar" style={desktopBarSafeArea ? { paddingRight: 280 } : undefined}>
            <h1 className="memory-library__title">创作记忆</h1>
            {token ? (
              <>
                <div className="memory-library__tabs" role="tablist" aria-label="记忆状态">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filters.status === 'active'}
                    className={`memory-library__tab${filters.status === 'active' ? ' is-active' : ''}`}
                    onClick={() => setFilters((f) => ({ ...f, status: 'active' }))}
                  >
                    活跃
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filters.status === 'archived'}
                    className={`memory-library__tab${filters.status === 'archived' ? ' is-active' : ''}`}
                    onClick={() => setFilters((f) => ({ ...f, status: 'archived' }))}
                  >
                    已归档
                  </button>
                </div>
                <label className="memory-library__search">
                  <IconSearch size={15} stroke={1.8} aria-hidden="true" />
                  <input
                    className="memory-library__search-input"
                    aria-label="搜索记忆"
                    placeholder="搜索记忆内容或标签"
                    value={filters.keyword}
                    onChange={(event) => setFilters((f) => ({ ...f, keyword: event.target.value }))}
                  />
                  {filters.keyword ? (
                    <button type="button" className="memory-library__search-clear" aria-label="清空搜索" onClick={() => setFilters((f) => ({ ...f, keyword: '' }))}>
                      <IconX size={13} stroke={2} aria-hidden="true" />
                    </button>
                  ) : null}
                </label>
                <button
                  type="button"
                  className="memory-library__refresh"
                  aria-label="刷新"
                  title="刷新"
                  disabled={query.loading}
                  onClick={query.reload}
                >
                  {query.loading ? <IconLoader2 className="memory-library__spinner" size={16} stroke={1.9} /> : <IconRefresh size={16} stroke={1.9} />}
                </button>
              </>
            ) : null}
          </header>

          {!token ? (
            <div className="memory-library__state">
              <IconBrain size={30} stroke={1.5} aria-hidden="true" />
              <p>登录后查看你的创作记忆</p>
              <button type="button" className="memory-library__state-action" onClick={requestLogin}>登录</button>
            </div>
          ) : (
            <>
              <div className="memory-library__filters">
                <div className="memory-library__filter-row">
                  <span className="memory-library__filter-label">范围</span>
                  <button type="button" className={`memory-library__chip${!filters.scopeType ? ' is-active' : ''}`} onClick={() => setFilters((f) => ({ ...f, scopeType: '' }))}>全部</button>
                  {SCOPE_TYPES.map((scope) => (
                    <button key={scope} type="button" className={`memory-library__chip${filters.scopeType === scope ? ' is-active' : ''}`} onClick={() => setFilters((f) => ({ ...f, scopeType: scope }))}>
                      {MEMORY_SCOPE_LABELS[scope]}
                    </button>
                  ))}
                </div>
                <div className="memory-library__filter-row">
                  <span className="memory-library__filter-label">类型</span>
                  <button type="button" className={`memory-library__chip${!filters.memoryType ? ' is-active' : ''}`} onClick={() => setFilters((f) => ({ ...f, memoryType: '' }))}>全部</button>
                  {MEMORY_TYPES.map((type) => (
                    <button key={type} type="button" className={`memory-library__chip${filters.memoryType === type ? ' is-active' : ''}`} onClick={() => setFilters((f) => ({ ...f, memoryType: type }))}>
                      {MEMORY_TYPE_LABELS[type]}
                    </button>
                  ))}
                </div>
              </div>

              {query.error && !query.items.length ? (
                <div className="memory-library__state" role="alert">
                  <p>{query.error}</p>
                  <button type="button" className="memory-library__state-action" onClick={query.reload}>重试</button>
                </div>
              ) : (
                <>
                  <p className="memory-library__note" role="status">
                    {query.loading ? '正在加载…' : `${visible.length} 条记忆${filters.status === 'active' && query.items.length >= PAGE_LIMIT ? '（单次最多展示 100 条，可用搜索缩小范围）' : ''}`}
                  </p>
                  {groups.map((group) => (
                    <MemoryGroup key={group.key} group={group} actionsFor={actionsFor} expandedId={expandedId} onToggleExpand={(id) => setExpandedId((cur) => (cur === id ? null : id))} />
                  ))}
                  {!query.loading && !visible.length ? (
                    <div className="memory-library__state">
                      <IconBrain size={30} stroke={1.5} aria-hidden="true" />
                      <p>{filtered ? '没有匹配的记忆' : filters.status === 'archived' ? '还没有归档的记忆' : '还没有沉淀任何记忆'}</p>
                      {filtered ? (
                        <button type="button" className="memory-library__state-action" onClick={() => setFilters(EMPTY_MEMORY_PAGE_FILTERS)}>查看全部</button>
                      ) : (
                        <button type="button" className="memory-library__state-action" onClick={() => startHomeConversation()}>去创作对话</button>
                      )}
                    </div>
                  ) : null}
                  {query.error && query.items.length ? (
                    <p className="memory-library__note is-error" role="alert">{query.error}</p>
                  ) : null}
                </>
              )}
            </>
          )}
        </main>
        <PortalFooter />
      </div>
      <LoginModal opened={loginOpen} onClose={() => setLoginOpen(false)} />
      {editing ? (
        <BodyPortal>
          <MemoryEditDialog
            item={editing}
            onClose={() => setEditing(null)}
            onSaved={(next) => { setEditing(null); toast('记忆已更新', 'success'); query.upsert(next) }}
          />
        </BodyPortal>
      ) : null}
      {deleting ? (
        <BodyPortal>
          <div className="memory-dialog" role="dialog" aria-modal="true" aria-label="删除记忆">
            <div className="memory-dialog__backdrop" onClick={() => { if (!deletingBusy) setDeleting(null) }} />
            <div className="memory-dialog__panel memory-dialog__panel--sm">
              <h3>删除这条记忆？</h3>
              <p className="memory-dialog__confirm-text">{memoryHeadline(deleting)}</p>
              <p className="memory-dialog__confirm-hint">删除后不再出现在对话与画布的记忆检索里，无法恢复。</p>
              <footer className="memory-dialog__actions">
                <button type="button" className="memory-dialog__btn" onClick={() => setDeleting(null)} disabled={deletingBusy}>取消</button>
                <button type="button" className="memory-dialog__btn memory-dialog__btn--danger" onClick={() => void confirmDelete()} disabled={deletingBusy}>
                  {deletingBusy ? '删除中…' : '删除'}
                </button>
              </footer>
            </div>
          </div>
        </BodyPortal>
      ) : null}
    </div>
  )
}
