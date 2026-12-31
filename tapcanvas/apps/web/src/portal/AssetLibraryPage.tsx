import React from 'react'
import {
  IconDownload,
  IconLayoutGridAdd,
  IconLoader2,
  IconMaximize,
  IconMessageCirclePlus,
  IconPalette,
  IconPhoto,
  IconPhotoOff,
  IconPlayerPlay,
  IconRefresh,
  IconSearch,
  IconUserPlus,
  IconX,
} from '@tabler/icons-react'
import { API_BASE, apiFetch, createMaterialAsset, throwApiError, withAuth } from '../api/server'
import { LoginModal } from '../auth/LoginModal'
import { useAuth } from '../auth/store'
import BodyPortal from '../ui/BodyPortal'
import { downloadUrl } from '../utils/download'
import { toast } from '../ui/toast'
import {
  ASSET_LIBRARY_FILTERS,
  assetLibraryTag,
  buildAssetCharacterSavePayload,
  buildAssetStyleSavePayload,
  buildBroughtPrompt,
  buildCanvasPrompt,
  canSaveAssetAsCharacter,
  canSaveAssetAsStyle,
  filterAssetLibraryItems,
  type AssetLibraryFilter,
  type AssetLibraryItem,
} from './assetLibraryModel'
import { startHomeConversation } from './homeSessionsStore'
import { PortalFooter } from './PortalFooter'
import { PortalHeader } from './PortalHeader'
import { useAssetLibrary } from './useAssetLibrary'
import { useMediaSource, useVideoPoster, BROKEN_MEDIA_PLACEHOLDER } from './useMediaSource'
import { useOpenCanvas } from './useOpenCanvas'
import './portal.css'
import './AssetLibraryPage.css'

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date)
}

function captionOf(item: AssetLibraryItem): string {
  return item.prompt || item.title
}

type AssetActions = Readonly<{
  onDownload: () => void
  onBring: () => void
  onCanvas: () => void
  onSaveCharacter: () => void
  onSaveStyle: () => void
}>

function AssetCard({ item, onPreview, actions }: Readonly<{
  item: AssetLibraryItem
  onPreview: () => void
  actions: AssetActions
}>): JSX.Element {
  const video = React.useRef<HTMLVideoElement>(null)
  const isVideo = item.kind === 'video'
  const caption = captionOf(item)
  const poster = useVideoPoster(isVideo ? item.thumbnailUrl : null)
  const image = useMediaSource(item.thumbnailUrl, item.url, BROKEN_MEDIA_PLACEHOLDER)
  return (
    <article className={`asset-card${isVideo ? ' asset-card--video' : ''}`}>
      <button
        type="button"
        className="asset-card__media"
        aria-label={`预览${caption}`}
        onClick={onPreview}
        onMouseEnter={() => { if (isVideo) void video.current?.play().catch(() => undefined) }}
        onMouseLeave={() => {
          if (!isVideo || !video.current) return
          video.current.pause()
          video.current.currentTime = 0
        }}
      >
        {isVideo ? (
          <video
            // 封面失效时重建元素，让 preload 从 none 改为 metadata 后真正开始加载。
            key={poster ? 'poster' : 'first-frame'}
            ref={video}
            src={item.url}
            poster={poster}
            // 有封面就不预先拉取视频，悬停播放时再加载；封面失效时改由视频渲染首帧。
            preload={poster ? 'none' : 'metadata'}
            muted
            loop
            playsInline
          />
        ) : (
          <img src={image.source} alt={caption} loading="lazy" onError={image.onError} />
        )}
        <span className="asset-card__tag">{assetLibraryTag(item)}</span>
        {isVideo ? <IconPlayerPlay className="asset-card__play" size={16} stroke={1.8} aria-hidden="true" /> : null}
      </button>
      <div className="asset-card__body">
        <p className="asset-card__prompt" title={caption}>{caption}</p>
        <div className="asset-card__foot">
          <time className="asset-card__time" dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
          <div className="asset-card__actions">
            <button type="button" className="asset-card__action" aria-label={`${isVideo ? '播放' : '大图预览'}${caption}`} title="预览" onClick={onPreview}>
              <IconMaximize size={15} stroke={1.8} aria-hidden="true" />
            </button>
            <button type="button" className="asset-card__action" aria-label={`下载${caption}`} title="下载" onClick={actions.onDownload}>
              <IconDownload size={15} stroke={1.8} aria-hidden="true" />
            </button>
            <button type="button" className="asset-card__action" aria-label={`带进新对话：${caption}`} title="带进新对话" onClick={actions.onBring}>
              <IconMessageCirclePlus size={15} stroke={1.8} aria-hidden="true" />
            </button>
            <button type="button" className="asset-card__action" aria-label={`转入画布：${caption}`} title="转入画布" onClick={actions.onCanvas}>
              <IconLayoutGridAdd size={15} stroke={1.8} aria-hidden="true" />
            </button>
            {canSaveAssetAsCharacter(item) ? (
              <button type="button" className="asset-card__action" aria-label={`存为角色：${caption}`} title="存为角色" onClick={actions.onSaveCharacter}>
                <IconUserPlus size={15} stroke={1.8} aria-hidden="true" />
              </button>
            ) : null}
            {canSaveAssetAsStyle(item) ? (
              <button type="button" className="asset-card__action" aria-label={`存为风格：${caption}`} title="存为风格" onClick={actions.onSaveStyle}>
                <IconPalette size={15} stroke={1.8} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  )
}

function AssetPreview({ item, onClose, actions }: Readonly<{
  item: AssetLibraryItem
  onClose: () => void
  actions: AssetActions
}>): JSX.Element {
  const caption = captionOf(item)
  const image = useMediaSource(item.url, BROKEN_MEDIA_PLACEHOLDER)

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="asset-preview">
      <div className="asset-preview__backdrop" onClick={onClose} />
      <div className="asset-preview__stage" role="dialog" aria-modal="true" aria-label="素材预览">
        {item.kind === 'video'
          ? <video src={item.url} poster={item.thumbnailUrl || undefined} controls autoPlay playsInline />
          : <img src={image.source} alt={caption} onError={image.onError} />}
      </div>
      <div className="asset-preview__bar">
        <div className="asset-preview__meta">
          <span className="asset-preview__tag">{assetLibraryTag(item)}</span>
          <p className="asset-preview__caption" title={caption}>{caption}</p>
          <time className="asset-preview__time" dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
        </div>
        <div className="asset-preview__actions">
          <button type="button" onClick={actions.onDownload}><IconDownload size={15} stroke={1.9} aria-hidden="true" />下载</button>
          <button type="button" onClick={actions.onBring}><IconMessageCirclePlus size={15} stroke={1.9} aria-hidden="true" />带进新对话</button>
          <button type="button" onClick={actions.onCanvas}><IconLayoutGridAdd size={15} stroke={1.9} aria-hidden="true" />转入画布</button>
          {canSaveAssetAsCharacter(item) ? <button type="button" onClick={actions.onSaveCharacter}><IconUserPlus size={15} stroke={1.9} aria-hidden="true" />存为角色</button> : null}
          {canSaveAssetAsStyle(item) ? <button type="button" onClick={actions.onSaveStyle}><IconPalette size={15} stroke={1.9} aria-hidden="true" />存为风格</button> : null}
        </div>
      </div>
      <button type="button" className="asset-preview__close" aria-label="关闭预览" autoFocus onClick={onClose}>
        <IconX size={18} stroke={1.9} aria-hidden="true" />
      </button>
    </div>
  )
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

// 我的资产库：当前用户上传的参考图与生成的图片 / 视频，统一筛选、预览并带进对话或画布。
export default function AssetLibraryPage(): JSX.Element {
  const token = useAuth((state) => state.token)
  const desktopBarSafeArea = useDesktopBarSafeArea()
  const [filter, setFilter] = React.useState<AssetLibraryFilter>('all')
  const [keyword, setKeyword] = React.useState('')
  const [preview, setPreview] = React.useState<AssetLibraryItem | null>(null)
  const [loginOpen, setLoginOpen] = React.useState(false)
  const [savingKey, setSavingKey] = React.useState('')
  const library = useAssetLibrary(Boolean(token))
  const { openCanvas } = useOpenCanvas({ onRequestLogin: () => setLoginOpen(true) })
  const visible = React.useMemo(
    () => filterAssetLibraryItems(library.items, filter, keyword),
    [library.items, filter, keyword],
  )
  const requestLogin = React.useCallback((): void => setLoginOpen(true), [])

  const saveAsCharacter = React.useCallback(async (item: AssetLibraryItem): Promise<void> => {
    if (!canSaveAssetAsCharacter(item)) return
    if (!token) {
      setLoginOpen(true)
      return
    }
    const key = `${item.id}:character`
    if (savingKey) return
    setSavingKey(key)
    const payload = buildAssetCharacterSavePayload(item)
    try {
      const response = await apiFetch(`${API_BASE}/assets/character-library/characters`, withAuth({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }))
      if (!response.ok) await throwApiError(response, '存为角色失败')
      toast(`已存为角色「${payload.name}」`, 'success')
    } catch (reason: unknown) {
      toast(reason instanceof Error ? reason.message : '存为角色失败', 'error')
    } finally {
      setSavingKey('')
    }
  }, [savingKey, token])

  const saveAsStyle = React.useCallback(async (item: AssetLibraryItem): Promise<void> => {
    if (!canSaveAssetAsStyle(item)) return
    if (!token) {
      setLoginOpen(true)
      return
    }
    const key = `${item.id}:style`
    if (savingKey) return
    setSavingKey(key)
    const payload = buildAssetStyleSavePayload(item)
    try {
      await createMaterialAsset(payload)
      toast(`已存为风格「${payload.name}」`, 'success')
    } catch (reason: unknown) {
      toast(reason instanceof Error ? reason.message : '存为风格失败', 'error')
    } finally {
      setSavingKey('')
    }
  }, [savingKey, token])

  const actionsFor = (item: AssetLibraryItem): AssetActions => ({
    onDownload: () => {
      void downloadUrl({ url: item.url }).catch((reason: unknown) => {
        toast(reason instanceof Error ? reason.message : '下载失败', 'error')
      })
    },
    onBring: () => startHomeConversation({
      prompt: buildBroughtPrompt(item),
      referenceUrls: item.kind === 'image' ? [item.url] : [],
    }),
    onCanvas: () => {
      void openCanvas(buildCanvasPrompt(item), item.kind === 'image' ? [item.url] : [], { name: captionOf(item) })
    },
    onSaveCharacter: () => { void saveAsCharacter(item) },
    onSaveStyle: () => { void saveAsStyle(item) },
  })

  const filtered = Boolean(keyword.trim()) || filter !== 'all'

  return (
    <div className="asset-library-page">
      <PortalHeader active="assets" onRequestLogin={requestLogin} />
      <div className="tc-portal-scroll-area">
        <main className="asset-library">
          <header className="asset-library__bar" style={desktopBarSafeArea ? { paddingRight: 280 } : undefined}>
            <h1 className="asset-library__title">我的资产库</h1>
            {token ? (
              <>
                <div className="asset-library__tabs" role="tablist" aria-label="资产分类">
                  {ASSET_LIBRARY_FILTERS.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      role="tab"
                      aria-selected={filter === entry.key}
                      className={`asset-library__tab${filter === entry.key ? ' is-active' : ''}`}
                      onClick={() => setFilter(entry.key)}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                <label className="asset-library__search">
                  <IconSearch size={15} stroke={1.8} aria-hidden="true" />
                  <input
                    className="asset-library__search-input"
                    aria-label="搜索资产"
                    placeholder="搜索提示词"
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                  />
                  {keyword ? (
                    <button type="button" className="asset-library__search-clear" aria-label="清空搜索" onClick={() => setKeyword('')}>
                      <IconX size={13} stroke={2} aria-hidden="true" />
                    </button>
                  ) : null}
                </label>
                <button
                  type="button"
                  className="asset-library__refresh"
                  aria-label="刷新"
                  title="刷新"
                  disabled={library.loading}
                  onClick={library.reload}
                >
                  {library.loading ? <IconLoader2 className="asset-library__spinner" size={16} stroke={1.9} /> : <IconRefresh size={16} stroke={1.9} />}
                </button>
              </>
            ) : null}
          </header>

          {!token ? (
            <div className="asset-library__state">
              <IconPhoto size={30} stroke={1.5} aria-hidden="true" />
              <p>登录后查看你的图片与视频</p>
              <button type="button" className="asset-library__state-action" onClick={requestLogin}>登录</button>
            </div>
          ) : library.error && !library.items.length ? (
            <div className="asset-library__state" role="alert">
              <p>{library.error}</p>
              <button type="button" className="asset-library__state-action" onClick={library.reload}>重试</button>
            </div>
          ) : (
            <>
              <div className="asset-library__grid">
                {visible.map((item) => (
                  <AssetCard
                    key={item.id}
                    item={item}
                    actions={actionsFor(item)}
                    onPreview={() => setPreview(item)}
                  />
                ))}
              </div>
              {library.loading && !library.items.length ? (
                <p className="asset-library__note" role="status">正在加载…</p>
              ) : null}
              {!library.loading && !visible.length ? (
                <div className="asset-library__state">
                  <IconPhotoOff size={30} stroke={1.5} aria-hidden="true" />
                  <p>{filtered ? '没有匹配的素材' : '还没有图片或视频'}</p>
                  {filtered ? (
                    <button type="button" className="asset-library__state-action" onClick={() => { setKeyword(''); setFilter('all') }}>
                      查看全部
                    </button>
                  ) : (
                    <button type="button" className="asset-library__state-action" onClick={() => startHomeConversation()}>
                      去创作对话
                    </button>
                  )}
                </div>
              ) : null}
              {library.error && library.items.length ? (
                <p className="asset-library__note is-error" role="alert">{library.error}</p>
              ) : null}
              {library.hasMore ? (
                <button type="button" className="asset-library__more" disabled={library.loadingMore} onClick={() => void library.loadMore()}>
                  {library.loadingMore ? '加载中…' : '加载更多'}
                </button>
              ) : null}
            </>
          )}
        </main>
        <PortalFooter />
      </div>
      <LoginModal opened={loginOpen} onClose={() => setLoginOpen(false)} />
      {preview ? (
        // 挂到 body 上，遮罩才能盖住左侧栏，而不是被限制在路由容器的层叠上下文里。
        <BodyPortal>
          <AssetPreview item={preview} actions={actionsFor(preview)} onClose={() => setPreview(null)} />
        </BodyPortal>
      ) : null}
    </div>
  )
}
