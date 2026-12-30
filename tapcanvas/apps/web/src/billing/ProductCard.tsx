import React from 'react'
import { IconCheck } from '@tabler/icons-react'
import memberCrown from './assets/member-crown.webp'
import packBasicCoin from './assets/pack-basic-coin.webp'
import packProCoins from './assets/pack-pro-coins.webp'
import type { Product } from './billingApi'
import {
  creditUnitRateLabel,
  formatCredits,
  productCardBenefits,
  productImageEstimate,
  productKind,
  productOpeningPeriod,
  productPriceSuffix,
  splitPriceFen,
} from './presentation'

type ProductCardProps = {
  product: Product
  recommended?: boolean
  current?: boolean
  guest?: boolean
  imageCredits?: number | null
  onSelect: (product: Product) => void
  onViewRights?: () => void
}

export function productArtwork(product: Product): string {
  if (productKind(product) === 'MEMBER') return memberCrown
  if (product.sku === 'pack_pro') return packProCoins
  return packBasicCoin
}

export function productCardActionLabel(product: Product, current = false, guest = false): string {
  if (guest) return '登录后购买'
  if (current) return '查看会员权益'
  if (productKind(product) === 'MEMBER') return `开通${product.name}`
  return `充值 ${formatCredits(product.baseCredits + product.bonusCredits)} 积分`
}

export function ProductCard({ product, recommended = false, current = false, guest = false, imageCredits, onSelect, onViewRights }: ProductCardProps): JSX.Element {
  const kind = productKind(product)
  const price = splitPriceFen(product.priceFen)
  const suffix = productPriceSuffix(product)
  const rateLine = kind === 'MEMBER' ? productOpeningPeriod(product) : creditUnitRateLabel(product)
  const benefits = productCardBenefits(product)
  const imageEstimate = guest ? productImageEstimate(product, imageCredits) : null
  const classes = [
    'pricing-card',
    recommended ? 'pricing-card--best' : '',
    kind === 'MEMBER' ? 'pricing-card--member' : '',
  ].filter(Boolean).join(' ')

  const handleAction = () => {
    if (current && onViewRights) {
      onViewRights()
      return
    }
    onSelect(product)
  }

  return (
    <article className={classes} data-sku={product.sku}>
      <div className="pricing-card__top">
        <div className="pricing-card__heading">
          <h2 className="pricing-card__name">
            {product.name}
            {recommended ? <span className="pricing-card__flag">推荐</span> : null}
            {current ? <span className="pricing-card__flag pricing-card__flag--current">当前</span> : null}
          </h2>
          <div className="pricing-card__price">
            <i>¥</i>{price.integer}<span>{price.fraction}</span>
            {suffix ? <small>{suffix}</small> : null}
          </div>
          <p className="pricing-card__rate">{rateLine}</p>
        </div>
        <img
          className="pricing-card__art"
          src={productArtwork(product)}
          alt=""
          width={120}
          height={112}
          draggable={false}
          decoding="async"
        />
      </div>
      <ul className="pricing-card__benefits">
        {benefits.map((item) => (
          <li key={item.text} className={item.highlight ? 'is-highlight' : undefined}>
            <IconCheck size={16} stroke={1.9} aria-hidden="true" />
            <span>{item.text}</span>
          </li>
        ))}
      </ul>
      {imageEstimate ? (
        <p className="pricing-card__rate pricing-card__estimate">约可生成 {formatCredits(imageEstimate)} 张图</p>
      ) : null}
      <button
        type="button"
        className={`pricing-card__action pricing-btn${recommended ? ' pricing-btn--solid' : ''}${kind === 'MEMBER' ? ' pricing-btn--vip' : ''}`}
        onClick={handleAction}
      >
        {productCardActionLabel(product, current, guest)}
      </button>
    </article>
  )
}
