// 游客轻量官网：未登录访问 `/` 时展示，登录后由 RouteEntrypoint 进入 `/home` 工作台。
import React from 'react'
import ReactDOM from 'react-dom'
import {
  IconArrowRight,
  IconArrowUpRight,
  IconCoins,
  IconCrown,
  IconMessageCircle,
  IconMovie,
  IconPhoto,
  IconPlayerPlay,
  IconVideo,
  IconX,
} from '@tabler/icons-react'
import type { LoginView } from '../auth/LoginOverlay'
import { getAuthProviders } from '../api/server'
import type { SitePlans } from '../billing/billingApi'
import { fetchSitePlans } from '../billing/billingApi'
import { cycleLabel, formatCredits, formatPriceFen } from '../billing/presentation'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import { openPricing, spaNavigate } from '../utils/spaNavigate'
import {
  LANDING_FEATURES,
  LANDING_STRENGTHS,
  buildLandingShowcase,
  fetchLandingOfficialShowcase,
  pickLandingPlanSummary,
  type LandingFeatureKey,
  type LandingShowcaseItem,
} from './landingPageModel'
import { loadPortalPublishedVideos } from './portalDataLoader'
import './LandingPage.css'

const PortalLoginRuntime = React.lazy(() => import('./PortalLoginRuntime'))

const ASSET_BASE = `${import.meta.env.BASE_URL}`

const NAV_LINKS = [
  { id: 'features', label: '核心能力' },
  { id: 'showcase', label: '精选成片' },
  { id: 'pricing', label: '计费方式' },
] as const

const FEATURE_ICONS: Record<LandingFeatureKey, typeof IconMessageCircle> = {
  chat: IconMessageCircle,
  image: IconPhoto,
  video: IconVideo,
  film: IconMovie,
}

const PREVIEW_ROTATE_MS = 5200

export default function LandingPage(): JSX.Element {
  const [authView, setAuthView] = React.useState<LoginView | null>(null)
  const [registrationOpen, setRegistrationOpen] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    void getAuthProviders().then(
      (providers) => { if (alive) setRegistrationOpen(providers.emailRegistration) },
      () => {},
    )
    return () => { alive = false }
  }, [])

  const scrollTo = React.useCallback((id: string): void => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])
  const openLogin = React.useCallback((): void => setAuthView('login'), [])
  const openStart = React.useCallback((): void => {
    setAuthView(registrationOpen ? 'register' : 'login')
  }, [registrationOpen])
  const closeAuth = React.useCallback((): void => setAuthView(null), [])

  return (
    <div className="lp" role="main" aria-label="Somnia Studio 官网">
      <LandingHeader onNavigate={scrollTo} onLogin={openLogin} onStart={openStart} />
      <LandingHero onStart={openStart} onNavigate={scrollTo} />
      <LandingFeatures />
      <LandingShowcase />
      <LandingPricing />
      <LandingClosing onStart={openStart} />
      <LandingFooter onNavigate={scrollTo} />
      {authView ? (
        <React.Suspense fallback={null}>
          <PortalLoginRuntime opened onClose={closeAuth} initialView={authView} />
        </React.Suspense>
      ) : null}
    </div>
  )
}

function LandingHeader({ onNavigate, onLogin, onStart }: {
  onNavigate: (id: string) => void
  onLogin: () => void
  onStart: () => void
}): JSX.Element {
  return (
    <header className="lp-header">
      <div className="lp-container lp-header__inner">
        <button type="button" className="lp-brand" aria-label="Somnia Studio 首页" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <SomniaBrandMark size={26} />
          <span className="lp-brand__name">Somnia Studio<small>织梦工坊</small></span>
        </button>
        <nav className="lp-nav" aria-label="页面导航">
          {NAV_LINKS.map((link) => (
            <button key={link.id} type="button" className="lp-nav__link" onClick={() => onNavigate(link.id)}>
              {link.label}
            </button>
          ))}
        </nav>
        <div className="lp-header__actions">
          <button type="button" className="lp-btn lp-btn--ghost" onClick={onLogin}>登录</button>
          <button type="button" className="lp-btn lp-btn--solid" onClick={onStart}>免费开始</button>
        </div>
      </div>
    </header>
  )
}

function LandingHero({ onStart, onNavigate }: { onStart: () => void; onNavigate: (id: string) => void }): JSX.Element {
  return (
    <section className="lp-hero">
      <img className="lp-hero__bg" src={`${ASSET_BASE}theme-assets/ambient-silver-tide.webp`} alt="" />
      <div className="lp-container lp-hero__inner">
        <p className="lp-eyebrow">AI 原生 · 电影级创作工作台</p>
        <h1 className="lp-hero__title">从一句话，<br />到一部成片。</h1>
        <p className="lp-hero__lede">
          对话、生图、生视频与合片在同一块画布上完成。剧本、角色、分镜、镜头与字幕串成一条可控的创作流水线。
        </p>
        <div className="lp-hero__actions">
          <button type="button" className="lp-btn lp-btn--solid lp-btn--lg" onClick={onStart}>
            立即在线创作
            <IconArrowRight size={18} stroke={2} aria-hidden="true" />
          </button>
          <button type="button" className="lp-btn lp-btn--ghost lp-btn--lg" onClick={() => onNavigate('showcase')}>
            <IconPlayerPlay size={18} stroke={1.8} aria-hidden="true" />
            查看精选成片
          </button>
        </div>
      </div>
      <FeaturePreview />
    </section>
  )
}

/** 首屏的交互式演示：四项能力轮播，悬停暂停，点击标签切换。 */
function FeaturePreview(): JSX.Element {
  const [active, setActive] = React.useState(0)
  const [paused, setPaused] = React.useState(false)
  const feature = LANDING_FEATURES[active]

  React.useEffect(() => {
    if (paused) return
    const timer = window.setInterval(() => setActive((index) => (index + 1) % LANDING_FEATURES.length), PREVIEW_ROTATE_MS)
    return () => window.clearInterval(timer)
  }, [paused])

  return (
    <div className="lp-preview" aria-label="核心能力演示">
      <div className="lp-preview__bar">
        <span className="lp-preview__dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="lp-preview__title">Somnia Studio · 创作工作台</span>
        <span className="lp-preview__status"><i aria-hidden="true" />就绪</span>
      </div>
      <div
        className="lp-preview__body"
        role="tablist"
        aria-label="切换演示能力"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="lp-preview__tabs">
          {LANDING_FEATURES.map((item, index) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={index === active}
              className={`lp-preview__tab${index === active ? ' is-active' : ''}`}
              onClick={() => setActive(index)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="lp-preview__stage">
          {LANDING_FEATURES.map((item, index) => (
            <img key={item.key} className={`lp-preview__shot${index === active ? ' is-active' : ''}`} src={item.image} alt="" />
          ))}
          <div key={feature.key} className="lp-preview__caption">
            <span className="lp-tag">{feature.meta}</span>
            <p className="lp-preview__prompt">{feature.prompt}</p>
          </div>
        </div>
      </div>
    </div>
  )
}

function LandingFeatures(): JSX.Element {
  return (
    <section id="features" className="lp-section">
      <div className="lp-container">
        <SectionHeading eyebrow="Capabilities" title="核心能力" lede="四项能力共用一套角色与世界观设定，产出的素材直接进入下一步。" />
        <div className="lp-features">
          {LANDING_FEATURES.map((feature) => {
            const Icon = FEATURE_ICONS[feature.key]
            return (
              <article key={feature.key} className="lp-card lp-feature">
                <span className="lp-feature__icon"><Icon size={20} stroke={1.6} aria-hidden="true" /></span>
                <h3 className="lp-feature__title">{feature.title}</h3>
                <p className="lp-feature__desc">{feature.description}</p>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function LandingShowcase(): JSX.Element {
  const [items, setItems] = React.useState<LandingShowcaseItem[] | null>(null)

  React.useEffect(() => {
    let alive = true
    void Promise.all([
      fetchLandingOfficialShowcase().catch(() => []),
      loadPortalPublishedVideos(null, 8, 'homepage').catch(() => []),
    ]).then(([official, published]) => {
      if (alive) setItems(buildLandingShowcase(official, published))
    })
    return () => { alive = false }
  }, [])

  return (
    <section id="showcase" className="lp-section">
      <div className="lp-container">
        <SectionHeading
          eyebrow="Showcase"
          title="精选成片"
          lede="平台的官方精选与公开作品，点击即可试看。"
          trailing={(
            <button type="button" className="lp-link" onClick={() => spaNavigate('/neo-tv')}>
              作品广场
              <IconArrowUpRight size={16} stroke={1.8} aria-hidden="true" />
            </button>
          )}
        />
        {items ? <ShowcaseTheatre items={items} /> : <ShowcaseSkeleton />}
      </div>
    </section>
  )
}

function ShowcaseTheatre({ items }: { items: readonly LandingShowcaseItem[] }): JSX.Element {
  const [activeIndex, setActiveIndex] = React.useState(0)
  const [preview, setPreview] = React.useState<LandingShowcaseItem | null>(null)
  const active = items[activeIndex] ?? items[0]

  return (
    <>
      <div className="lp-theatre">
        <div className="lp-theatre__stage">
          {items.map((item, index) => (
            <ShowcaseCover key={item.id} item={item} active={index === activeIndex} />
          ))}
          <div className="lp-theatre__meta">
            {active.badge ? <span className="lp-tag">{active.badge}</span> : null}
            <h3 className="lp-theatre__title">{active.title}</h3>
            {active.durationLabel ? <span className="lp-mono lp-theatre__duration">{active.durationLabel}</span> : null}
          </div>
          <button type="button" className="lp-theatre__play" onClick={() => setPreview(active)}>
            <IconPlayerPlay size={20} stroke={1.6} aria-hidden="true" />
            试看
          </button>
        </div>
        <div className="lp-theatre__strip" role="tablist" aria-label="精选作品">
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={index === activeIndex}
              className={`lp-theatre__thumb${index === activeIndex ? ' is-active' : ''}`}
              onClick={() => setActiveIndex(index)}
            >
              <ShowcaseCover item={item} active />
              <span>{item.title}</span>
            </button>
          ))}
        </div>
      </div>
      {preview ? <ShowcasePreviewDialog item={preview} onClose={() => setPreview(null)} /> : null}
    </>
  )
}

/** 有封面用封面，没有封面就让浏览器显示视频首帧。 */
function ShowcaseCover({ item, active }: { item: LandingShowcaseItem; active: boolean }): JSX.Element {
  const className = `lp-theatre__cover${active ? ' is-active' : ''}`
  if (item.coverUrl) return <img className={className} src={item.coverUrl} alt="" />
  return <video className={className} src={item.videoUrl} muted preload="metadata" />
}

function ShowcaseSkeleton(): JSX.Element {
  return (
    <div className="lp-theatre lp-theatre--skeleton" aria-label="精选成片加载中">
      <div className="lp-theatre__stage" />
      <div className="lp-theatre__strip">
        {Array.from({ length: 5 }, (_, index) => <div key={index} className="lp-theatre__thumb" />)}
      </div>
    </div>
  )
}

/** 页内试看浮层：ESC / 点击遮罩关闭，打开期间锁定页面滚动。 */
function ShowcasePreviewDialog({ item, onClose }: { item: LandingShowcaseItem; onClose: () => void }): JSX.Element {
  const { watchHref } = item

  React.useEffect(() => {
    const previousOverflow = document.body.style.overflow
    const previousFocus = document.activeElement
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKey)
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [onClose])

  return ReactDOM.createPortal(
    <div className="lp-dialog" role="dialog" aria-modal="true" aria-label={`试看：${item.title}`} onClick={onClose}>
      <div className="lp-dialog__body" onClick={(event) => event.stopPropagation()}>
        <video className="lp-dialog__video" src={item.videoUrl} poster={item.coverUrl ?? undefined} controls autoPlay playsInline />
        <div className="lp-dialog__meta">
          <div className="lp-dialog__heading">
            {item.badge ? <span className="lp-tag">{item.badge}</span> : null}
            <strong>{item.title}</strong>
          </div>
          <div className="lp-dialog__actions">
            {watchHref ? (
              <button type="button" className="lp-btn lp-btn--ghost" onClick={() => spaNavigate(watchHref)}>
                在作品广场查看
                <IconArrowUpRight size={16} stroke={1.8} aria-hidden="true" />
              </button>
            ) : null}
            <button type="button" className="lp-icon-btn" onClick={onClose} aria-label="关闭试看">
              <IconX size={18} stroke={1.8} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function LandingPricing(): JSX.Element {
  const [plans, setPlans] = React.useState<SitePlans | null>(null)

  React.useEffect(() => {
    let alive = true
    void fetchSitePlans().then(
      (data) => { if (alive) setPlans(data) },
      () => {},
    )
    return () => { alive = false }
  }, [])

  const examples = plans?.examples ?? []
  const summary = pickLandingPlanSummary(plans?.products ?? [])

  return (
    <section id="pricing" className="lp-section lp-section--alt">
      <div className="lp-container lp-pricing">
        <div className="lp-pricing__strengths">
          <SectionHeading eyebrow="Why Somnia" title="为长片而生的创作台" />
          <ul className="lp-strengths">
            {LANDING_STRENGTHS.map((strength) => (
              <li key={strength.title} className="lp-strength">
                <h3 className="lp-strength__title">{strength.title}</h3>
                <p className="lp-strength__desc">{strength.description}</p>
              </li>
            ))}
          </ul>
        </div>
        <aside className="lp-card lp-plan" aria-label="透明计费">
          <p className="lp-eyebrow">Pricing</p>
          <h3 className="lp-plan__title">按量计费，明码实价</h3>
          {examples.length > 0 ? (
            <ul className="lp-plan__examples">
              {examples.map((example) => (
                <li key={example.key}>
                  <span>{example.label}</span>
                  <strong className="lp-gold">{formatCredits(example.credits)}<small>积分</small></strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="lp-plan__empty">每一步消耗公开可查，会员与积分方案以定价页为准。</p>
          )}
          {(summary.pack || summary.member) ? (
            <p className="lp-plan__entries">
              {summary.pack ? (
                <span className="lp-plan__entry">
                  <IconCoins size={16} stroke={1.7} aria-hidden="true" />
                  积分包 <strong>{formatPriceFen(summary.pack.priceFen)}</strong> 起
                </span>
              ) : null}
              {summary.member ? (
                <span className="lp-plan__entry">
                  <IconCrown size={16} stroke={1.7} aria-hidden="true" />
                  会员 <strong>{formatPriceFen(summary.member.priceFen)}</strong> / {cycleLabel(summary.member.benefits?.billingCycle) || '期'} 起
                </span>
              ) : null}
            </p>
          ) : null}
          <button type="button" className="lp-btn lp-btn--solid lp-btn--block" onClick={() => openPricing()}>
            查看完整定价
            <IconArrowRight size={16} stroke={2} aria-hidden="true" />
          </button>
        </aside>
      </div>
    </section>
  )
}

function LandingClosing({ onStart }: { onStart: () => void }): JSX.Element {
  return (
    <section className="lp-closing">
      <img className="lp-closing__bg" src={`${ASSET_BASE}theme-assets/ambient-cloud-ridge.webp`} alt="" />
      <div className="lp-container lp-closing__inner">
        <h2 className="lp-closing__title">从一句话开始，<br />完成你的第一部短片。</h2>
        <p className="lp-closing__lede">打开浏览器就能开始，角色与世界观随项目一路沿用。</p>
        <button type="button" className="lp-btn lp-btn--solid lp-btn--lg" onClick={onStart}>免费开始创作</button>
      </div>
    </section>
  )
}

function LandingFooter({ onNavigate }: { onNavigate: (id: string) => void }): JSX.Element {
  return (
    <footer className="lp-footer">
      <div className="lp-container lp-footer__inner">
        <div className="lp-brand lp-brand--static">
          <SomniaBrandMark size={22} />
          <span className="lp-brand__name">Somnia Studio<small>织梦工坊</small></span>
        </div>
        <nav className="lp-footer__nav" aria-label="页脚导航">
          {NAV_LINKS.map((link) => (
            <button key={link.id} type="button" onClick={() => onNavigate(link.id)}>{link.label}</button>
          ))}
          <button type="button" onClick={() => openPricing()}>会员定价</button>
          <button type="button" onClick={() => spaNavigate('/neo-tv')}>作品广场</button>
        </nav>
        <span className="lp-footer__copyright">© {new Date().getFullYear()} Somnia Studio</span>
      </div>
    </footer>
  )
}

function SectionHeading({ eyebrow, title, lede, trailing }: {
  eyebrow: string
  title: string
  lede?: string
  trailing?: React.ReactNode
}): JSX.Element {
  return (
    <div className="lp-section__head">
      <div>
        <p className="lp-eyebrow">{eyebrow}</p>
        <h2 className="lp-section__title">{title}</h2>
        {lede ? <p className="lp-section__lede">{lede}</p> : null}
      </div>
      {trailing ? <div className="lp-section__trailing">{trailing}</div> : null}
    </div>
  )
}
