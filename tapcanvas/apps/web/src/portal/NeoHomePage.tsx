import React from 'react'
import {
  IconArrowRight,
  IconArrowUp,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconCpu,
  IconDownload,
  IconLayoutGridAdd,
  IconLoader2,
  IconMessageCircle,
  IconMovie,
  IconPhoto,
  IconPlus,
  IconSparkles,
  IconVideo,
  IconX,
} from '@tabler/icons-react'
import type { PublicAssetDto, PublicConversationSessionDto } from '../api/server'
import { useAuth } from '../auth/store'
import { hostedAssetUrl } from '../config/objectStorageAssets'
import { toast } from '../ui/toast'
import { spaNavigate } from '../utils/spaNavigate'
import {
  HOME_CREATION_MODES,
  HOME_IMAGE_ASPECT_RATIOS,
  HOME_QUICK_CHIPS,
  HOME_VIDEO_ASPECT_RATIOS,
  HOME_VIDEO_DURATIONS,
  getHomeModeDefinition,
  type HomeCreationMode,
} from './homeComposerModel'
import { HomeActivity, HomeMedia } from './HomeActivity'
import { useHomepagePreviewSnapshot } from './homepagePreviewSnapshot'
import { buildNeoTvWatchPath } from './neoTvNavigation'
import { loadPortalPublishedVideos } from './portalDataLoader'
import { PortalHeader } from './PortalHeader'
import { usePortalShell } from './PortalShellContext'
import { PortalSidebar } from './PortalSidebar'
import { useHomeComposer } from './useHomeComposer'
import { readPastedReferenceImages } from './useHomeReferences'
import './portal.css'
import './NeoHomePage.css'

const PortalLoginRuntime = React.lazy(() => import('./PortalLoginRuntime'))

const FALLBACK_AMBIENT_CARDS = [
  {
    id: 'ambient-1',
    title: '电影感剧本分镜',
    coverUrl: hostedAssetUrl('static/portal/tc-home-production-1-v2-20260722.webp'),
    href: '/neo-tv',
  },
  {
    id: 'ambient-2',
    title: '角色与世界观设定',
    coverUrl: hostedAssetUrl('static/portal/tc-home-production-2-v2-20260722.webp'),
    href: '/neo-tv',
  },
  {
    id: 'ambient-3',
    title: '多镜头连续分镜',
    coverUrl: hostedAssetUrl('static/portal/tc-home-production-3-v2-20260722.webp'),
    href: '/neo-tv',
  },
  {
    id: 'ambient-4',
    title: '原生音画成片合成',
    coverUrl: hostedAssetUrl('static/portal/tc-home-production-4-v2-20260722.webp'),
    href: '/neo-tv',
  },
] as const

const AMBIENT_CARD_SLOTS = [
  'left-top',
  'left-bottom',
  'right-top',
  'right-bottom',
] as const

const MODE_ICON_MAP: Record<HomeCreationMode, typeof IconMessageCircle> = {
  chat: IconMessageCircle,
  image: IconPhoto,
  video: IconVideo,
  canvas: IconLayoutGridAdd,
}

type AmbientShowcaseCard = Readonly<{
  id: string
  title: string
  coverUrl: string
  href: string
}>

function buildAmbientCards(showcase: readonly PublicAssetDto[]): readonly AmbientShowcaseCard[] {
  const fromShowcase: AmbientShowcaseCard[] = []
  for (const asset of showcase) {
    const coverUrl = asset.thumbnailUrl?.trim() || ''
    if (!coverUrl) continue
    fromShowcase.push({
      id: asset.id,
      title: asset.name || '作品预览',
      coverUrl,
      href: buildNeoTvWatchPath(asset.id),
    })
    if (fromShowcase.length >= 4) break
  }
  return AMBIENT_CARD_SLOTS.map((_, index) => fromShowcase[index] ?? FALLBACK_AMBIENT_CARDS[index])
}

export default function NeoHomePage(): JSX.Element {
  const token = useAuth((state) => state.token)
  const preview = useHomepagePreviewSnapshot()
  const [showcase, setShowcase] = React.useState<PublicAssetDto[]>([])
  const [showcaseLoading, setShowcaseLoading] = React.useState(true)
  const [showcaseError, setShowcaseError] = React.useState('')

  React.useEffect(() => {
    let active = true
    setShowcaseLoading(true)
    setShowcaseError('')
    loadPortalPublishedVideos(token, 8, 'homepage')
      .then((items) => { if (active) setShowcase(items) })
      .catch(() => { if (active) { setShowcase([]); setShowcaseError('作品暂时无法加载') } })
      .finally(() => { if (active) setShowcaseLoading(false) })
    return () => { active = false }
  }, [token])

  return <NeoHomePageSurface showcase={preview?.showcase ?? showcase}
    showcaseLoading={!preview && showcaseLoading} showcaseError={preview ? '' : showcaseError} />
}

export type NeoHomePageSurfaceProps = {
  showcase: PublicAssetDto[]
  showcaseLoading: boolean
  showcaseError: string
  onNavigate?: (href: string) => void
  onRequestLogin?: () => void
  scrollContainerRef?: React.RefObject<HTMLElement | null>
}

export function NeoHomePageSurface(props: NeoHomePageSurfaceProps): JSX.Element {
  const account = useAuth((state) => state.token && state.user?.sub)
  const guestDraft = React.useRef('')
  React.useEffect(() => {
    if (account) guestDraft.current = ''
  }, [account])
  return <HomeWorkspace key={account || 'guest'} {...props} initialPrompt={guestDraft.current}
    onGuestDraftChange={(draft) => { guestDraft.current = draft }} />
}

function HomeWorkspace({
  showcase, onNavigate, onRequestLogin, initialPrompt, onGuestDraftChange,
}: NeoHomePageSurfaceProps & { initialPrompt: string; onGuestDraftChange: (draft: string) => void }): JSX.Element {
  const shell = usePortalShell()
  const fileInput = React.useRef<HTMLInputElement>(null)
  const textarea = React.useRef<HTMLTextAreaElement>(null)
  const thread = React.useRef<HTMLDivElement>(null)
  const composing = React.useRef(false)
  const revealThread = React.useRef(false)
  const [loginOpen, setLoginOpen] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [openingSession, setOpeningSession] = React.useState(false)
  const [failedAmbientIds, setFailedAmbientIds] = React.useState(new Set<string>())
  const [copied, setCopied] = React.useState('')
  const [pendingPrompt, setPendingPrompt] = React.useState('')
  const requestLogin = onRequestLogin ?? (shell.insidePortalShell ? shell.requestLogin : () => setLoginOpen(true))
  const navigate = onNavigate ?? spaNavigate
  const composer = useHomeComposer({ onNavigate, onRequestLogin: requestLogin, initialPrompt, onGuestDraftChange })
  const { attachments } = composer
  const ratios = composer.mode === 'image' ? HOME_IMAGE_ASPECT_RATIOS : HOME_VIDEO_ASPECT_RATIOS
  const canSend = Boolean(composer.prompt.trim()) && !composer.busy && !openingSession && !attachments.uploading && !attachments.failed
  const ambientCards = React.useMemo(() => buildAmbientCards(showcase), [showcase])
  const chatMode = composer.mode === 'chat'
  const visibleMessages = chatMode ? composer.messages : []
  // 对话等待期间消息尚未写入会话流，先就地展示已发送内容与等待态。
  const waiting = chatMode && composer.status === 'submitting'
  const generating = !chatMode && (composer.status === 'submitting' || composer.status === 'polling')

  React.useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [visibleMessages.length, composer.sessionKey, waiting])

  React.useEffect(() => {
    if (!revealThread.current) return
    revealThread.current = false
    thread.current?.scrollIntoView({ block: 'start' })
  }, [visibleMessages.length, composer.sessionKey])

  function send() {
    if (!canSend || composing.current) return
    setPendingPrompt(composer.prompt.trim())
    void composer.submit()
  }

  function selectSession(session: PublicConversationSessionDto | null) {
    composer.selectSession(session)
    revealThread.current = true
    textarea.current?.focus({ preventScroll: true })
  }

  async function copy(id: string, content: string) {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(id)
    } catch {
      toast('复制失败', 'error')
    }
  }

  const activityTab = new URLSearchParams(window.location.search).get('activity') === 'generations' ? 'generations' : 'sessions'

  return (
    <div className={`neo-home${shell.insidePortalShell ? '' : ' neo-home--standalone'}`}>
      {!shell.insidePortalShell && <PortalSidebar active="home" onNavigate={onNavigate} onRequestLogin={requestLogin} />}
      <div className="neo-home__viewport">
        {shell.insidePortalShell && <PortalHeader active="home" onNavigate={onNavigate} onRequestLogin={requestLogin} />}
        <div className="neo-home__scroll">
          <main className="somnia-home-stage">
            <section className="somnia-home-hero" aria-labelledby="somnia-home-title">
              <div className="somnia-ambient-cards" aria-hidden="true">
                {ambientCards.map((card, index) => {
                  const slot = AMBIENT_CARD_SLOTS[index]
                  const imageFailed = failedAmbientIds.has(card.id)
                  return (
                    <button
                      key={`${slot}-${card.id}`}
                      type="button"
                      tabIndex={-1}
                      className={`somnia-ambient-card somnia-ambient-card--${slot}`}
                      title={card.title}
                      onClick={() => navigate(card.href)}
                    >
                      {!imageFailed ? (
                        <img
                          className="somnia-ambient-card__img"
                          src={card.coverUrl}
                          alt=""
                          loading="lazy"
                          onError={() => {
                            setFailedAmbientIds((current) => new Set(current).add(card.id))
                          }}
                        />
                      ) : null}
                    </button>
                  )
                })}
              </div>

              <div className="somnia-home-center">
                <header className="somnia-home-heading">
                  <h1 className="somnia-home-title" id="somnia-home-title">
                    你好，今天想要创作什么？
                  </h1>
                  <p className="somnia-home-subtitle">
                    一句话灵感，开启对话、生图、生视频与无限画布创作
                  </p>
                </header>

                {visibleMessages.length > 0 || waiting ? (
                  <section className="somnia-thread" aria-label="当前会话">
                    <div ref={thread} className="somnia-thread__scroll">
                      {visibleMessages.map((message) => (
                        <article key={message.id} className={`somnia-message somnia-message--${message.role}`}>
                          {message.role === 'assistant' ? (
                            <div className="somnia-message__header">
                              <strong>小 T</strong>
                              {message.content ? (
                                <button className="somnia-icon-button" type="button" aria-label={copied === message.id ? '已复制' : '复制回复'}
                                  onClick={() => void copy(message.id, message.content)}>{copied === message.id ? <IconCheck size={15} /> : <IconCopy size={15} />}</button>
                              ) : null}
                            </div>
                          ) : null}
                          {message.content ? <p>{message.content}</p> : null}
                          <HomeMedia assets={message.assets} />
                        </article>
                      ))}
                      {waiting ? (
                        <>
                          {pendingPrompt ? <article className="somnia-message somnia-message--user"><p>{pendingPrompt}</p></article> : null}
                          <article className="somnia-message somnia-message--pending">
                            <IconLoader2 className="somnia-spin" size={15} stroke={2} />
                            <span>小 T 正在回复…</span>
                          </article>
                        </>
                      ) : null}
                    </div>
                  </section>
                ) : null}

                <div
                  className={`somnia-composer${dragging ? ' is-drag-over' : ''}`}
                  onDragOver={(event) => {
                    if (!event.dataTransfer.types.includes('Files')) return
                    event.preventDefault()
                    setDragging(true)
                  }}
                  onDragLeave={(event) => {
                    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    setDragging(false)
                    if (event.dataTransfer.files.length) void attachments.uploadReferenceFiles(event.dataTransfer.files)
                  }}
                >
                  <div className="somnia-composer__top">
                    <div className="somnia-composer__ref-slot">
                      <input
                        ref={fileInput}
                        type="file"
                        accept="image/*"
                        multiple
                        className="somnia-composer__file-input"
                        onChange={(event) => {
                          if (event.target.files?.length) {
                            composer.setUploadHighlight(false)
                            void attachments.uploadReferenceFiles(event.target.files)
                          }
                          event.target.value = ''
                        }}
                      />
                      <button
                        type="button"
                        className={`somnia-composer__upload-tile${composer.uploadHighlight ? ' is-highlighted' : ''}`}
                        disabled={attachments.uploading}
                        aria-label="添加参考图"
                        title="添加参考图（支持粘贴截图或拖入图片）"
                        onClick={() => fileInput.current?.click()}
                      >
                        {attachments.uploading
                          ? <IconLoader2 className="somnia-spin" size={20} stroke={1.8} />
                          : <IconPlus size={20} stroke={1.8} />}
                      </button>
                    </div>

                    <textarea
                      ref={textarea}
                      className="somnia-composer__textarea"
                      aria-label="创作描述输入框"
                      placeholder={getHomeModeDefinition(composer.mode).placeholder}
                      value={composer.prompt}
                      rows={2}
                      onChange={(event) => composer.setPrompt(event.target.value)}
                      onCompositionStart={() => { composing.current = true }}
                      onCompositionEnd={() => { composing.current = false }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' || event.shiftKey || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
                        event.preventDefault()
                        if (!event.repeat) send()
                      }}
                      onPaste={(event) => {
                        const images = readPastedReferenceImages(event.clipboardData)
                        if (!images.length) return
                        if (!event.clipboardData.getData('text/plain')) event.preventDefault()
                        composer.setUploadHighlight(false)
                        void attachments.uploadReferenceFiles(images)
                      }}
                    />
                  </div>

                  {attachments.references.length > 0 || attachments.notice ? (
                    <div className="somnia-attachments" aria-label="已添加参考图" aria-live="polite">
                      {attachments.references.map((item) => (
                        <div className="somnia-attachment" key={item.id}>
                          <img src={item.preview} alt={item.name} />
                          <div>
                            <strong title={item.name}>{item.name}</strong>
                            <span className={item.error ? 'somnia-error' : undefined}>{item.error ? `上传失败 · ${item.error}` : item.status === 'ready' ? '已上传' : '上传中…'}</span>
                          </div>
                          <button type="button" className="somnia-icon-button" aria-label={`移除参考图 ${item.name}`} disabled={item.status === 'uploading'}
                            onClick={() => attachments.removeReferences([item.id])}><IconX size={15} /></button>
                        </div>
                      ))}
                      {attachments.notice ? <p className="somnia-error">{attachments.notice}</p> : null}
                    </div>
                  ) : null}

                  <div className="somnia-composer__toolbar">
                    <div className="somnia-composer__controls">
                      <div className="somnia-mode-tabs" role="tablist" aria-label="创作模式">
                        {HOME_CREATION_MODES.map((item) => {
                          const ModeIcon = MODE_ICON_MAP[item.key]
                          const selected = composer.mode === item.key
                          return (
                            <button
                              key={item.key}
                              type="button"
                              role="tab"
                              aria-selected={selected}
                              className={`somnia-mode-tab${selected ? ' is-active' : ''}`}
                              onClick={() => composer.setMode(item.key)}
                            >
                              <ModeIcon size={14} stroke={1.8} aria-hidden="true" />
                              <span>{item.label}</span>
                            </button>
                          )
                        })}
                      </div>

                      {composer.mode !== 'canvas' ? (
                        <label className="somnia-select-pill" aria-label="选择模型">
                          <IconCpu className="somnia-select-pill__icon" size={14} stroke={1.8} aria-hidden="true" />
                          <select
                            className="somnia-select-pill__native"
                            aria-label="模型"
                            value={composer.activeModelValue}
                            onChange={(event) => composer.selectModel(event.target.value)}
                          >
                            {composer.modelChoices.map((choice) => (
                              <option key={choice.value} value={choice.value}>
                                {choice.label}
                              </option>
                            ))}
                          </select>
                          <IconChevronDown className="somnia-select-pill__caret" size={13} stroke={1.8} aria-hidden="true" />
                        </label>
                      ) : null}

                      {composer.mode === 'image' || composer.mode === 'video' ? (
                        <label className="somnia-select-pill" aria-label="画幅比例">
                          <select
                            className="somnia-select-pill__native"
                            aria-label="画幅"
                            value={composer.aspectRatio}
                            onChange={(event) => composer.setAspectRatio(event.target.value)}
                          >
                            {ratios.map((ratio) => (
                              <option key={ratio} value={ratio}>{ratio}</option>
                            ))}
                          </select>
                          <IconChevronDown className="somnia-select-pill__caret" size={13} stroke={1.8} aria-hidden="true" />
                        </label>
                      ) : null}

                      {composer.mode === 'video' ? (
                        <label className="somnia-select-pill" aria-label="视频时长">
                          <select
                            className="somnia-select-pill__native"
                            aria-label="时长"
                            value={String(composer.durationSeconds)}
                            onChange={(event) => composer.setDurationSeconds(Number(event.target.value))}
                          >
                            {HOME_VIDEO_DURATIONS.map((seconds) => (
                              <option key={seconds} value={String(seconds)}>{seconds}s</option>
                            ))}
                          </select>
                          <IconChevronDown className="somnia-select-pill__caret" size={13} stroke={1.8} aria-hidden="true" />
                        </label>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      className="somnia-composer__submit"
                      disabled={!canSend}
                      aria-label="发起创作"
                      onClick={send}
                    >
                      {composer.busy
                        ? <IconLoader2 className="somnia-spin" size={18} stroke={2} />
                        : <IconArrowUp size={18} stroke={2.2} />}
                    </button>
                  </div>
                </div>

                {composer.error || composer.recoverablePrompt ? (
                  <div className="somnia-composer-feedback" aria-live="polite">
                    {composer.error ? <p className="somnia-error">{composer.error}</p> : null}
                    {composer.recoverablePrompt ? (
                      <button type="button" className="somnia-text-button" disabled={Boolean(composer.prompt)}
                        onClick={() => { composer.setPrompt(composer.recoverablePrompt); textarea.current?.focus() }}>
                        填回上次失败的描述
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {!visibleMessages.length && !composer.result && !waiting ? (
                  <div className="somnia-quick-chips" aria-label="快捷玩法">
                    {HOME_QUICK_CHIPS.map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        className="somnia-quick-chip"
                        onClick={() => {
                          composer.applyQuickChip(chip)
                          textarea.current?.focus()
                        }}
                      >
                        <IconSparkles size={13} stroke={1.8} aria-hidden="true" />
                        <span>{chip.label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="somnia-entry-cards">
                  <button
                    type="button"
                    className="somnia-entry-card"
                    disabled={composer.creatingCanvas}
                    onClick={() => void composer.createBlankCanvas()}
                  >
                    <span className="somnia-entry-card__badge somnia-entry-card__badge--primary">
                      {composer.creatingCanvas
                        ? <IconLoader2 className="somnia-spin" size={17} stroke={2} />
                        : <IconPlus size={18} stroke={2.2} />}
                    </span>
                    <span className="somnia-entry-card__copy">
                      <span className="somnia-entry-card__title">新建画布创作</span>
                      <span className="somnia-entry-card__sub">节点式无限画布，掌控每一步</span>
                    </span>
                    <IconArrowRight className="somnia-entry-card__arrow" size={16} stroke={1.8} aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    className="somnia-entry-card"
                    onClick={() => navigate('/neo-tv')}
                  >
                    <span className="somnia-entry-card__badge">
                      <IconMovie size={17} stroke={1.8} />
                    </span>
                    <span className="somnia-entry-card__copy">
                      <span className="somnia-entry-card__title">作品广场 / 剧本创作</span>
                      <span className="somnia-entry-card__sub">剧本分镜与作品广场工作流</span>
                    </span>
                    <IconArrowRight className="somnia-entry-card__arrow" size={16} stroke={1.8} aria-hidden="true" />
                  </button>
                </div>

                {generating || composer.result ? (
                  <section className={`somnia-result-card${composer.result ? '' : ' somnia-result-card--pending'}`} aria-live="polite" aria-label="生成结果">
                    <div className="somnia-result-card__header">
                      <span className="somnia-result-card__status">
                        {generating ? <IconLoader2 className="somnia-spin" size={15} stroke={2} /> : null}
                        <span>
                          {generating
                            ? composer.statusMessage
                            : composer.result?.kind === 'image' ? '生图结果' : '视频结果'}
                        </span>
                      </span>

                      <div className="somnia-result-card__actions">
                        {composer.result?.kind === 'image' ? (
                          <button
                            type="button"
                            className="somnia-result-card__action"
                            disabled={composer.busy}
                            onClick={() => {
                              const result = composer.result
                              if (result?.kind === 'image') void composer.openCanvasWithPrompt(result.prompt, result.images)
                            }}
                          >
                            <IconLayoutGridAdd size={13} />
                            <span>转入画布</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="somnia-result-card__action"
                          aria-label="关闭结果面板"
                          onClick={composer.resetResult}
                        >
                          <IconX size={13} />
                        </button>
                      </div>
                    </div>

                    {composer.result?.kind === 'image' ? (
                      <div className="somnia-result-card__media-grid">
                        {composer.result.images.map((url) => (
                          <a key={url} href={url} target="_blank" rel="noreferrer">
                            <img className="somnia-result-card__image" src={url} alt="生成图像" />
                          </a>
                        ))}
                      </div>
                    ) : null}

                    {composer.result?.kind === 'video' ? (
                      <div>
                        <video
                          className="somnia-result-card__video"
                          src={composer.result.videoUrl}
                          poster={composer.result.thumbnailUrl || undefined}
                          controls
                          playsInline
                        />
                        <div className="somnia-result-card__actions" style={{ marginTop: 10 }}>
                          <a
                            className="somnia-result-card__action"
                            href={composer.result.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            download
                          >
                            <IconDownload size={13} />
                            <span>下载视频</span>
                          </a>
                        </div>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                <HomeActivity key={activityTab} authenticated={composer.authenticated} initialTab={activityTab} revision={composer.historyRevision}
                  busy={composer.busy} sessionKey={composer.sessionKey} onSession={selectSession} onLoadingSession={setOpeningSession} onRequestLogin={requestLogin} />
              </div>
            </section>
          </main>
        </div>
      </div>
      {!shell.insidePortalShell && !onRequestLogin && loginOpen &&
        <React.Suspense fallback={null}><PortalLoginRuntime opened={loginOpen} onClose={() => setLoginOpen(false)} /></React.Suspense>}
    </div>
  )
}
