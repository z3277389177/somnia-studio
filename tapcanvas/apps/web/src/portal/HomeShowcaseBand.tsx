import React from 'react'
import { ManagedImage } from '../domain/resource-runtime/components/ManagedImage'
import { formatShowcaseDuration, type HomeShowcaseCard } from './homeComposerModel'

export type HomeShowcaseBandProps = Readonly<{
  cards: readonly HomeShowcaseCard[]
  loading: boolean
  onNavigate: (href: string) => void
  onViewAll: () => void
}>

// 「精选与模板」横滑：门面 / 轮播 / 首页精选成片汇成一条横向卡片带，没有数据时整段不占位。
export function HomeShowcaseBand({ cards, loading, onNavigate, onViewAll }: HomeShowcaseBandProps): JSX.Element | null {
  if (!cards.length) {
    return loading ? (
      <section className="somnia-band somnia-band--showcase" aria-label="精选与模板" aria-busy="true">
        <div className="somnia-showcase__rail">
          {[1, 2, 3, 4, 5, 6].map((key) => <div className="somnia-showcase__card is-skeleton tc-portal-skeleton" aria-hidden="true" key={key} />)}
        </div>
      </section>
    ) : null
  }
  return (
    <section className="somnia-band somnia-band--showcase" aria-label="精选与模板">
      <header className="somnia-band__head">
        <h2 className="somnia-band__title">精选与模板</h2>
        <button type="button" className="somnia-band__link" onClick={onViewAll}>
          作品广场
          <span className="somnia-band__link-arrow" aria-hidden="true">›</span>
        </button>
      </header>
      <div className="somnia-showcase__rail">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            className="somnia-showcase__card"
            title={card.title}
            onClick={() => onNavigate(card.href)}
          >
            <span className="somnia-showcase__cover">
              <ManagedImage className="somnia-showcase__img" src={card.coverUrl} alt="" priority="visible" />
              <span className="somnia-showcase__tags">
                <span className="somnia-showcase__tag">{card.tag}</span>
                {card.durationSeconds !== null ? (
                  <span className="somnia-showcase__tag somnia-showcase__tag--mono">{formatShowcaseDuration(card.durationSeconds)}</span>
                ) : null}
              </span>
            </span>
            <span className="somnia-showcase__title">{card.title}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
