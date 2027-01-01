import React from 'react'
import { Loader, Modal } from '@mantine/core'
import { IconAlertCircle, IconCheck, IconClock, IconExternalLink, IconX } from '@tabler/icons-react'
import { orderLabel, type Product } from './billingApi'
import {
  formatCountdown,
  formatCredits,
  formatMemberEndDate,
  formatPriceFen,
  memberCycleUnitLabel,
  productCheckoutSummary,
  productKind,
} from './presentation'
import { METHOD_LABEL, type CheckoutController } from './useCheckout'
import { TraceErrorText } from '../ui/TraceErrorText'

type CheckoutDialogProps = {
  controller: CheckoutController
  mobile: boolean
  onClose: () => void
  onOpenOrders?: () => void
  onOpenCredits?: () => void
  onReturn: () => void
  returnLabel: string
  balance?: number | null
  membership?: { planName: string; endAt: string } | null
}

function AlipayLogo(): JSX.Element {
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#1677ff" />
      <path fill="white" d="M21 16.6L16 14.5A19 19 0 0 0 18 9h-5V7.4h6V6h-6V3.5h-2.4V6H5v1.4h5.6V9H6v1.3h9.3l-1.2 3.3c-3.3-1.4-5.7-2-8-1.3-4.9 1.3-4 7.8 1.1 7.8 3.2 0 5.7-1.8 7.6-4L21 19Zm-8-1.5c-1.6 2-3.6 3.3-5.4 3.3-3.5 0-3.7-3.9-.5-4.3 1.5-.3 3.4 0 5.9 1Z" fillRule="evenodd" />
    </svg>
  )
}

function WechatLogo(): JSX.Element {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#1ac96b" d="M5 18C-1 14 0 3 12 3s14 13 4 16q-3 1-7 .1L5 21Z" />
      <path d="m6 10 4 2 9-5-9 9Z" fill="white" />
    </svg>
  )
}

function channelLogo(value: string): JSX.Element {
  return value === 'alipay' ? <AlipayLogo /> : <WechatLogo />
}

function receiptTitle(product: Product): string {
  if (productKind(product) === 'MEMBER') {
    const unit = memberCycleUnitLabel(product.benefits?.billingCycle)
    return unit === '1 个月' ? '月度会员已开通' : '会员已开通'
  }
  return `${formatCredits(product.baseCredits + product.bonusCredits)} 积分已到账`
}

export function CheckoutDialog({
  controller,
  mobile,
  onClose,
  onOpenOrders,
  onOpenCredits,
  onReturn,
  returnLabel,
  balance,
  membership,
}: CheckoutDialogProps): JSX.Element | null {
  const {
    product, channel, setChannel, channels, order, attempt, qrSrc,
    busy, verifying, error, notice, remainingMs, expired, phase, disabledReason,
    canConfirm, confirm, requestAttempt, verify, close,
  } = controller
  if (!product) return null

  const title = phase === 'awaiting'
    ? (mobile && attempt?.payurl ? '支付订单' : '扫码支付')
    : phase === 'pending' ? '正在核实付款'
      : phase === 'processing' ? '已支付'
        : phase === 'fulfilled' ? '支付回执'
          : phase === 'expired' ? '订单已过期'
            : phase === 'refund' ? '订单状态'
              : '确认订单'
  const channelLabel = METHOD_LABEL[channel] || channel
  const payableOrder = Boolean(order && order.payState !== 'PAID' && order.payState !== 'EXPIRED' && order.refundState === 'NONE')
  const attemptAvailable = Boolean(attempt?.available)
  const hasQr = Boolean(qrSrc || attempt?.img)
  const closeDialog = () => close()
  const dismissAnd = (action?: () => void) => {
    closeDialog()
    onClose()
    action?.()
  }

  return (
    <Modal
      className="pricing-checkout-modal"
      opened
      onClose={onClose}
      centered
      size="440px"
      radius={14}
      withCloseButton={false}
      padding={0}
      overlayProps={{ backgroundOpacity: 0.76, blur: 5 }}
    >
      <div className="pricing-checkout">
        <header className="pricing-checkout__header">
          <h2 className="pricing-checkout__title">{title}</h2>
          <button type="button" className="pricing-checkout__close" aria-label="关闭" onClick={() => dismissAnd()}>
            <IconX size={20} stroke={1.75} />
          </button>
        </header>

        {phase === 'confirm' ? (
          <>
            <div className="pricing-checkout__summary">
              <div className="pricing-checkout__summary-row">
                <strong>{product.name}</strong>
                <span className="pricing-checkout__total">{formatPriceFen(product.priceFen)}</span>
              </div>
              <p>{productCheckoutSummary(product)}</p>
            </div>
            <h3 className="pricing-checkout__caption">支付方式</h3>
            <div className="pricing-checkout__methods" role="group" aria-label="支付方式">
              {channels.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={`pricing-method${channel === item.value ? ' is-selected' : ''}`}
                  aria-pressed={channel === item.value}
                  disabled={busy}
                  onClick={() => setChannel(item.value)}
                >
                  {channelLogo(item.value)}
                  <span>{item.label}</span>
                  <i aria-hidden="true" />
                </button>
              ))}
            </div>
            {product.terms ? <p className="pricing-checkout__terms">{product.terms}</p> : null}
            {error ? <TraceErrorText className="pricing-checkout__error" message={error} /> : null}
            {notice ? <p className="pricing-checkout__notice" role="status">{notice}</p> : null}
            <button
              type="button"
              className="pricing-checkout__confirm pricing-btn pricing-btn--solid"
              disabled={!canConfirm}
              onClick={() => void confirm()}
            >
              {busy ? <Loader size="xs" color="dark" /> : null}
              确认支付 {formatPriceFen(product.priceFen)}
            </button>
            {disabledReason ? (
              <div className="pricing-checkout__hint" role="status">
                <IconAlertCircle size={15} stroke={1.8} aria-hidden="true" />
                <span>{disabledReason}</span>
              </div>
            ) : null}
          </>
        ) : null}

        {phase === 'awaiting' ? (
          <div className="pricing-checkout__center">
            <p className="pricing-checkout__meta">{product.name} · {channelLabel}</p>
            <div className="pricing-checkout__amount">{formatPriceFen(product.priceFen)}</div>
            {mobile && attempt?.payurl && attemptAvailable ? (
              <a
                className="pricing-checkout__pay-link pricing-btn pricing-btn--solid"
                href={attempt.payurl}
                target="_blank"
                rel="noreferrer"
              >
                打开支付页 <IconExternalLink size={14} stroke={1.8} aria-hidden="true" />
              </a>
            ) : null}
            {(!mobile || !attempt?.payurl) && attemptAvailable && hasQr ? (
              <div className="pricing-checkout__qr" aria-label="本单支付二维码">
                <img src={qrSrc || attempt?.img || ''} alt="本单支付二维码" />
              </div>
            ) : null}
            {attemptAvailable && !hasQr && !(mobile && attempt?.payurl) ? (
              <div className="pricing-checkout__qr pricing-checkout__qr--loading"><Loader size="sm" /></div>
            ) : null}
            {attemptAvailable ? (
              <p className="pricing-checkout__countdown">
                {mobile && attempt?.payurl ? '请在 ' : `请用${channelLabel}扫码 `}
                <b>{formatCountdown(remainingMs)}</b>
              </p>
            ) : null}
            {!mobile && attempt?.payurl && attemptAvailable ? (
              <a className="pricing-checkout__text-link" href={attempt.payurl} target="_blank" rel="noreferrer">
                打开支付页 <IconExternalLink size={13} stroke={1.8} aria-hidden="true" />
              </a>
            ) : null}
            {order ? <p className="pricing-checkout__order-no">{order.orderNo}</p> : null}
            {error ? <TraceErrorText className="pricing-checkout__error" message={error} /> : null}
            {notice ? <p className="pricing-checkout__notice" role="status">{notice}</p> : null}
            {payableOrder && !expired ? (
              <>
                {!attemptAvailable ? (
                  <button
                    type="button"
                    className="pricing-checkout__confirm pricing-btn pricing-btn--subtle"
                    disabled={busy || verifying}
                    onClick={() => void requestAttempt()}
                  >
                    {busy ? <Loader size="xs" color="gray" /> : null}
                    获取支付码
                  </button>
                ) : null}
                <button
                  type="button"
                  className="pricing-checkout__confirm pricing-btn pricing-btn--subtle"
                  disabled={busy || verifying}
                  onClick={() => void verify()}
                >
                  {verifying ? <Loader size="xs" color="gray" /> : null}
                  我已支付，核实订单
                </button>
              </>
            ) : null}
            <button type="button" className="pricing-checkout__text-link" onClick={() => dismissAnd()}>
              关闭
            </button>
          </div>
        ) : null}

        {phase === 'pending' ? (
          <div className="pricing-checkout__center">
            <div className="pricing-checkout__medal pricing-checkout__medal--pending"><IconClock size={28} stroke={1.7} /></div>
            <h3>暂未确认付款结果</h3>
            <p className="pricing-checkout__desc">请勿重复支付，稍后核实订单状态。</p>
            {order ? <p className="pricing-checkout__order-no">{order.orderNo}</p> : null}
            {error ? <TraceErrorText className="pricing-checkout__error" message={error} /> : null}
            {notice ? <p className="pricing-checkout__notice" role="status">{notice}</p> : null}
            <button
              type="button"
              className="pricing-checkout__confirm pricing-btn pricing-btn--subtle"
              disabled={verifying}
              onClick={() => void verify()}
            >
              {verifying ? <Loader size="xs" color="gray" /> : null}
              核实支付
            </button>
            <button type="button" className="pricing-checkout__text-link" onClick={() => dismissAnd(onOpenOrders)}>
              我的订单
            </button>
          </div>
        ) : null}

        {phase === 'processing' ? (
          <div className="pricing-checkout__center">
            <div className="pricing-checkout__medal pricing-checkout__medal--pending"><IconClock size={28} stroke={1.7} /></div>
            <h3>已支付，到账处理中</h3>
            <p className="pricing-checkout__meta">{product.name} · {formatPriceFen(product.priceFen)}</p>
            {order ? <p className="pricing-checkout__order-no">{order.orderNo}</p> : null}
            <button
              type="button"
              className="pricing-checkout__confirm pricing-btn pricing-btn--subtle"
              onClick={() => dismissAnd(onOpenOrders)}
            >
              查看我的订单
            </button>
            <button type="button" className="pricing-checkout__text-link" onClick={() => dismissAnd(onReturn)}>
              {returnLabel}
            </button>
          </div>
        ) : null}

        {phase === 'fulfilled' ? (
          <div className="pricing-checkout__center">
            <div className="pricing-checkout__medal"><IconCheck size={32} stroke={2.2} /></div>
            <h3>{receiptTitle(product)}</h3>
            <p className="pricing-checkout__meta">
              {product.name} · {channelLabel} · {formatPriceFen(product.priceFen)}
            </p>
            {order ? <p className="pricing-checkout__order-no">{order.orderNo}</p> : null}
            <div className="pricing-checkout__receipt-summary">
              <span>{productKind(product) === 'MEMBER' ? '会员有效至' : '当前积分余额'}</span>
              <strong>
                {productKind(product) === 'MEMBER'
                  ? membership ? formatMemberEndDate(membership.endAt) : '已开通'
                  : balance == null ? '—' : formatCredits(balance)}
              </strong>
            </div>
            <button
              type="button"
              className="pricing-checkout__confirm pricing-btn pricing-btn--solid"
              onClick={() => dismissAnd(onReturn)}
            >
              {returnLabel}
            </button>
            <div className="pricing-checkout__links">
              <button type="button" className="pricing-checkout__text-link" onClick={() => dismissAnd(onOpenOrders)}>我的订单</button>
              <span className="pricing-checkout__divider" aria-hidden="true" />
              <button type="button" className="pricing-checkout__text-link" onClick={() => dismissAnd(onOpenCredits)}>积分账单</button>
            </div>
          </div>
        ) : null}

        {phase === 'expired' ? (
          <div className="pricing-checkout__center">
            <h3>订单已过期</h3>
            <p className="pricing-checkout__meta">{product.name} · {formatPriceFen(product.priceFen)}</p>
            {order ? <p className="pricing-checkout__order-no">{order.orderNo}</p> : null}
            <button
              type="button"
              className="pricing-checkout__confirm pricing-btn pricing-btn--solid"
              onClick={() => dismissAnd()}
            >
              重新选择方案
            </button>
            <button type="button" className="pricing-checkout__text-link" onClick={() => dismissAnd(onOpenOrders)}>
              我的订单
            </button>
          </div>
        ) : null}

        {phase === 'refund' && order ? (
          <div className="pricing-checkout__center">
            <h3>{orderLabel(order)}</h3>
            <p className="pricing-checkout__meta">{product.name} · {formatPriceFen(product.priceFen)}</p>
            <p className="pricing-checkout__order-no">{order.orderNo}</p>
            <p className="pricing-checkout__desc">该订单当前不可继续支付，请在我的订单查看处理进度。</p>
            <button
              type="button"
              className="pricing-checkout__confirm pricing-btn pricing-btn--solid"
              onClick={() => dismissAnd(onOpenOrders)}
            >
              查看我的订单
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
