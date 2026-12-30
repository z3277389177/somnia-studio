import React from 'react'
import { Loader, Modal } from '@mantine/core'
import {
  IconArrowLeft,
  IconCoins,
  IconCrown,
  IconCrownFilled,
  IconReceipt,
  IconX,
} from '@tabler/icons-react'
import { useAuth } from '../auth/store'
import { ManagedImage } from '../domain/resource-runtime/components/ManagedImage'
import {
  getAccountOverview,
  type AccountOverview,
} from '../portal/accountApi'
import type { AccountCenterTabKey } from '../portal/account/AccountCenterDialog'
import { SomniaBrandMark } from '../ui/brand/SomniaBrandMark'
import {
  openPricing,
  readPricingOrigin,
  returnFromPricing,
  spaNavigate,
} from '../utils/spaNavigate'
import {
  billingRequest,
  fetchSitePlans,
  orderPayable,
  type BillingOrder,
  type BillingProducts,
  type CreditExample,
  type Product,
} from './billingApi'
import { CheckoutDialog } from './CheckoutDialog'
import {
  creditExampleText,
  formatCredits,
  formatMemberEndDate,
  formatMemberShortDate,
  groupProducts,
  isCurrentMembershipProduct,
  isRecommendedProduct,
} from './presentation'
import { ProductCard } from './ProductCard'
import { useCheckout } from './useCheckout'
import './pricing.css'

const AccountCenterDialogLazy = React.lazy(() => import('../portal/account/AccountCenterDialog'))
const LoginModalLazy = React.lazy(async () => {
  const module = await import('../auth/LoginModal')
  return { default: module.LoginModal }
})

type PricingTab = 'all' | 'packs' | 'members'
const PRICING_TITLE = '会员与积分 · Somnia Studio'

function readTabFromLocation(): PricingTab {
  if (typeof window === 'undefined') return 'all'
  try {
    const tab = new URL(window.location.href).searchParams.get('tab')
    if (tab === 'packs' || tab === 'members') return tab
  } catch {
    // ignore
  }
  return 'all'
}

function writeTabToLocation(tab: PricingTab): void {
  if (typeof window === 'undefined') return
  try {
    const url = new URL(window.location.href)
    if (tab === 'all') url.searchParams.delete('tab')
    else url.searchParams.set('tab', tab)
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  } catch {
    // ignore
  }
}

function isMobileDevice(): boolean {
  return typeof navigator !== 'undefined' && /Mobile|Android|iPhone|iPad/i.test(navigator.userAgent)
}

function memberWalletLabel(current: { planName: string; endAt: string }): string {
  return `${current.planName} · ${formatMemberShortDate(current.endAt)} 到期`
}

function StarTrail(): JSX.Element {
  const paths = React.useMemo(() => Array.from({ length: 13 }, (_, index) => ({
    d: `M-30 ${54 + index * 9} C170 ${318 - index * 12} 284 ${4 + index * 9} 572 176`,
    width: index === 4 ? 1.35 : 0.6,
    opacity: index === 4 ? 0.72 : 0.16 + Math.abs(index - 6) * 0.035,
  })), [])
  const glints = React.useMemo(() => [
    [103, 107, 0.3], [210, 183, 0.65], [307, 116, 0.36], [389, 124, 0.7],
    [462, 155, 0.28], [493, 134, 0.44], [565, 137, 0.82], [64, 212, 0.28],
  ] as const, [])
  return (
    <div className="pricing-halo" aria-hidden="true">
      <svg viewBox="0 0 1440 360" preserveAspectRatio="none">
        <defs>
          <linearGradient id="pricing-silk" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#6d5ef5" stopOpacity="0" />
            <stop offset="0.5" stopColor="#b8a8fb" stopOpacity="0.85" />
            <stop offset="1" stopColor="#6d5ef5" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[1, -1].map((direction) => (
          <g key={direction} transform={direction === -1 ? 'translate(1440 0) scale(-1 1)' : undefined}>
            {paths.map((path, index) => (
              <path
                key={index}
                d={path.d}
                fill="none"
                stroke="url(#pricing-silk)"
                strokeWidth={path.width}
                opacity={path.opacity}
              />
            ))}
          </g>
        ))}
        {glints.map(([x, y, scale], index) => (
          <g key={index} transform={`translate(${x} ${y}) scale(${scale})`}>
            <path d="M0 -10Q1 -1 8 0Q1 1 0 10Q-1 1 -8 0Q-1 -1 0 -10" fill="#f3cc86" opacity="0.9" />
          </g>
        ))}
      </svg>
    </div>
  )
}

function PricingSkeleton(): JSX.Element {
  return (
    <div className="pricing-deck pricing-deck--skeleton" aria-label="正在加载方案">
      {[0, 1, 2].map((item) => (
        <div className="pricing-card pricing-card--skeleton" key={item}>
          <div className="pricing-skeleton pricing-skeleton--title" />
          <div className="pricing-skeleton pricing-skeleton--price" />
          <div className="pricing-skeleton pricing-skeleton--line" />
          <div className="pricing-skeleton pricing-skeleton--line" />
          <div className="pricing-skeleton pricing-skeleton--button" />
        </div>
      ))}
    </div>
  )
}

const BASE_FAQ_ITEMS: ReadonlyArray<{ question: string; answer: string }> = [
  {
    question: '积分包的有效期是多久？',
    answer: '基础包和进阶包的积分均有效 365 天，赠送积分与基础积分同时到期。',
  },
  {
    question: '会员积分如何发放？',
    answer: '开通当期发放 1,200 积分，每日另赠 10 积分。每日赠分在次日零点（北京时间）到期。',
  },
  {
    question: '付款后在哪里查看到账情况？',
    answer: '在「我的订单」查看付款和发放状态，在「积分账单」核对到账明细。若仍在处理，请勿重复付款。',
  },
]

function buildFaqItems(examples: readonly CreditExample[]): Array<{ question: string; answer: string }> {
  const summary = examples.map(creditExampleText).join('，')
  return [
    ...BASE_FAQ_ITEMS,
    {
      question: '积分是先冻结还是直接扣除？',
      answer: '发起对话、生图或视频任务时会先按上限预扣冻结积分，任务完成后按实际模型单价结算，多冻结部分自动退回；上游失败、超时或异常时全额解冻。',
    },
    {
      question: '什么情况下可以退款？',
      answer: '已支付订单在积分尚未消耗且没有在途任务时，可在「我的订单」申请整单原路退款；已消耗积分不支持退款。',
    },
    {
      question: '一次创作大约消耗多少积分？',
      answer: summary ? `按当前定价示例：${summary}；实际以任务完成后的账单结算为准。` : '积分按所选模型与规格实时结算，可在「积分账单」查看每笔消耗明细。',
    },
  ]
}

export default function PricingPage(): JSX.Element {
  const auth = useAuth()
  const token = auth.token
  const authSubject = String(auth.user?.sub || '')
  const sessionKey = `${token || ''}:${authSubject}`
  const [origin] = React.useState(() => readPricingOrigin())
  const returnLabel = origin ? `返回${origin.label}` : '返回首页'

  const [products, setProducts] = React.useState<Product[]>([])
  const [methods, setMethods] = React.useState<string[]>([])
  const [enabled, setEnabled] = React.useState(false)
  const [examples, setExamples] = React.useState<CreditExample[]>([])
  const [productsLoading, setProductsLoading] = React.useState(false)
  const [productsError, setProductsError] = React.useState<string | null>(null)

  const [orders, setOrders] = React.useState<BillingOrder[]>([])
  const [ordersLoading, setOrdersLoading] = React.useState(false)
  const [ordersError, setOrdersError] = React.useState<string | null>(null)

  const [overview, setOverview] = React.useState<AccountOverview | null>(null)
  const [overviewLoading, setOverviewLoading] = React.useState(false)
  const [overviewError, setOverviewError] = React.useState<string | null>(null)

  const [tab, setTab] = React.useState<PricingTab>(readTabFromLocation)
  const [centerTab, setCenterTab] = React.useState<AccountCenterTabKey | null>(null)
  const [rightsOpen, setRightsOpen] = React.useState(false)
  const [loginOpen, setLoginOpen] = React.useState(false)
  const [pageNotice, setPageNotice] = React.useState('')
  const headingRef = React.useRef<HTMLHeadingElement>(null)
  const centerTriggerRef = React.useRef<HTMLElement | null>(null)
  const sessionRef = React.useRef(sessionKey)
  sessionRef.current = sessionKey
  const snapshotRef = React.useRef<string | null>(null)

  const membership = overview?.membership.current ?? null
  const guestRestricted = overview?.guestRestricted === true
  const restrictedGuest = Boolean(token && guestRestricted)

  const loadProducts = React.useCallback(async () => {
    const sessionAtStart = sessionKey
    setProductsLoading(true)
    setProductsError(null)
    try {
      if (!token) {
        const data = await fetchSitePlans()
        if (sessionRef.current !== sessionAtStart) return
        setProducts(Array.isArray(data.products) ? data.products : [])
        setMethods(Array.isArray(data.methods) ? data.methods : [])
        setEnabled(Boolean(data.enabled))
        setExamples(Array.isArray(data.examples) ? data.examples : [])
        return
      }
      const data = await billingRequest<BillingProducts>('/products')
      if (sessionRef.current !== sessionAtStart) return
      setProducts(Array.isArray(data.items) ? data.items : [])
      setMethods(Array.isArray(data.methods) ? data.methods : [])
      setEnabled(Boolean(data.enabled))
      setExamples([])
    } catch (reason: unknown) {
      if (sessionRef.current !== sessionAtStart) return
      setProductsError(reason instanceof Error ? reason.message : '加载在售方案失败')
    } finally {
      if (sessionRef.current === sessionAtStart) setProductsLoading(false)
    }
  }, [sessionKey, token])

  const loadOrders = React.useCallback(async () => {
    if (!token) return
    const sessionAtStart = sessionKey
    setOrdersLoading(true)
    setOrdersError(null)
    try {
      const data = await billingRequest<{ items: BillingOrder[] }>('/orders')
      if (sessionRef.current !== sessionAtStart) return
      setOrders(Array.isArray(data.items) ? data.items : [])
    } catch (reason: unknown) {
      if (sessionRef.current !== sessionAtStart) return
      setOrdersError(reason instanceof Error ? reason.message : '加载订单失败')
    } finally {
      if (sessionRef.current === sessionAtStart) setOrdersLoading(false)
    }
  }, [sessionKey, token])

  const loadOverview = React.useCallback(async () => {
    if (!token) return
    const sessionAtStart = sessionKey
    setOverviewLoading(true)
    setOverviewError(null)
    try {
      const data = await getAccountOverview()
      if (sessionRef.current !== sessionAtStart) return
      setOverview(data)
    } catch (reason: unknown) {
      if (sessionRef.current !== sessionAtStart) return
      setOverviewError(reason instanceof Error ? reason.message : '加载账户概览失败')
    } finally {
      if (sessionRef.current === sessionAtStart) setOverviewLoading(false)
    }
  }, [sessionKey, token])

  const checkout = useCheckout({
    enabled,
    methods,
    onFulfilled: () => {
      void loadOverview()
      void loadOrders()
    },
    onOrderChange: (nextOrder) => {
      setOrders((items) => items.some((item) => item.id === nextOrder.id)
        ? items.map((item) => item.id === nextOrder.id ? nextOrder : item)
        : [nextOrder, ...items])
    },
  })
  const checkoutClose = checkout.close
  const openCheckout = React.useCallback((product: Product) => {
    snapshotRef.current = `${product.id}:${product.version}:${product.priceFen}`
    checkout.openProduct(product)
  }, [checkout])
  const handleSelectProduct = React.useCallback((product: Product) => {
    if (!token) {
      setLoginOpen(true)
      return
    }
    openCheckout(product)
  }, [openCheckout, token])

  React.useEffect(() => {
    document.title = PRICING_TITLE
    headingRef.current?.focus({ preventScroll: true })
    return () => { document.title = 'Somnia Studio' }
  }, [])

  // 切号立即清空旧余额、订单、确认层与旧方案，避免串号展示。
  React.useEffect(() => {
    setOverview(null)
    setOrders([])
    setProducts([])
    setExamples([])
    setProductsError(null)
    setOrdersError(null)
    setOverviewError(null)
    setPageNotice('')
    snapshotRef.current = null
    checkoutClose()
  }, [checkoutClose, sessionKey, token])

  React.useEffect(() => {
    if (!token) {
      setOverviewLoading(false)
      setOrdersLoading(false)
    }
    void loadProducts()
    if (!token) return
    void loadOverview()
    void loadOrders()
  }, [token, sessionKey, loadOverview, loadProducts, loadOrders])

  React.useEffect(() => {
    const onCreditsChanged = () => {
      void loadOverview()
      void loadOrders()
    }
    window.addEventListener('somnia:credits-changed', onCreditsChanged)
    return () => window.removeEventListener('somnia:credits-changed', onCreditsChanged)
  }, [loadOrders, loadOverview])

  const checkoutProduct = checkout.product
  // 价格或版本变化后关闭确认层并要求重新选择。
  React.useEffect(() => {
    if (!checkoutProduct) return
    if (productsLoading || productsError) return
    if (products.length === 0) return
    const latest = products.find((item) => item.id === checkoutProduct.id)
    const snapshot = snapshotRef.current
    const latestSnapshot = latest ? `${latest.id}:${latest.version}:${latest.priceFen}` : null
    if (snapshot && latestSnapshot === snapshot) return
    snapshotRef.current = null
    checkoutClose()
    setPageNotice('方案价格已更新，请重新选择')
  }, [checkoutClose, checkoutProduct, products, productsError, productsLoading])

  const changeTab = React.useCallback((next: PricingTab) => {
    setTab(next)
    writeTabToLocation(next)
  }, [])

  const openCenter = React.useCallback((nextTab: AccountCenterTabKey) => {
    centerTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setCenterTab(nextTab)
  }, [])

  const closeCenter = React.useCallback(() => {
    setCenterTab(null)
    const trigger = centerTriggerRef.current
    centerTriggerRef.current = null
    window.requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    })
  }, [])

  const handleReturn = React.useCallback(() => {
    checkout.close()
    returnFromPricing()
  }, [checkout])

  const closeCheckout = React.useCallback(() => {
    checkout.close()
  }, [checkout])

  const closeLogin = React.useCallback(() => {
    setLoginOpen(false)
  }, [])

  const { packs, members } = groupProducts(products)
  const showSwitch = packs.length > 0 && members.length > 0
  const effectiveTab: PricingTab = showSwitch ? tab : 'all'
  const visibleProducts = effectiveTab === 'packs'
    ? packs
    : effectiveTab === 'members'
      ? members
      : [...packs, ...members]
  const deckClass = effectiveTab === 'packs'
    ? 'pricing-deck pricing-deck--two'
    : effectiveTab === 'members'
      ? `pricing-deck ${members.length === 1 ? 'pricing-deck--single' : 'pricing-deck--two'}`
      : 'pricing-deck'
  const pendingOrders = orders.filter((item) => orderPayable(item) && !['FULFILLED', 'REVERSED'].includes(item.fulfillmentState))
  const imageExample = examples.find((item) => item.key === 'image')
  const faqItems = React.useMemo(() => buildFaqItems(examples), [examples])

  return (
    <div className="pricing-page">
      <StarTrail />
      <header className="pricing-header">
        <div className="pricing-header__left">
          <button
            type="button"
            className="pricing-brand"
            aria-label="Somnia Studio 首页"
            onClick={() => spaNavigate('/home')}
          >
            <SomniaBrandMark size={26} />
            <span>Somnia Studio</span>
          </button>
          <span className="pricing-header__divider" aria-hidden="true" />
          <button type="button" className="pricing-back" onClick={() => returnFromPricing()}>
            <IconArrowLeft size={16} stroke={1.7} aria-hidden="true" />
            <span>{returnLabel}</span>
          </button>
        </div>
        <div className="pricing-header__right">
          {token ? (
            <>
              <button type="button" className="pricing-header__link" onClick={() => openCenter('orders')}>
                <IconReceipt size={16} stroke={1.7} aria-hidden="true" />
                <span>我的订单</span>
              </button>
              <button type="button" className="pricing-header__link" onClick={() => openCenter('credits')}>
                <IconCoins size={16} stroke={1.7} aria-hidden="true" />
                <span>积分账单</span>
              </button>
              <button
                type="button"
                className="pricing-avatar"
                aria-label="账户菜单"
                onClick={() => openCenter('profile')}
              >
                {overview?.profile.avatarUrl || auth.user?.avatarUrl
                  ? <ManagedImage className="pricing-avatar__image" src={overview?.profile.avatarUrl || auth.user?.avatarUrl || ''} alt={overview?.profile.name || auth.user?.name || 'Somnia 创作者'} priority="critical" />
                  : <span className="pricing-avatar__fallback">{(overview?.profile.name || auth.user?.name || auth.user?.login || 'S').slice(0, 1).toUpperCase()}</span>}
              </button>
            </>
          ) : (
            <button type="button" className="pricing-header__login pricing-btn pricing-btn--solid" onClick={() => setLoginOpen(true)}>
              登录
            </button>
          )}
        </div>
      </header>

      <main className="pricing-main">
        <section className="pricing-hero">
          <h1 className="pricing-title" tabIndex={-1} ref={headingRef}>会员与<span>积分</span></h1>
          <div className="pricing-wallet" aria-label="积分余额与会员状态">
            {token && overviewLoading && !overview ? (
              <span className="pricing-wallet__placeholder">积分余额 …</span>
            ) : token && overview ? (
              <>
                <button type="button" className="pricing-wallet__item" onClick={() => openCenter('credits')}>
                  <IconCoins className="pricing-icon pricing-icon--gold" size={16} stroke={1.7} aria-hidden="true" />
                  <span>积分余额</span>
                  <b>{formatCredits(overview.credits.balance)}</b>
                </button>
                <span className="pricing-wallet__divider" aria-hidden="true" />
                {membership ? (
                  <button type="button" className="pricing-wallet__item" onClick={() => setRightsOpen(true)}>
                    <IconCrownFilled className="pricing-icon pricing-icon--gold" size={16} aria-hidden="true" />
                    <span>{memberWalletLabel(membership)}</span>
                  </button>
                ) : (
                  <span className="pricing-wallet__plain">{guestRestricted ? '游客账号' : '普通用户'}</span>
                )}
              </>
            ) : token && overviewError ? (
              <button type="button" className="pricing-wallet__item" onClick={() => void loadOverview()}>
                <span>账户概览加载失败 · 重试</span>
              </button>
            ) : (
              <span className="pricing-wallet__plain">登录后查看余额</span>
            )}
          </div>
          {!token && examples.length > 0 ? (
            <div className="pricing-wallet" aria-label="积分消耗示例">
              {examples.map((example, index) => (
                <React.Fragment key={example.key}>
                  {index > 0 ? <span className="pricing-wallet__divider" aria-hidden="true" /> : null}
                  <span className="pricing-wallet__item">{creditExampleText(example)}</span>
                </React.Fragment>
              ))}
            </div>
          ) : null}
          {showSwitch ? (
            <nav className="pricing-switch" aria-label="套餐分类">
              {([
                ['all', '全部方案'],
                ['packs', '积分包'],
                ['members', '周期会员'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={effectiveTab === value}
                  onClick={() => changeTab(value)}
                >
                  {label}
                </button>
              ))}
            </nav>
          ) : null}
        </section>

        {pageNotice ? (
          <div className="pricing-page-notice" role="status">
            <span>{pageNotice}</span>
            <button type="button" aria-label="关闭提示" onClick={() => setPageNotice('')}><IconX size={14} /></button>
          </div>
        ) : null}

        {restrictedGuest ? (
          <div className="pricing-gate">
            <div className="pricing-gate__icon"><IconCrown size={28} stroke={1.6} aria-hidden="true" /></div>
            <p>受限游客账号无法购买，请登录个人账户</p>
            <button type="button" className="pricing-btn pricing-btn--solid" onClick={() => setLoginOpen(true)}>
              登录个人账户
            </button>
          </div>
        ) : (
          <>
            {ordersError && !ordersLoading ? (
              <div className="pricing-orders-error" role="alert">
                <span>订单信息加载失败</span>
                <button type="button" onClick={() => void loadOrders()}>重试</button>
              </div>
            ) : null}
            {pendingOrders.length > 0 ? (
              <button type="button" className="pricing-pending-orders" onClick={() => openCenter('orders')}>
                有 {pendingOrders.length} 笔待支付订单 · 去我的订单
              </button>
            ) : null}
            {productsLoading ? (
              <PricingSkeleton />
            ) : productsError ? (
              <div className="pricing-error" role="alert">
                <p>{productsError}</p>
                <button type="button" className="pricing-btn pricing-btn--subtle" onClick={() => void loadProducts()}>
                  重试
                </button>
              </div>
            ) : products.length === 0 ? (
              <div className="pricing-empty">暂无在售方案</div>
            ) : (
              <div className={deckClass}>
                {visibleProducts.map((product) => {
                  const recommended = isRecommendedProduct(product)
                  const current = isCurrentMembershipProduct(product, membership)
                  return (
                    <ProductCard
                      key={product.id}
                      product={product}
                      recommended={recommended}
                      current={current}
                      guest={!token}
                      imageCredits={!token ? imageExample?.credits : null}
                      onSelect={handleSelectProduct}
                      onViewRights={() => setRightsOpen(true)}
                    />
                  )
                })}
              </div>
            )}
          </>
        )}

        <section className="pricing-faq" aria-label="常见问题">
          {faqItems.map((item) => (
            <details key={item.question}>
              <summary>
                <span>{item.question}</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>
      </main>

      <CheckoutDialog
        controller={checkout}
        mobile={isMobileDevice()}
        onClose={closeCheckout}
        onOpenOrders={() => openCenter('orders')}
        onOpenCredits={() => openCenter('credits')}
        onReturn={handleReturn}
        returnLabel={returnLabel}
        balance={overview?.credits.balance ?? null}
        membership={membership}
      />

      <Modal
        className="pricing-rights-modal"
        opened={rightsOpen}
        onClose={() => setRightsOpen(false)}
        centered
        size="400px"
        radius={14}
        title="会员权益"
        closeButtonProps={{ 'aria-label': '关闭' }}
      >
        <div className="pricing-rights">
          {membership ? (
            <>
              <div className="pricing-rights__head">
                <IconCrownFilled size={20} className="pricing-icon pricing-icon--gold" aria-hidden="true" />
                <strong>{membership.planName}</strong>
                {overview ? <span>{formatMemberEndDate(membership.endAt)} 到期</span> : null}
              </div>
              <ul>
                {membership.monthlyCredits ? <li>每期 {formatCredits(membership.monthlyCredits)} 积分</li> : null}
                {membership.dailyGiftCredits ? <li>每日赠送 {formatCredits(membership.dailyGiftCredits)} 积分</li> : null}
                {membership.concurrencyLimit ? (
                  <li>{membership.concurrencyLimit} 个任务并发{membership.capacityLabel ? ` · ${membership.capacityLabel}容量` : ''}</li>
                ) : null}
              </ul>
            </>
          ) : (
            <p>当前未开通会员</p>
          )}
        </div>
      </Modal>

      {centerTab ? (
        <React.Suspense fallback={<div className="neo-account-center-loading"><Loader size="sm" /></div>}>
          <AccountCenterDialogLazy
            opened
            onClose={closeCenter}
            initialTab={centerTab}
            initialOverview={overview}
            onOverviewChange={setOverview}
            onOpenPricing={() => openPricing()}
            onAddAccount={() => { setCenterTab(null); setLoginOpen(true) }}
          />
        </React.Suspense>
      ) : null}

      {loginOpen ? (
        <React.Suspense fallback={null}>
          <LoginModalLazy opened onClose={closeLogin} />
        </React.Suspense>
      ) : null}
    </div>
  )
}
