import React from 'react'
import {
  IconAlertCircle,
  IconArrowRight,
  IconArrowUp,
  IconCheck,
  IconChevronDown,
  IconCpu,
  IconLayoutGridAdd,
  IconLoader2,
  IconMessageCircle,
  IconPhoto,
  IconPlus,
  IconSparkles,
  IconVideo,
  IconX,
} from '@tabler/icons-react'
import type { CarouselSlide, PublicAssetDto, ShowcaseSlotContent } from '../api/server'
import { useAuth } from '../auth/store'
import { buildStudioUrl } from '../utils/appRoutes'
import { spaNavigate } from '../utils/spaNavigate'
import {
  HOME_CREATION_MODES,
  HOME_FILM_WORKFLOW_SKILL,
  HOME_IMAGE_ASPECT_RATIOS,
  HOME_LITERATURE_SEED_PROMPT,
  HOME_QUICK_CHIPS,
  HOME_SHOWCASE_LIMIT,
  HOME_VIDEO_ASPECT_RATIOS,
  buildHomeOneLineFilmCommand,
  buildHomeShowcaseCards,
  getHomeModeDefinition,
  type HomeCreationMode,
} from './homeComposerModel'
import { buildConversationCanvasPrompt, homeSessionTitle, type HomeTurn } from './homeConversation'
import { HomeFilmLauncher, type HomeFilmLaunchPlan } from './HomeFilmLauncher'
import { HomeRecentCanvasBand } from './HomeRecentCanvasBand'
import { HomeShowcaseBand } from './HomeShowcaseBand'
import { HomeStatusHeader, useHomeInboxCounts } from './HomeStatusHeader'
import { HomeThread } from './HomeThread'
import { useHomepagePreviewSnapshot } from './homepagePreviewSnapshot'
import { useHomeSessionsStore } from './homeSessionsStore'
import { markOnboardingStep } from './onboardingProgress'
import { buildNeoTvWatchPath } from './neoTvNavigation'
import { loadHomeShowcase, loadPortalCarouselSlides, loadPortalPublishedVideos } from './portalDataLoader'
import { PortalHeader } from './PortalHeader'
import { usePortalShell } from './PortalShellContext'
import { PortalSidebar } from './PortalSidebar'
import { useHomeComposer } from './useHomeComposer'
import { readPastedReferenceImages } from './useHomeReferences'
import { useOpenCanvas } from './useOpenCanvas'
import { useProjectLibrary } from './useProjectLibrary'
import './portal.css'
import './NeoHomePage.css'

const PortalLoginRuntime = React.lazy(() => import('./PortalLoginRuntime'))
const HomeMantineSurface = React.lazy(() => import('./homeMantineSurface'))

const THEME_ASSET_BASE = `${import.meta.env.BASE_URL}theme-assets/`

// 首页四角氛围图的兜底顺序与竖裁定位来自 public/theme-assets/manifest.json 的 homeFallback。
const FALLBACK_AMBIENT_CARDS = [
  {
    id: 'ambient-silver-tide',
    title: '银环海岸',
    coverUrl: `${THEME_ASSET_BASE}ambient-silver-tide.webp`,
    href: '/neo-tv',
    objectPosition: '97% 50%',
  },
  {
    id: 'ambient-character',
    title: '角色与世界观设定',
    coverUrl: `${THEME_ASSET_BASE}skill-character.webp`,
    href: '/neo-tv',
    objectPosition: '50% 20%',
  },
  {
    id: 'ambient-cloud-ridge',
    title: '云海山脊',
    coverUrl: `${THEME_ASSET_BASE}ambient-cloud-ridge.webp`,
    href: '/neo-tv',
    objectPosition: '88% 50%',
  },
  {
    id: 'ambient-lightwell',
    title: '光井阶梯',
    coverUrl: `${THEME_ASSET_BASE}ambient-lightwell.webp`,
    href: '/neo-tv',
    objectPosition: '10% 50%',
  },
] as const

const HOME_ENTRY_COVERS = {
  canvas: `${THEME_ASSET_BASE}empty-storyboard-guide.webp`,
  film: `${THEME_ASSET_BASE}skill-storyboard.webp`,
  literature: `${THEME_ASSET_BASE}empty-novel-to-film.webp`,
} as const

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
  objectPosition?: string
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
  const [showcaseSlot, setShowcaseSlot] = React.useState<ShowcaseSlotContent | null>(null)
  const [slides, setSlides] = React.useState<CarouselSlide[]>([])
  const [extrasLoading, setExtrasLoading] = React.useState(true)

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

  // 精选横滑的补充来源：门面「首页精选成片」位与首页轮播；任一失败只影响自身，不阻塞首页。
  React.useEffect(() => {
    let active = true
    setExtrasLoading(true)
    void Promise.all([
      loadHomeShowcase().catch(() => null),
      loadPortalCarouselSlides().catch(() => [] as CarouselSlide[]),
    ]).then(([slot, carouselSlides]) => {
      if (!active) return
      setShowcaseSlot(slot)
      setSlides(carouselSlides)
      setExtrasLoading(false)
    })
    return () => { active = false }
  }, [])

  return <NeoHomePageSurface showcase={preview?.showcase ?? showcase}
    showcaseLoading={!preview && showcaseLoading} showcaseError={preview ? '' : showcaseError}
    showcaseSlot={preview ? null : showcaseSlot} slides={slides} extrasLoading={extrasLoading} />
}

export type NeoHomePageSurfaceProps = {
  showcase: PublicAssetDto[]
  showcaseLoading: boolean
  showcaseError: string
  showcaseSlot?: ShowcaseSlotContent | null
  slides?: readonly CarouselSlide[]
  extrasLoading?: boolean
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
  showcase, showcaseLoading, showcaseSlot, slides, extrasLoading, onNavigate, onRequestLogin, initialPrompt, onGuestDraftChange,
}: NeoHomePageSurfaceProps & { initialPrompt: string; onGuestDraftChange: (draft: string) => void }): JSX.Element {
  const shell = usePortalShell()
  const token = useAuth((state) => state.token)
  const fileInput = React.useRef<HTMLInputElement>(null)
  const textarea = React.useRef<HTMLTextAreaElement>(null)
  const scroller = React.useRef<HTMLDivElement>(null)
  const composerBox = React.useRef<HTMLDivElement>(null)
  // 空态与对话态切换时，输入框从原位置平滑移动到新位置。
  const composerRect = React.useRef<DOMRect | null>(null)
  const stickToBottom = React.useRef(true)
  const lastView = React.useRef({ count: 0, key: '' })
  const composing = React.useRef(false)
  const [loginOpen, setLoginOpen] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [failedAmbientIds, setFailedAmbientIds] = React.useState(new Set<string>())
  const [filmOpen, setFilmOpen] = React.useState(false)
  const requestLogin = onRequestLogin ?? (shell.insidePortalShell ? shell.requestLogin : () => setLoginOpen(true))
  const navigate = onNavigate ?? spaNavigate
  const composer = useHomeComposer({ onNavigate, onRequestLogin: requestLogin, initialPrompt, onGuestDraftChange })
  const { creating: creatingCanvas, openCanvas, openProject } = useOpenCanvas({ onNavigate, onRequestLogin: requestLogin })
  const { attachments } = composer
  const ratios = composer.mode === 'image' ? HOME_IMAGE_ASPECT_RATIOS : HOME_VIDEO_ASPECT_RATIOS
  const canSend = Boolean(composer.prompt.trim()) && !composer.restoring && !attachments.uploading && !attachments.failed
  const ambientCards = React.useMemo(() => buildAmbientCards(showcase), [showcase])
  const conversation = composer.turns.length > 0 || composer.restoring
  // 登录后的空态是工作台：状态总览 + 最近画布 + 精选横滑只出现在空态下方，对话态仍是沉浸阅读。
  const workbench = composer.authenticated && !conversation
  const projectLibrary = useProjectLibrary(token, 24)
  const inbox = useHomeInboxCounts(workbench)
  const showcaseCards = React.useMemo(
    () => buildHomeShowcaseCards({ slot: showcaseSlot ?? null, published: showcase, slides: slides ?? [] }),
    [showcase, showcaseSlot, slides],
  )
  // 会话刚发出第一条消息、侧栏列表还没刷新时，先用首条用户消息当标题。
  const listedSession = useHomeSessionsStore((state) => state.items.find((item) => item.sessionKey === composer.sessionKey))
  const conversationTitle = listedSession
    ? homeSessionTitle(listedSession)
    : composer.turns.find((turn) => turn.user.content.trim())?.user.content.trim() || '新对话'
  const failedReference = attachments.references.find((item) => item.status === 'failed')

  // 启航进度：已有画布、打开过对话、出过图都算完成，回访用户不会从 0 开始。
  const projectCount = projectLibrary.projects.length
  const turns = composer.turns
  React.useEffect(() => {
    if (projectCount) markOnboardingStep('create-canvas')
  }, [projectCount])
  React.useEffect(() => {
    if (!turns.length) return
    markOnboardingStep('first-chat')
    if (turns.some((turn) => turn.assistant.assets.some((asset) => asset.type === 'image'))) {
      markOnboardingStep('generate-image')
    }
  }, [turns])

  async function uploadReferences(files: FileList | readonly File[]): Promise<void> {
    await attachments.uploadReferenceFiles(files)
    if (attachments.getCurrent().some((item) => item.status === 'ready')) markOnboardingStep('upload-asset')
  }

  // 新消息或切换会话时滚到最新；用户上翻阅读时只有仍在底部附近才跟随。
  React.useEffect(() => {
    const node = scroller.current
    if (!node || !conversation) return
    const view = { count: composer.turns.length, key: composer.sessionKey ?? '' }
    const changed = view.count !== lastView.current.count || view.key !== lastView.current.key
    lastView.current = view
    if (changed || stickToBottom.current) node.scrollTop = node.scrollHeight
    stickToBottom.current = true
  }, [composer.turns, composer.sessionKey, conversation])

  // 媒体加载撑高内容后保持在底部；浏览器在尺寸回调之后才更新可滚动范围，所以延后一帧再滚。
  React.useEffect(() => {
    const node = scroller.current
    const content = node?.firstElementChild
    if (!node || !content || !conversation) return
    const observer = new ResizeObserver(() => {
      if (!stickToBottom.current) return
      window.requestAnimationFrame(() => { node.scrollTop = node.scrollHeight })
    })
    observer.observe(content)
    return () => observer.disconnect()
  }, [conversation])

  React.useLayoutEffect(() => {
    const node = composerBox.current
    const previous = composerRect.current
    if (!node || !previous || !node.animate) return
    const next = node.getBoundingClientRect()
    if (!next.width || !next.height) return
    node.animate(
      [
        {
          transform: `translate(${previous.left - next.left}px, ${previous.top - next.top}px) scale(${previous.width / next.width}, ${previous.height / next.height})`,
          transformOrigin: 'top left',
        },
        { transform: 'none', transformOrigin: 'top left' },
      ],
      { duration: 340, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    )
  }, [conversation])

  // 每次界面更新后记下输入框的位置。切换可以来自侧栏（打开、新建、删除当前会话），
  // 统一在这里记录才能保证上面的位移动画总拿得到切换前的位置。
  React.useLayoutEffect(() => {
    composerRect.current = composerBox.current?.getBoundingClientRect() ?? null
  })

  function focusComposer(): void {
    textarea.current?.focus({ preventScroll: true })
  }

  // 从对话态回到空态（侧栏新建对话、删除当前会话）后，光标直接落回输入框。
  const wasConversation = React.useRef(conversation)
  React.useEffect(() => {
    if (wasConversation.current && !conversation) focusComposer()
    wasConversation.current = conversation
  }, [conversation])

  function send() {
    if (!canSend || composing.current) return
    void composer.submit()
  }

  function editTurn(turnId: string) {
    composer.editTurn(turnId)
    focusComposer()
  }

  function quoteTurn(turnId: string) {
    const turn = composer.turns.find((item) => item.id === turnId)
    if (!turn?.assistant.content) return
    const text = turn.assistant.content.trim()
    const excerpt = text.length > 160 ? `${text.slice(0, 160).trimEnd()}…` : text
    const quote = excerpt.split('\n').map((line) => `> ${line}`).join('\n')
    composer.setPrompt(`${quote}\n\n${composer.prompt}`)
    focusComposer()
  }

  function openTurnInCanvas(turn: HomeTurn) {
    const images = turn.assistant.assets.filter((asset) => asset.type === 'image').map((asset) => asset.url)
    const video = turn.assistant.assets.find((asset) => asset.type === 'video')
    // 图片可以直接作为参考图交给画布 Agent；视频只在请求里给出地址。画布以这一轮的提示词命名。
    const prompt = video && !images.length ? `${turn.request.prompt}\n\n生成视频：${video.url}` : turn.request.prompt
    void composer.openCanvas(prompt, images, { name: turn.request.prompt })
  }

  function openConversationInCanvas() {
    void composer.openCanvas(buildConversationCanvasPrompt(composer.turns), [], { name: conversationTitle })
  }

  // 一键成片：一句话新建画布并自动发起成片；其余来源直接落到对应画布的一键成片工作台 / 小说上传目录。
  function launchFilm(plan: HomeFilmLaunchPlan): void {
    setFilmOpen(false)
    if (plan.source === 'idea') {
      void openCanvas(buildHomeOneLineFilmCommand(plan.idea, plan.aspectRatio), [], {
        name: plan.idea,
        requiredSkills: [HOME_FILM_WORKFLOW_SKILL],
      })
      return
    }
    if (plan.source === 'novel') {
      if (plan.projectId) openProject(plan.projectId, { panel: 'asset-catalog' })
      else void openCanvas('', [], { name: '小说按章成片', panel: 'asset-catalog' })
      return
    }
    openProject(plan.projectId, { panel: 'one-click-film', ...(plan.source === 'chapter' ? { chapterId: plan.chapterId } : {}) })
  }

  // 「影游互动·文学创作」：切到进画布模式并带入文学创作意图，输入框有内容时不覆盖。
  function startLiterature() {
    composer.setMode('canvas')
    if (!composer.prompt.trim()) composer.setPrompt(HOME_LITERATURE_SEED_PROMPT)
    focusComposer()
  }

  return (
    <div className={`neo-home${shell.insidePortalShell ? '' : ' neo-home--standalone'}${conversation ? ' is-conversation' : ''}${workbench ? ' is-workbench' : ''}`}>
      {!shell.insidePortalShell && <PortalSidebar active="home" onNavigate={onNavigate} onRequestLogin={requestLogin} />}
      <div className="neo-home__viewport">
        {shell.insidePortalShell && <PortalHeader active="home" onNavigate={onNavigate} onRequestLogin={requestLogin} />}

        {workbench ? (
          <HomeStatusHeader
            projectCount={projectLibrary.error || projectLibrary.loading ? null : projectCount}
            generatingCount={inbox.counts?.generating ?? null}
            pendingCount={inbox.counts?.pending ?? null}
          />
        ) : null}

        {composer.authenticated && conversation ? (
          <div className="somnia-topbar">
            <span className="somnia-topbar__title" title={conversationTitle}>{conversationTitle}</span>
            <button className="somnia-topbar__button" type="button" disabled={composer.busy} onClick={openConversationInCanvas}>
              <IconLayoutGridAdd size={15} stroke={1.9} aria-hidden="true" />
              <span>转入画布</span>
            </button>
          </div>
        ) : null}

        <div
          className="somnia-flow" ref={scroller}
          onScroll={(event) => {
            const node = event.currentTarget
            stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 64
          }}
        >
          {conversation ? (
            <HomeThread
              turns={composer.turns} loading={composer.restoring} busy={composer.busy || composer.restoring}
              onRetry={(turnId) => void composer.retryTurn(turnId)}
              onEdit={editTurn}
              onQuote={quoteTurn}
              onOpenInCanvas={openTurnInCanvas}
              onCancelTurn={(turnId) => composer.cancelTurn(turnId)}
            />
          ) : (
            <div className="somnia-hero">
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
                          style={card.objectPosition ? { objectPosition: card.objectPosition } : undefined}
                          onError={() => {
                            setFailedAmbientIds((current) => new Set(current).add(card.id))
                          }}
                        />
                      ) : null}
                    </button>
                  )
                })}
              </div>
              <header className="somnia-home-heading">
                <h1 className="somnia-home-title" id="somnia-home-title">你好，今天想要<em>创作</em>什么？</h1>
              </header>
            </div>
          )}
        </div>

        <div className="somnia-dock">
          <div
            ref={composerBox}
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
              if (event.dataTransfer.files.length) void uploadReferences(event.dataTransfer.files)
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
                      void uploadReferences(event.target.files)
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
                  void uploadReferences(images)
                }}
              />
            </div>

            {attachments.references.length ? (
              <div className="somnia-composer__refs" aria-label="已添加参考图">
                {attachments.references.map((item) => (
                  <div
                    key={item.id}
                    className={`somnia-ref${item.status === 'uploading' ? ' is-uploading' : item.status === 'failed' ? ' is-failed' : ''}`}
                    title={item.error ? `${item.name} · ${item.error}` : item.name}
                  >
                    <img className="somnia-ref__thumb" src={item.preview} alt={item.name} />
                    <span
                      className={`somnia-ref__state somnia-ref__state--${item.status}`}
                      role="status" aria-label={item.error ? '上传失败' : item.status === 'ready' ? '已就绪' : '上传中'}
                    >
                      {item.status === 'uploading' ? <IconLoader2 className="somnia-spin" size={13} stroke={2.2} />
                        : item.status === 'failed' ? <IconAlertCircle size={13} stroke={2.2} />
                          : <IconCheck size={13} stroke={2.6} />}
                    </span>
                    <button
                      type="button" className="somnia-ref__remove" aria-label={`移除参考图 ${item.name}`}
                      disabled={item.status === 'uploading'} onClick={() => attachments.removeReferences([item.id])}
                    >
                      <IconX size={13} stroke={2.4} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}

            {failedReference?.error ? (
              <p className="somnia-composer__notice somnia-error" role="alert">参考图上传失败（{failedReference.error}），请移除后重新添加</p>
            ) : attachments.notice ? (
              <p className="somnia-composer__notice">{attachments.notice}</p>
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
                      {composer.videoDurationOptions.map((seconds) => (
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
        </div>

        {!conversation ? (
          <div className="somnia-tail">
            <div className="somnia-quick-chips" aria-label="快捷玩法">
              {HOME_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className="somnia-quick-chip"
                  onClick={() => {
                    composer.applyQuickChip(chip)
                    focusComposer()
                  }}
                >
                  <IconSparkles size={13} stroke={1.8} aria-hidden="true" />
                  <span>{chip.label}</span>
                </button>
              ))}
            </div>

            <div className="somnia-entry-cards">
              <button
                type="button"
                className="somnia-entry-card"
                disabled={composer.busy || creatingCanvas}
                onClick={() => void composer.openCanvas('')}
              >
                <span className="somnia-entry-card__cover">
                  <img src={HOME_ENTRY_COVERS.canvas} alt="" loading="lazy" />
                </span>
                <span className="somnia-entry-card__copy">
                  <span className="somnia-entry-card__title">自由画布工作流</span>
                </span>
                <span className="somnia-entry-card__badge somnia-entry-card__badge--primary">
                  {composer.busy
                    ? <IconLoader2 className="somnia-spin" size={16} stroke={2} />
                    : <IconPlus size={16} stroke={2.2} />}
                </span>
              </button>

              {composer.authenticated ? (
                <button
                  type="button"
                  className="somnia-entry-card"
                  onClick={() => setFilmOpen(true)}
                >
                  <span className="somnia-entry-card__cover">
                    <img src={HOME_ENTRY_COVERS.film} alt="" loading="lazy" />
                  </span>
                  <span className="somnia-entry-card__copy">
                    <span className="somnia-entry-card__title">一键成片</span>
                  </span>
                  <span className="somnia-entry-card__badge"><IconSparkles size={15} stroke={1.8} /></span>
                </button>
              ) : null}

              <button
                type="button"
                className="somnia-entry-card"
                onClick={startLiterature}
              >
                <span className="somnia-entry-card__cover">
                  <img src={HOME_ENTRY_COVERS.literature} alt="" loading="lazy" />
                </span>
                <span className="somnia-entry-card__copy">
                  <span className="somnia-entry-card__title">影游互动·文学创作</span>
                </span>
                <IconArrowRight className="somnia-entry-card__arrow" size={16} stroke={1.8} aria-hidden="true" />
              </button>
            </div>

            {workbench ? (
              <>
                <React.Suspense fallback={null}>
                  <HomeMantineSurface>
                    <HomeRecentCanvasBand
                      library={projectLibrary}
                      creatingProject={creatingCanvas}
                      onCreateProject={() => void composer.openCanvas('')}
                      onOpenProject={(projectId) => openProject(projectId)}
                      onViewAll={() => navigate('/canvas')}
                    />
                  </HomeMantineSurface>
                </React.Suspense>
                <HomeShowcaseBand
                  cards={showcaseCards}
                  loading={Boolean(extrasLoading) || showcaseLoading}
                  onNavigate={navigate}
                  onViewAll={() => navigate('/neo-tv')}
                />
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {filmOpen ? (
        <React.Suspense fallback={null}>
          <HomeMantineSurface>
            <HomeFilmLauncher
              opened
              initialIdea={composer.prompt}
              projects={projectLibrary.projects}
              busy={creatingCanvas}
              onClose={() => setFilmOpen(false)}
              onLaunch={launchFilm}
            />
          </HomeMantineSurface>
        </React.Suspense>
      ) : null}

      {!shell.insidePortalShell && !onRequestLogin && loginOpen &&
        <React.Suspense fallback={null}><PortalLoginRuntime opened={loginOpen} onClose={() => setLoginOpen(false)} /></React.Suspense>}
    </div>
  )
}
