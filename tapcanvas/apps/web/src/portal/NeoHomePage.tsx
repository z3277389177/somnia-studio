import React from 'react'
import {
  IconArrowRight, IconArrowUp, IconCheck, IconChevronDown, IconCopy, IconLayoutGridAdd,
  IconLoader2, IconMessageCircle, IconMovie, IconPhoto, IconPlus, IconVideo, IconX,
} from '@tabler/icons-react'
import type { PublicAssetDto, PublicConversationSessionDto } from '../api/server'
import { useAuth } from '../auth/store'
import { toast } from '../ui/toast'
import { spaNavigate } from '../utils/spaNavigate'
import {
  HOME_CREATION_MODES, HOME_IMAGE_ASPECT_RATIOS, HOME_QUICK_CHIPS, HOME_VIDEO_ASPECT_RATIOS,
  HOME_VIDEO_DURATIONS, getHomeModeDefinition, type HomeCreationMode,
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
const MODE_ICONS: Record<HomeCreationMode, typeof IconMessageCircle> = {
  chat: IconMessageCircle, image: IconPhoto, video: IconVideo, canvas: IconLayoutGridAdd,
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
  showcase, showcaseLoading, showcaseError, onNavigate, onRequestLogin, initialPrompt, onGuestDraftChange,
}: NeoHomePageSurfaceProps & { initialPrompt: string; onGuestDraftChange: (draft: string) => void }): JSX.Element {
  const shell = usePortalShell()
  const fileInput = React.useRef<HTMLInputElement>(null)
  const textarea = React.useRef<HTMLTextAreaElement>(null)
  const composing = React.useRef(false)
  const [loginOpen, setLoginOpen] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [openingSession, setOpeningSession] = React.useState(false)
  const [failedCovers, setFailedCovers] = React.useState(new Set<string>())
  const [copied, setCopied] = React.useState('')
  const requestLogin = onRequestLogin ?? (shell.insidePortalShell ? shell.requestLogin : () => setLoginOpen(true))
  const navigate = onNavigate ?? spaNavigate
  const composer = useHomeComposer({ onNavigate, onRequestLogin: requestLogin, initialPrompt, onGuestDraftChange })
  const { attachments } = composer
  const ratios = composer.mode === 'image' ? HOME_IMAGE_ASPECT_RATIOS : HOME_VIDEO_ASPECT_RATIOS
  const canSend = Boolean(composer.prompt.trim()) && !composer.busy && !openingSession && !attachments.uploading && !attachments.failed
  const covers = showcase.filter((asset) => asset.thumbnailUrl && !failedCovers.has(asset.id)).slice(0, 3)
  const chatMode = composer.mode === 'chat'
  const visibleMessages = chatMode ? composer.messages : []
  const thread = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [visibleMessages.length, composer.sessionKey])

  function send() {
    if (canSend && !composing.current) void composer.submit()
  }

  function selectSession(session: PublicConversationSessionDto | null) {
    composer.selectSession(session)
    textarea.current?.focus()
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
        <PortalHeader active="home" onNavigate={onNavigate} onRequestLogin={requestLogin} />
        <div className="neo-home__scroll">
          <main className="somnia-home-stage">
            <div className="somnia-workspace">
              <section className="somnia-home-main" aria-labelledby="somnia-home-title">
                <header className="somnia-home-heading">
                  <h1 id="somnia-home-title">创作工作台</h1>
                  <p>和小 T 讨论灵感，生成图像与视频，或在画布上继续创作。</p>
                </header>

                <nav className="somnia-mode-tabs" aria-label="创作模式">
                  {HOME_CREATION_MODES.map(({ key, label }) => {
                    const ModeIcon = MODE_ICONS[key]
                    return <button key={key} className="somnia-mode-tab" type="button" aria-pressed={composer.mode === key}
                      onClick={() => composer.setMode(key)}><ModeIcon size={19} />{label}</button>
                  })}
                </nav>

                {visibleMessages.length > 0 && (
                  <section className="somnia-thread" aria-label="当前会话">
                    <div ref={thread} className="somnia-thread__scroll">
                      {visibleMessages.map((message) => (
                        <article key={message.id} className={`somnia-message somnia-message--${message.role}`}>
                          <div className="somnia-message__header">
                            <strong>{message.role === 'user' ? '你' : '小 T'}</strong>
                            {message.role === 'assistant' && message.content && (
                              <button className="somnia-icon-button" type="button" aria-label={copied === message.id ? '已复制' : '复制回复'}
                                onClick={() => void copy(message.id, message.content)}>{copied === message.id ? <IconCheck size={16} /> : <IconCopy size={16} />}</button>
                            )}
                          </div>
                          {message.content && <p>{message.content}</p>}
                          <HomeMedia assets={message.assets} />
                        </article>
                      ))}
                    </div>
                  </section>
                )}

                <div className={`somnia-composer${dragging ? ' is-drag-over' : ''}`}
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
                  }}>
                  <textarea ref={textarea} aria-label="创作描述输入框" placeholder={getHomeModeDefinition(composer.mode).placeholder}
                    value={composer.prompt} rows={4} onChange={(event) => composer.setPrompt(event.target.value)}
                    onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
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
                  {(attachments.references.length > 0 || attachments.notice) && (
                    <div className="somnia-attachments" aria-live="polite">
                      {attachments.references.map((item) => (
                        <div className="somnia-attachment" key={item.id}>
                          <img src={item.preview} alt={item.name} />
                          <div>
                            <strong title={item.name}>{item.name}</strong>
                            <span className={item.error ? 'somnia-error' : ''}>{item.error ? `上传失败 · ${item.error}` : item.status === 'ready' ? '已上传' : '上传中…'}</span>
                          </div>
                          <button type="button" className="somnia-icon-button" aria-label={`移除参考图 ${item.name}`} disabled={item.status === 'uploading'}
                            onClick={() => attachments.removeReferences([item.id])}><IconX size={16} /></button>
                        </div>
                      ))}
                      {attachments.notice && <p className="somnia-error">{attachments.notice}</p>}
                    </div>
                  )}
                  <div className="somnia-composer__toolbar">
                    <div className="somnia-composer__controls">
                      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(event) => {
                        if (event.target.files?.length) {
                          composer.setUploadHighlight(false)
                          void attachments.uploadReferenceFiles(event.target.files)
                        }
                        event.target.value = ''
                      }} />
                      <button type="button" className={`somnia-upload${composer.uploadHighlight ? ' is-highlighted' : ''}`} title="支持粘贴截图或拖入图片"
                        onClick={() => fileInput.current?.click()}><IconPlus size={16} />参考图</button>
                      {composer.mode !== 'canvas' && <label className="somnia-select">
                        <select aria-label="模型" value={composer.activeModelValue} onChange={(event) => composer.selectModel(event.target.value)}>
                          {composer.modelChoices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
                        </select><IconChevronDown size={13} />
                      </label>}
                      {(composer.mode === 'image' || composer.mode === 'video') && <label className="somnia-select">
                        <select aria-label="画幅" value={composer.aspectRatio} onChange={(event) => composer.setAspectRatio(event.target.value)}>
                          {ratios.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
                        </select><IconChevronDown size={13} />
                      </label>}
                      {composer.mode === 'video' && <label className="somnia-select">
                        <select aria-label="时长" value={composer.durationSeconds} onChange={(event) => composer.setDurationSeconds(Number(event.target.value))}>
                          {HOME_VIDEO_DURATIONS.map((seconds) => <option key={seconds} value={seconds}>{seconds}s</option>)}
                        </select><IconChevronDown size={13} />
                      </label>}
                    </div>
                    <button className="somnia-primary somnia-send" type="button" disabled={!canSend} onClick={send} aria-label="发起创作">
                      {composer.busy ? <IconLoader2 className="somnia-spin" size={18} /> : <IconArrowUp size={18} />}
                      <span>发送</span>
                    </button>
                  </div>
                </div>
                <div className="somnia-composer-feedback" aria-live="polite">
                  {composer.statusMessage && <p>{composer.statusMessage}</p>}
                  {composer.error && <p className="somnia-error">{composer.error}</p>}
                  {composer.recoverablePrompt && <button type="button" className="somnia-text-button" disabled={Boolean(composer.prompt)}
                    onClick={() => { composer.setPrompt(composer.recoverablePrompt); textarea.current?.focus() }}>填回上次失败的描述</button>}
                </div>

                {composer.result && <section className="somnia-output" aria-label="生成结果">
                  <div className="somnia-output__heading">
                    <h2>{composer.result.kind === 'image' ? '生成图像' : '生成视频'}</h2>
                    {composer.result.kind === 'image' && <button type="button" className="somnia-text-button" disabled={composer.busy}
                      onClick={() => {
                        const result = composer.result
                        if (result?.kind === 'image') void composer.openCanvasWithPrompt(result.prompt, result.images)
                      }}>转入画布 <IconArrowRight size={15} /></button>}
                    {composer.result.kind === 'video' && <a className="somnia-text-button" href={composer.result.videoUrl} download target="_blank" rel="noreferrer">打开视频 <IconArrowRight size={15} /></a>}
                  </div>
                  <HomeMedia assets={composer.result.kind === 'image'
                    ? composer.result.images.map((url) => ({ type: 'image', url }))
                    : [{ type: 'video', url: composer.result.videoUrl, thumbnailUrl: composer.result.thumbnailUrl }]} />
                </section>}

                {!visibleMessages.length && !composer.result && <div className="somnia-quick-chips" aria-label="创作示例">
                  {HOME_QUICK_CHIPS.map((chip) => <button key={chip.id} type="button" onClick={() => {
                    composer.applyQuickChip(chip)
                    textarea.current?.focus()
                  }}>{chip.label}<IconArrowRight size={14} /></button>)}
                </div>}
              </section>

              <HomeActivity key={activityTab} authenticated={composer.authenticated} initialTab={activityTab} revision={composer.historyRevision}
                busy={composer.busy} sessionKey={composer.sessionKey} onSession={selectSession} onLoadingSession={setOpeningSession} onRequestLogin={requestLogin} />
            </div>

            <div className="somnia-home-links">
              <button className="somnia-feature somnia-feature--canvas" type="button" disabled={composer.busy}
                onClick={() => void composer.createBlankCanvas()}>
                <IconLayoutGridAdd size={23} /><span><strong>新建空白画布</strong><small>用节点组织素材与创作步骤</small></span><IconArrowRight size={19} />
              </button>
              <button className="somnia-feature somnia-feature--works" type="button" onClick={() => navigate('/neo-tv')}>
                <IconMovie size={23} /><span><strong>作品广场</strong><small>浏览公开作品与制作过程</small></span><IconArrowRight size={19} />
              </button>
            </div>

            {(covers.length > 0 || showcaseLoading || showcaseError) && <section className="somnia-showcase" aria-label="公开作品">
              <h2>公开作品</h2>
              {showcaseLoading && <p role="status">正在加载作品…</p>}
              {showcaseError && <p>{showcaseError}</p>}
              <div className="somnia-showcase__grid">
                {covers.map((asset) => <button type="button" key={asset.id} onClick={() => navigate(buildNeoTvWatchPath(asset.id))}>
                  <img src={asset.thumbnailUrl || ''} alt="" loading="lazy" onError={() => setFailedCovers((items) => new Set(items).add(asset.id))} />
                  <span>{asset.name}</span>
                </button>)}
              </div>
            </section>}
          </main>
        </div>
      </div>
      {!shell.insidePortalShell && !onRequestLogin && loginOpen &&
        <React.Suspense fallback={null}><PortalLoginRuntime opened={loginOpen} onClose={() => setLoginOpen(false)} /></React.Suspense>}
    </div>
  )
}
