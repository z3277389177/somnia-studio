import React from 'react'
import {
  IconArrowUpRight,
  IconBook,
  IconBox,
  IconCheck,
  IconCopy,
  IconFileText,
  IconLoader2,
  IconMapPin,
  IconPalette,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUpload,
  IconUserPlus,
  IconUsers,
  IconWorld,
  IconX,
} from '@tabler/icons-react'
import {
  createWorldInfoEntry,
  deleteWorldInfoEntry,
  getWorldInfoWorkspace,
  listAiCharacterLibraryCharacters,
  previewWorldInfo,
  saveWorldInfoEntry,
  uploadServerAssetFile,
  type MaterialAssetDto,
  type WorldInfoPreviewDto,
  type WorldInfoWorkspaceDto,
} from '../api/server'
import type { AiCharacterLibraryCharacterDto } from '@tapcanvas/character-bible-protocol'
import { useAuth } from '../auth/store'
import BodyPortal from '../ui/BodyPortal'
import { toast } from '../ui/toast'
import { buildStudioUrl } from '../utils/appRoutes'
import { spaNavigate } from '../utils/spaNavigate'
import { PortalHeader } from './PortalHeader'
import { usePortalShell } from './PortalShellContext'
import { useProjectLibrary } from './useProjectLibrary'
import {
  buildCharacterImportPayload,
  entryToFormValues,
  filterWorldEntries,
  formValuesToSavePayload,
  readWorldEntryImageUrl,
  readWorldInfoPrompt,
  splitTriggerKeys,
  WORLD_KIND_FILTERS,
  WORLD_KIND_OPTIONS,
  worldKindLabel,
  type WorldInfoEntryKind,
  type WorldInfoFormValues,
  type WorldInfoKindFilter,
} from './worldPageModel'
import './WorldPage.css'

const PROJECT_STORAGE_KEY = 'somnia.world.projectId'
const DEFAULT_SHOT_TEXT = '主角走进客厅，镜头缓缓推进'

type CreateFormValues = {
  name: string
  kind: WorldInfoEntryKind
  imageUrl: string
  triggerKeysText: string
  lockText: string
  negativeText: string
  constant: boolean
}

const EMPTY_CREATE_FORM: CreateFormValues = {
  name: '',
  kind: 'character',
  imageUrl: '',
  triggerKeysText: '',
  lockText: '',
  negativeText: '',
  constant: false,
}

function resolveErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message.trim() : fallback
}

function readInitialProjectId(): string {
  if (typeof window === 'undefined') return ''
  const fromQuery = new URLSearchParams(window.location.search).get('project')?.trim() || ''
  if (fromQuery) return fromQuery
  try {
    return window.localStorage.getItem(PROJECT_STORAGE_KEY)?.trim() || ''
  } catch {
    return ''
  }
}

function entryKindIcon(kind: string): JSX.Element {
  if (kind === 'character') return <IconUsers size={16} stroke={1.8} aria-hidden="true" />
  if (kind === 'scene') return <IconMapPin size={16} stroke={1.8} aria-hidden="true" />
  if (kind === 'prop') return <IconBox size={16} stroke={1.8} aria-hidden="true" />
  if (kind === 'style') return <IconPalette size={16} stroke={1.8} aria-hidden="true" />
  return <IconFileText size={16} stroke={1.8} aria-hidden="true" />
}

function entryThumb(entry: MaterialAssetDto): JSX.Element {
  const url = readWorldEntryImageUrl(entry)
  if (url) {
    return <img className="world-thumb" src={url} alt={entry.name} loading="lazy" />
  }
  return <span className="world-thumb world-thumb--placeholder">{entryKindIcon(entry.kind)}</span>
}

function entryTriggerKeys(entry: MaterialAssetDto): string[] {
  const prompt = readWorldInfoPrompt(entry.latestVersion?.data)
  return prompt.triggerKeys ?? []
}

function isEditableEntry(entry: MaterialAssetDto): boolean {
  return entry.scope !== 'official'
}

export default function WorldPage(): JSX.Element {
  const auth = useAuth()
  const portalShell = usePortalShell()
  const projectLibrary = useProjectLibrary(auth.token, 0)
  const projects = projectLibrary.projects

  const [projectId, setProjectId] = React.useState(readInitialProjectId)
  const [workspace, setWorkspace] = React.useState<WorldInfoWorkspaceDto | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [reloadNonce, setReloadNonce] = React.useState(0)
  const [refreshKey, setRefreshKey] = React.useState(0)
  const [selectedId, setSelectedId] = React.useState('')
  const [kindFilter, setKindFilter] = React.useState<WorldInfoKindFilter>('all')
  const [query, setQuery] = React.useState('')
  const [form, setForm] = React.useState<WorldInfoFormValues | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const [deleteConfirm, setDeleteConfirm] = React.useState(false)
  const [editorError, setEditorError] = React.useState('')
  const [uploading, setUploading] = React.useState(false)
  const uploadInputRef = React.useRef<HTMLInputElement | null>(null)

  const [shotText, setShotText] = React.useState(DEFAULT_SHOT_TEXT)
  const [preview, setPreview] = React.useState<WorldInfoPreviewDto | null>(null)
  const [previewLoading, setPreviewLoading] = React.useState(false)
  const [previewError, setPreviewError] = React.useState('')

  const [createOpen, setCreateOpen] = React.useState(false)
  const [createForm, setCreateForm] = React.useState<CreateFormValues>(EMPTY_CREATE_FORM)
  const [creating, setCreating] = React.useState(false)
  const [createError, setCreateError] = React.useState('')

  const [importOpen, setImportOpen] = React.useState(false)
  const [importCharacters, setImportCharacters] = React.useState<AiCharacterLibraryCharacterDto[]>([])
  const [importLoading, setImportLoading] = React.useState(false)
  const [importError, setImportError] = React.useState('')
  const [importQuery, setImportQuery] = React.useState('')
  const [importingId, setImportingId] = React.useState('')

  const updateForm = (patch: Partial<WorldInfoFormValues>): void => {
    setForm((current) => (current ? { ...current, ...patch } : current))
  }

  const updateCreateForm = (patch: Partial<CreateFormValues>): void => {
    setCreateForm((current) => ({ ...current, ...patch }))
  }

  // 项目切换：URL 优先，其次本地记忆，最终回落到第一个项目。
  React.useEffect(() => {
    if (projectLibrary.loading || projects.length === 0) return
    if (projectId && projects.some((project) => project.id === projectId)) return
    setProjectId(projects[0].id)
  }, [projectLibrary.loading, projects, projectId])

  React.useEffect(() => {
    if (!projectId) return
    try {
      window.localStorage.setItem(PROJECT_STORAGE_KEY, projectId)
    } catch {
      // 忽略受限环境下的存储异常
    }
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (params.get('project') === projectId) return
    params.set('project', projectId)
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}?${params.toString()}`,
    )
  }, [projectId])

  const loadWorkspace = React.useCallback(async (targetProjectId: string): Promise<void> => {
    if (!auth.token || !targetProjectId) return
    setLoading(true)
    setError('')
    try {
      const data = await getWorldInfoWorkspace(targetProjectId)
      setWorkspace(data)
      setSelectedId((current) => (
        current && data.entries.some((entry) => entry.id === current)
          ? current
          : (data.entries[0]?.id ?? '')
      ))
    } catch (reason: unknown) {
      setWorkspace(null)
      setError(resolveErrorMessage(reason, '角色与世界加载失败'))
    } finally {
      setLoading(false)
    }
  }, [auth.token])

  React.useEffect(() => {
    void loadWorkspace(projectId)
  }, [loadWorkspace, projectId, reloadNonce])

  const selectedEntry = React.useMemo(
    () => workspace?.entries.find((entry) => entry.id === selectedId) ?? null,
    [workspace, selectedId],
  )

  React.useEffect(() => {
    setForm(selectedEntry ? entryToFormValues(selectedEntry) : null)
    setDeleteConfirm(false)
    setEditorError('')
  }, [
    selectedEntry?.id,
    selectedEntry?.name,
    selectedEntry?.updatedAt,
    selectedEntry?.latestVersion?.version,
  ])

  const baselineForm = React.useMemo(
    () => (selectedEntry ? entryToFormValues(selectedEntry) : null),
    [selectedEntry],
  )
  const dirty = React.useMemo(
    () => Boolean(form && baselineForm && JSON.stringify(form) !== JSON.stringify(baselineForm)),
    [form, baselineForm],
  )

  const visibleEntries = React.useMemo(
    () => filterWorldEntries({ entries: workspace?.entries ?? [], kind: kindFilter, query }),
    [workspace?.entries, kindFilter, query],
  )

  // 实时预览：输入停顿 240ms 后调用后端同源引擎，拿到真实注入结果。
  React.useEffect(() => {
    if (!auth.token || !projectId) return
    const text = shotText
    if (!text.trim()) {
      setPreview(null)
      setPreviewError('')
      setPreviewLoading(false)
      return
    }
    let active = true
    setPreviewLoading(true)
    const timer = window.setTimeout(() => {
      previewWorldInfo(projectId, text)
        .then((result) => {
          if (!active) return
          setPreview(result)
          setPreviewError('')
        })
        .catch((reason: unknown) => {
          if (!active) return
          setPreview(null)
          setPreviewError(resolveErrorMessage(reason, '注入预览加载失败'))
        })
        .finally(() => {
          if (active) setPreviewLoading(false)
        })
    }, 240)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [auth.token, projectId, shotText, refreshKey])

  React.useEffect(() => {
    if (!createOpen && !importOpen) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setCreateOpen(false)
      setImportOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [createOpen, importOpen])

  const handleSelectProject = (nextProjectId: string): void => {
    setSelectedId('')
    setWorkspace(null)
    setForm(null)
    setProjectId(nextProjectId)
  }

  const handleSave = async (): Promise<void> => {
    if (!form || !selectedEntry || saving || !isEditableEntry(selectedEntry)) return
    const name = form.name.trim()
    if (!name) {
      setEditorError('名称不能为空')
      return
    }
    setSaving(true)
    setEditorError('')
    try {
      const payload = formValuesToSavePayload(form)
      const result = await saveWorldInfoEntry(selectedEntry.id, payload)
      setWorkspace((current) => (current
        ? {
            ...current,
            entries: current.entries.map((entry) => (
              entry.id === result.asset.id
                ? { ...result.asset, latestVersion: result.asset.latestVersion ?? entry.latestVersion }
                : entry
            )),
          }
        : current))
      setForm(entryToFormValues(result.asset))
      setRefreshKey((value) => value + 1)
      toast('已保存', 'success')
    } catch (reason: unknown) {
      const message = resolveErrorMessage(reason, '保存失败')
      setEditorError(message)
      toast(message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!selectedEntry || deleting) return
    setDeleting(true)
    setEditorError('')
    try {
      await deleteWorldInfoEntry(selectedEntry.id)
      const remaining = (workspace?.entries ?? []).filter((entry) => entry.id !== selectedEntry.id)
      setWorkspace((current) => (current ? { ...current, entries: remaining } : current))
      setSelectedId(remaining[0]?.id ?? '')
      setDeleteConfirm(false)
      setRefreshKey((value) => value + 1)
      toast('已删除', 'success')
    } catch (reason: unknown) {
      const message = resolveErrorMessage(reason, '删除失败')
      setEditorError(message)
      toast(message, 'error')
    } finally {
      setDeleting(false)
    }
  }

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || !form) return
    setUploading(true)
    try {
      const uploaded = await uploadServerAssetFile(
        file,
        file.name,
        projectId ? { projectId } : undefined,
      )
      const data = uploaded.data && typeof uploaded.data === 'object'
        ? uploaded.data as Record<string, unknown>
        : undefined
      const url = String(data?.url || data?.fileUrl || '').trim()
      if (!url) throw new Error('上传未返回图片地址')
      setForm((current) => (current ? { ...current, imageUrl: url } : current))
      toast('参考图已上传', 'success')
    } catch (reason: unknown) {
      toast(resolveErrorMessage(reason, '参考图上传失败'), 'error')
    } finally {
      setUploading(false)
    }
  }

  const openCreate = (): void => {
    setCreateForm({ ...EMPTY_CREATE_FORM, kind: kindFilter !== 'all' && kindFilter !== 'other' ? kindFilter : 'character' })
    setCreateError('')
    setCreateOpen(true)
  }

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (creating) return
    const name = createForm.name.trim()
    if (!name) {
      setCreateError('名称不能为空')
      return
    }
    setCreating(true)
    setCreateError('')
    try {
      const triggerKeys = splitTriggerKeys(createForm.triggerKeysText)
      const lockText = createForm.lockText.trim()
      const negativeText = createForm.negativeText.trim()
      const hasWi = triggerKeys.length > 0 || Boolean(lockText) || Boolean(negativeText) || createForm.constant
      const result = await createWorldInfoEntry({
        projectId,
        kind: createForm.kind,
        name,
        ...(createForm.imageUrl.trim() ? { imageUrl: createForm.imageUrl.trim() } : {}),
        ...(hasWi
          ? {
              wi: {
                ...(triggerKeys.length ? { triggerKeys } : {}),
                ...(lockText ? { lockText } : {}),
                ...(negativeText ? { negativeText } : {}),
                constant: createForm.constant,
                tailReinforce: true,
                priority: 100,
              },
            }
          : {}),
      })
      const created: MaterialAssetDto = { ...result.asset, latestVersion: result.version }
      setWorkspace((current) => (current
        ? { ...current, entries: [created, ...current.entries] }
        : current))
      setSelectedId(created.id)
      setKindFilter('all')
      setQuery('')
      setCreateOpen(false)
      setRefreshKey((value) => value + 1)
      toast('条目已创建', 'success')
    } catch (reason: unknown) {
      setCreateError(resolveErrorMessage(reason, '创建失败'))
    } finally {
      setCreating(false)
    }
  }

  const openImport = (): void => {
    setImportOpen(true)
    setImportError('')
    setImportQuery('')
    setImportLoading(true)
    listAiCharacterLibraryCharacters({ limit: 200, withTotal: false })
      .then((result) => {
        setImportCharacters(Array.isArray(result.characters) ? result.characters : [])
      })
      .catch((reason: unknown) => {
        setImportCharacters([])
        setImportError(resolveErrorMessage(reason, '角色库加载失败'))
      })
      .finally(() => setImportLoading(false))
  }

  const handleImportCharacter = async (character: AiCharacterLibraryCharacterDto): Promise<void> => {
    if (importingId) return
    setImportingId(character.id)
    setImportError('')
    try {
      const seed = buildCharacterImportPayload(character)
      const result = await createWorldInfoEntry({
        projectId,
        kind: 'character',
        name: seed.name,
        ...(seed.imageUrl ? { imageUrl: seed.imageUrl } : {}),
        wi: seed.wi,
      })
      const created: MaterialAssetDto = { ...result.asset, latestVersion: result.version }
      setWorkspace((current) => (current
        ? { ...current, entries: [created, ...current.entries] }
        : current))
      setSelectedId(created.id)
      setKindFilter('all')
      setQuery('')
      setImportOpen(false)
      setRefreshKey((value) => value + 1)
      toast(`已导入「${seed.name}」`, 'success')
    } catch (reason: unknown) {
      setImportError(resolveErrorMessage(reason, '导入失败'))
    } finally {
      setImportingId('')
    }
  }

  const importVisible = React.useMemo(() => {
    const keyword = importQuery.trim().toLocaleLowerCase()
    if (!keyword) return importCharacters
    return importCharacters.filter((character) => [
      character.identity_hint,
      character.name,
      character.character_id,
      character.outfit,
      character.distinctive_features,
      character.filter_worldview,
    ].some((value) => typeof value === 'string' && value.toLocaleLowerCase().includes(keyword)))
  }, [importCharacters, importQuery])

  const copyPrompt = (text: string): void => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
    void navigator.clipboard.writeText(text)
      .then(() => toast('已复制', 'success'))
      .catch(() => toast('复制失败', 'error'))
  }

  const hasProjects = projects.length > 0
  const injectionEnabled = Boolean(workspace?.injectionEnabled ?? preview?.injectionEnabled)
  const styleLock = workspace?.style.styleLock ?? null
  const styleImages = workspace?.style.styleImages ?? []
  const lookBible = workspace?.lookBible ?? null

  return (
    <div className="world-page">
      <PortalHeader active="world" />
      <div className="tc-portal-scroll-area">
        <main className="world-main">
          <header className="world-head">
            <div className="world-head__title-group">
              <h1 className="world-head__title">角色与世界</h1>
              {auth.token && hasProjects ? (
                <label className="world-project">
                  <select
                    className="world-project__select"
                    aria-label="选择项目"
                    value={projectId}
                    onChange={(event) => handleSelectProject(event.currentTarget.value)}
                  >
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>{project.name || '未命名项目'}</option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
            {auth.token && hasProjects ? (
              <div className="world-head__tools">
                <button type="button" className="world-btn" onClick={openImport}>
                  <IconUserPlus size={15} stroke={1.9} aria-hidden="true" />
                  从角色库导入
                </button>
                <button type="button" className="world-btn world-btn--primary" onClick={openCreate}>
                  <IconPlus size={15} stroke={2} aria-hidden="true" />
                  新建条目
                </button>
              </div>
            ) : null}
          </header>

          {!auth.token ? (
            <section className="world-state">
              <IconWorld size={30} stroke={1.5} aria-hidden="true" />
              <p>登录后管理项目的角色与世界</p>
              <button type="button" className="world-btn world-btn--primary" onClick={portalShell.requestLogin}>登录</button>
            </section>
          ) : projectLibrary.error && !hasProjects ? (
            <section className="world-state" role="alert">
              <p>{projectLibrary.error}</p>
              <button type="button" className="world-btn" onClick={projectLibrary.reload}>重试</button>
            </section>
          ) : projectLibrary.loading && !hasProjects ? (
            <section className="world-state" role="status">
              <IconLoader2 className="world-spin" size={22} stroke={1.8} aria-hidden="true" />
              <p>正在加载项目…</p>
            </section>
          ) : !hasProjects ? (
            <section className="world-state">
              <IconWorld size={30} stroke={1.5} aria-hidden="true" />
              <p>还没有画布项目</p>
              <button type="button" className="world-btn world-btn--primary" onClick={() => spaNavigate('/canvas')}>去我的画布</button>
            </section>
          ) : error && !workspace ? (
            <section className="world-state" role="alert">
              <p>{error}</p>
              <button type="button" className="world-btn" onClick={() => setReloadNonce((value) => value + 1)}>重试</button>
            </section>
          ) : loading && !workspace ? (
            <section className="world-state" role="status">
              <IconLoader2 className="world-spin" size={22} stroke={1.8} aria-hidden="true" />
              <p>正在加载角色与世界…</p>
            </section>
          ) : (
            <div className="world-layout">
              <aside className="world-panel world-list-panel" aria-label="世界书条目列表">
                <div className="world-filters" role="tablist" aria-label="条目类型">
                  {WORLD_KIND_FILTERS.map((filter) => (
                    <button
                      key={filter.key}
                      type="button"
                      role="tab"
                      aria-selected={kindFilter === filter.key}
                      className={`world-filter${kindFilter === filter.key ? ' is-active' : ''}`}
                      onClick={() => setKindFilter(filter.key)}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>
                <label className="world-search">
                  <IconSearch size={15} stroke={1.8} aria-hidden="true" />
                  <input
                    className="world-search__input"
                    aria-label="搜索条目"
                    placeholder="搜索名称、触发词或提示词"
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                  />
                  {query ? (
                    <button type="button" className="world-search__clear" aria-label="清空搜索" onClick={() => setQuery('')}>
                      <IconX size={13} stroke={2} aria-hidden="true" />
                    </button>
                  ) : null}
                </label>
                <div className="world-list">
                  {visibleEntries.map((entry) => {
                    const active = entry.id === selectedId
                    const keys = entryTriggerKeys(entry)
                    const prompt = readWorldInfoPrompt(entry.latestVersion?.data)
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`world-entry${active ? ' is-active' : ''}`}
                        aria-current={active ? 'true' : undefined}
                        onClick={() => setSelectedId(entry.id)}
                      >
                        {entryThumb(entry)}
                        <span className="world-entry__body">
                          <span className="world-entry__name">{entry.name}</span>
                          <span className="world-entry__meta">
                            <span className="world-entry__kind">{worldKindLabel(entry.kind)}</span>
                            {keys.length > 0 ? <span className="world-entry__count">{keys.length} 触发词</span> : null}
                            {prompt.constant ? <span className="world-entry__chip">常驻</span> : null}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                  {!loading && visibleEntries.length === 0 ? (
                    <div className="world-list__empty">
                      <p>{(workspace?.entries.length ?? 0) === 0 ? '这个项目还没有角色与世界条目' : '没有匹配的条目'}</p>
                      {(workspace?.entries.length ?? 0) === 0 ? (
                        <button type="button" className="world-btn" onClick={openCreate}>
                          <IconPlus size={15} stroke={2} aria-hidden="true" />
                          新建条目
                        </button>
                      ) : (
                        <button type="button" className="world-btn" onClick={() => { setQuery(''); setKindFilter('all') }}>
                          查看全部
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              </aside>

              <section className="world-panel world-editor" aria-label="条目编辑">
                {selectedEntry && form ? (
                  <>
                    <div className="world-editor__head">
                      {form.imageUrl ? (
                        <img className="world-editor__cover" src={form.imageUrl} alt={form.name || '参考图'} />
                      ) : (
                        <span className="world-editor__cover world-editor__cover--placeholder">
                          {entryKindIcon(selectedEntry.kind)}
                        </span>
                      )}
                      <div className="world-editor__heading">
                        <span className="world-editor__kind">
                          {entryKindIcon(selectedEntry.kind)}
                          {worldKindLabel(selectedEntry.kind)}
                        </span>
                        {!isEditableEntry(selectedEntry) ? <span className="world-badge">官方只读</span> : null}
                      </div>
                      <div className="world-editor__head-actions">
                        {deleteConfirm ? (
                          <>
                            <button type="button" className="world-btn world-btn--danger" disabled={deleting} onClick={() => void handleDelete()}>
                              {deleting ? <IconLoader2 className="world-spin" size={15} aria-hidden="true" /> : null}
                              确认删除
                            </button>
                            <button type="button" className="world-btn" onClick={() => setDeleteConfirm(false)}>取消</button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="world-icon-btn"
                            aria-label="删除条目"
                            title="删除条目"
                            disabled={!isEditableEntry(selectedEntry) || saving}
                            onClick={() => setDeleteConfirm(true)}
                          >
                            <IconTrash size={16} stroke={1.8} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="world-form">
                      <label className="world-field">
                        <span className="world-field__label">名称</span>
                        <input
                          className="world-input"
                          value={form.name}
                          disabled={!isEditableEntry(selectedEntry)}
                          maxLength={200}
                          onChange={(event) => updateForm({ name: event.currentTarget.value })}
                        />
                      </label>

                      <div className="world-field">
                        <span className="world-field__label">参考图</span>
                        <div className="world-image-row">
                          <input
                            className="world-input"
                            aria-label="参考图地址"
                            placeholder="https://…"
                            value={form.imageUrl}
                            disabled={!isEditableEntry(selectedEntry)}
                            onChange={(event) => updateForm({ imageUrl: event.currentTarget.value })}
                          />
                          <input
                            ref={uploadInputRef}
                            className="world-hidden-input"
                            type="file"
                            accept="image/*"
                            onChange={(event) => void handleUpload(event)}
                          />
                          <button
                            type="button"
                            className="world-btn"
                            disabled={!isEditableEntry(selectedEntry) || uploading}
                            onClick={() => uploadInputRef.current?.click()}
                          >
                            {uploading ? <IconLoader2 className="world-spin" size={15} aria-hidden="true" /> : <IconUpload size={15} stroke={1.8} aria-hidden="true" />}
                            上传
                          </button>
                          {form.imageUrl ? (
                            <button
                              type="button"
                              className="world-icon-btn"
                              aria-label="清除参考图"
                              title="清除参考图"
                              disabled={!isEditableEntry(selectedEntry)}
                              onClick={() => setForm((current) => (current ? { ...current, imageUrl: '' } : current))}
                            >
                              <IconX size={15} stroke={2} aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <label className="world-field">
                        <span className="world-field__label">触发词</span>
                        <input
                          className="world-input"
                          placeholder="用逗号分隔，如：老李，李医生"
                          value={form.triggerKeysText}
                          disabled={!isEditableEntry(selectedEntry)}
                          onChange={(event) => updateForm({ triggerKeysText: event.currentTarget.value })}
                        />
                      </label>

                      <label className="world-field">
                        <span className="world-field__label">正向锁定</span>
                        <textarea
                          className="world-textarea"
                          rows={4}
                          placeholder="命中时注入到生图 / 生视频的锁定描述"
                          value={form.lockText}
                          disabled={!isEditableEntry(selectedEntry)}
                          onChange={(event) => updateForm({ lockText: event.currentTarget.value })}
                        />
                      </label>

                      <label className="world-field">
                        <span className="world-field__label">负向提示</span>
                        <textarea
                          className="world-textarea world-textarea--compact"
                          rows={2}
                          placeholder="命中时追加到负向提示词"
                          value={form.negativeText}
                          disabled={!isEditableEntry(selectedEntry)}
                          onChange={(event) => updateForm({ negativeText: event.currentTarget.value })}
                        />
                      </label>

                      <div className="world-switches">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={form.constant}
                          className={`world-switch${form.constant ? ' is-on' : ''}`}
                          disabled={!isEditableEntry(selectedEntry)}
                          onClick={() => setForm((current) => (current ? { ...current, constant: !current.constant } : current))}
                        >
                          <span className="world-switch__track" aria-hidden="true"><span className="world-switch__thumb" /></span>
                          常驻注入
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={form.tailReinforce}
                          className={`world-switch${form.tailReinforce ? ' is-on' : ''}`}
                          disabled={!isEditableEntry(selectedEntry)}
                          onClick={() => setForm((current) => (current ? { ...current, tailReinforce: !current.tailReinforce } : current))}
                        >
                          <span className="world-switch__track" aria-hidden="true"><span className="world-switch__thumb" /></span>
                          尾部重述
                        </button>
                        <label className="world-priority">
                          <span className="world-field__label">优先级</span>
                          <input
                            className="world-input world-input--number"
                            type="number"
                            min={0}
                            max={1000}
                            step={10}
                            value={form.priority}
                            disabled={!isEditableEntry(selectedEntry)}
                            onChange={(event) => updateForm({ priority: Number(event.currentTarget.value) })}
                          />
                        </label>
                      </div>
                    </div>

                    {editorError ? <p className="world-editor__error" role="alert">{editorError}</p> : null}

                    {isEditableEntry(selectedEntry) ? (
                      <div className="world-editor__footer">
                        <button
                          type="button"
                          className="world-btn world-btn--primary"
                          disabled={saving || !dirty}
                          onClick={() => void handleSave()}
                        >
                          {saving ? <IconLoader2 className="world-spin" size={15} aria-hidden="true" /> : <IconCheck size={15} stroke={2} aria-hidden="true" />}
                          保存修改
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="world-editor__empty">
                    <IconWorld size={28} stroke={1.5} aria-hidden="true" />
                    <p>从左侧选择一个条目</p>
                  </div>
                )}
              </section>

              <aside className="world-panel world-preview" aria-label="注入预览">
                <div className="world-preview__head">
                  <h2 className="world-section-title">注入预览</h2>
                  <span className={`world-pill${injectionEnabled ? ' is-on' : ''}`}>
                    <span className="world-pill__dot" aria-hidden="true" />
                    {injectionEnabled ? '注入已开启' : '注入开关关闭'}
                  </span>
                </div>
                {!injectionEnabled ? (
                  <p className="world-preview__note">开启 WORLD_INFO_INJECT 后生成时生效</p>
                ) : null}

                <label className="world-field">
                  <span className="world-field__label">分镜脚本</span>
                  <textarea
                    className="world-textarea"
                    rows={3}
                    placeholder="输入将生成的画面描述"
                    value={shotText}
                    onChange={(event) => setShotText(event.currentTarget.value)}
                  />
                </label>

                {previewError ? <p className="world-editor__error" role="alert">{previewError}</p> : null}

                <div className="world-preview__hits" aria-live="polite">
                  {previewLoading && !preview ? (
                    <span className="world-preview__loading"><IconLoader2 className="world-spin" size={14} aria-hidden="true" />正在计算…</span>
                  ) : null}
                  {preview && preview.hits.length > 0 ? preview.hits.map((hit) => (
                    <span className="world-hit" key={hit.id}>
                      <IconCheck size={12} stroke={2.2} aria-hidden="true" />
                      {hit.name || hit.id}
                      <span className="world-hit__meta">
                        {worldKindLabel(hit.kind)}
                        {hit.hitKey ? ` · 命中「${hit.hitKey}」` : hit.constant ? ' · 常驻' : ''}
                      </span>
                    </span>
                  )) : null}
                  {preview && preview.hits.length === 0 ? <p className="world-preview__empty">脚本未命中任何条目</p> : null}
                </div>

                <div className="world-context-block">
                  <div className="world-context-block__head">
                    <span className="world-field__label">正向上下文</span>
                    <button
                      type="button"
                      className="world-icon-btn world-icon-btn--sm"
                      aria-label="复制正向上下文"
                      title="复制"
                      disabled={!preview?.prompt}
                      onClick={() => { if (preview?.prompt) copyPrompt(preview.prompt) }}
                    >
                      <IconCopy size={14} stroke={1.8} aria-hidden="true" />
                    </button>
                  </div>
                  <pre className="world-context-pre" aria-label="正向上下文">{preview?.prompt ?? ''}</pre>
                </div>

                {preview?.negativePrompt ? (
                  <div className="world-context-block">
                    <span className="world-field__label">负向上下文</span>
                    <pre className="world-context-pre world-context-pre--negative" aria-label="负向上下文">{preview.negativePrompt}</pre>
                  </div>
                ) : null}

                {preview && preview.referenceImages.length > 0 ? (
                  <div className="world-context-block">
                    <span className="world-field__label">参考图（{preview.referenceImages.length}）</span>
                    <div className="world-preview__refs">
                      {preview.referenceImages.map((ref) => (
                        <figure className="world-preview__ref" key={ref.url}>
                          <img src={ref.url} alt={ref.label || '参考图'} loading="lazy" />
                          <figcaption>{ref.label || worldKindLabel(ref.role)}</figcaption>
                        </figure>
                      ))}
                    </div>
                  </div>
                ) : null}

                <section className="world-context" aria-label="项目风格上下文">
                  <div className="world-context__head">
                    <h2 className="world-section-title">项目风格上下文</h2>
                    <button
                      type="button"
                      className="world-link-btn"
                      onClick={() => spaNavigate(buildStudioUrl({ projectId }))}
                    >
                      画布中编辑
                      <IconArrowUpRight size={13} stroke={1.9} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="world-context__row">
                    <span className="world-context__label">锁定风格</span>
                    <span className="world-context__value" title={styleLock?.stylePrompt || undefined}>
                      {styleLock ? (styleLock.styleName || styleLock.styleId) : '未锁定'}
                    </span>
                  </div>
                  {styleLock?.stylePrompt ? (
                    <p className="world-context__sub">{styleLock.stylePrompt}</p>
                  ) : null}
                  <div className="world-context__row">
                    <span className="world-context__label">风格图</span>
                    <span className="world-context__value">{styleImages.length > 0 ? `${styleImages.length} 张` : '未设置'}</span>
                  </div>
                  {styleImages.length > 0 ? (
                    <div className="world-context__thumbs">
                      {styleImages.slice(0, 4).map((url) => (
                        <img key={url} src={url} alt="项目风格图" loading="lazy" />
                      ))}
                    </div>
                  ) : null}
                  <div className="world-context__row">
                    <span className="world-context__label">
                      <IconBook size={13} stroke={1.8} aria-hidden="true" />
                      视觉圣经
                    </span>
                    <span className="world-context__value" title={lookBible?.summary || undefined}>
                      {lookBible ? `${lookBible.name} · 第 ${lookBible.revision} 版` : '未激活'}
                    </span>
                  </div>
                  {lookBible?.summary ? <p className="world-context__sub">{lookBible.summary}</p> : null}
                </section>
              </aside>
            </div>
          )}
        </main>
      </div>

      {createOpen ? (
        <BodyPortal>
          <div className="world-modal" role="dialog" aria-modal="true" aria-label="新建条目">
            <div className="world-modal__backdrop" onClick={() => { if (!creating) setCreateOpen(false) }} />
            <form className="world-modal__panel" onSubmit={(event) => void handleCreate(event)}>
              <div className="world-modal__head">
                <h2>新建条目</h2>
                <button type="button" className="world-icon-btn" aria-label="关闭新建条目" onClick={() => setCreateOpen(false)}>
                  <IconX size={16} stroke={2} aria-hidden="true" />
                </button>
              </div>
              <div className="world-modal__body">
                <div className="world-modal__row">
                  <label className="world-field">
                    <span className="world-field__label">名称</span>
                    <input
                      className="world-input"
                      autoFocus
                      maxLength={200}
                      value={createForm.name}
                      onChange={(event) => updateCreateForm({ name: event.currentTarget.value })}
                    />
                  </label>
                  <label className="world-field">
                    <span className="world-field__label">类型</span>
                    <select
                      className="world-input"
                      value={createForm.kind}
                      onChange={(event) => updateCreateForm({ kind: event.currentTarget.value as WorldInfoEntryKind })}
                    >
                      {WORLD_KIND_OPTIONS.map((option) => (
                        <option key={option.key} value={option.key}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="world-field">
                  <span className="world-field__label">参考图地址</span>
                  <input
                    className="world-input"
                    placeholder="https://…"
                    value={createForm.imageUrl}
                    onChange={(event) => updateCreateForm({ imageUrl: event.currentTarget.value })}
                  />
                </label>
                <label className="world-field">
                  <span className="world-field__label">触发词</span>
                  <input
                    className="world-input"
                    placeholder="用逗号分隔"
                    value={createForm.triggerKeysText}
                    onChange={(event) => updateCreateForm({ triggerKeysText: event.currentTarget.value })}
                  />
                </label>
                <label className="world-field">
                  <span className="world-field__label">正向锁定</span>
                  <textarea
                    className="world-textarea"
                    rows={3}
                    placeholder="命中时注入的锁定描述"
                    value={createForm.lockText}
                    onChange={(event) => updateCreateForm({ lockText: event.currentTarget.value })}
                  />
                </label>
                <label className="world-field">
                  <span className="world-field__label">负向提示</span>
                  <textarea
                    className="world-textarea world-textarea--compact"
                    rows={2}
                    value={createForm.negativeText}
                    onChange={(event) => updateCreateForm({ negativeText: event.currentTarget.value })}
                  />
                </label>
                <button
                  type="button"
                  role="switch"
                  aria-checked={createForm.constant}
                  className={`world-switch${createForm.constant ? ' is-on' : ''}`}
                  onClick={() => setCreateForm((current) => ({ ...current, constant: !current.constant }))}
                >
                  <span className="world-switch__track" aria-hidden="true"><span className="world-switch__thumb" /></span>
                  常驻注入
                </button>
                {createError ? <p className="world-editor__error" role="alert">{createError}</p> : null}
              </div>
              <div className="world-modal__footer">
                <button type="button" className="world-btn" onClick={() => setCreateOpen(false)}>取消</button>
                <button type="submit" className="world-btn world-btn--primary" disabled={creating}>
                  {creating ? <IconLoader2 className="world-spin" size={15} aria-hidden="true" /> : <IconPlus size={15} stroke={2} aria-hidden="true" />}
                  创建
                </button>
              </div>
            </form>
          </div>
        </BodyPortal>
      ) : null}

      {importOpen ? (
        <BodyPortal>
          <div className="world-modal" role="dialog" aria-modal="true" aria-label="从角色库导入">
            <div className="world-modal__backdrop" onClick={() => setImportOpen(false)} />
            <div className="world-modal__panel world-modal__panel--wide">
              <div className="world-modal__head">
                <h2>从角色库导入</h2>
                <button type="button" className="world-icon-btn" aria-label="关闭角色库" onClick={() => setImportOpen(false)}>
                  <IconX size={16} stroke={2} aria-hidden="true" />
                </button>
              </div>
              <div className="world-modal__body">
                <label className="world-search">
                  <IconSearch size={15} stroke={1.8} aria-hidden="true" />
                  <input
                    className="world-search__input"
                    aria-label="搜索角色库"
                    placeholder="搜索角色、服饰或世界观"
                    value={importQuery}
                    onChange={(event) => setImportQuery(event.currentTarget.value)}
                  />
                </label>
                {importError ? <p className="world-editor__error" role="alert">{importError}</p> : null}
                {importLoading ? (
                  <div className="world-modal__state" role="status">
                    <IconLoader2 className="world-spin" size={20} aria-hidden="true" />
                    正在加载角色库…
                  </div>
                ) : importVisible.length === 0 ? (
                  <div className="world-modal__state">角色库暂无匹配角色</div>
                ) : (
                  <div className="world-import-grid">
                    {importVisible.map((character) => {
                      const seed = buildCharacterImportPayload(character)
                      const busy = importingId === character.id
                      return (
                        <button
                          key={character.id}
                          type="button"
                          className="world-import-item"
                          disabled={Boolean(importingId)}
                          onClick={() => void handleImportCharacter(character)}
                        >
                          {seed.imageUrl ? (
                            <img className="world-import-item__thumb" src={seed.imageUrl} alt={seed.name} loading="lazy" />
                          ) : (
                            <span className="world-import-item__thumb world-thumb--placeholder">
                              <IconUsers size={18} stroke={1.8} aria-hidden="true" />
                            </span>
                          )}
                          <span className="world-import-item__body">
                            <span className="world-import-item__name">{seed.name}</span>
                            <span className="world-import-item__desc">{seed.wi.lockText || character.filter_worldview || ''}</span>
                          </span>
                          {busy ? <IconLoader2 className="world-spin" size={16} aria-hidden="true" /> : <IconPlus size={16} stroke={2} aria-hidden="true" />}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </BodyPortal>
      ) : null}
    </div>
  )
}
