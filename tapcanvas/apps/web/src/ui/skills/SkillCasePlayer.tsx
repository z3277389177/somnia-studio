import React from 'react'
import { IconArrowRight, IconBookmark, IconBookmarkFilled, IconPlayerPlay } from '@tabler/icons-react'
import { ManagedImage } from '../../domain/resource-runtime/components/ManagedImage'
import type { BuiltinSopSkillCase } from './builtinSopSkills'
import './SkillCasePlayer.css'

export type SkillCasePlayerProps = {
  skillName: string
  cases: readonly BuiltinSopSkillCase[]
  favorited: boolean
  favoriteBusy?: boolean
  onToggleFavorite: () => void
  onBringToChat: (caseItem: BuiltinSopSkillCase) => void
}

export function SkillCasePlayer({
  skillName,
  cases,
  favorited,
  favoriteBusy = false,
  onToggleFavorite,
  onBringToChat,
}: SkillCasePlayerProps): JSX.Element | null {
  const [activeIndex, setActiveIndex] = React.useState(0)

  React.useEffect(() => {
    setActiveIndex(0)
  }, [cases])

  if (!cases.length) return null
  const active = cases[Math.min(activeIndex, cases.length - 1)] ?? cases[0]

  return (
    <section className="skill-case-player" aria-label={`${skillName} 代表案例`}>
      <header className="skill-case-player__head">
        <div className="skill-case-player__heading">
          <span className="skill-case-player__eyebrow">代表案例</span>
          <strong className="skill-case-player__title">{active.title}</strong>
        </div>
        <span className="skill-case-player__count">{activeIndex + 1} / {cases.length}</span>
      </header>

      <div className="skill-case-player__stage">
        {active.mediaKind === 'video' ? (
          <video
            key={active.id}
            className="skill-case-player__video"
            src={active.mediaUrl}
            poster={active.posterUrl}
            controls
            muted
            loop
            playsInline
          />
        ) : (
          <ManagedImage
            key={active.id}
            className="skill-case-player__image"
            src={active.mediaUrl}
            alt={active.title}
            priority="visible"
          />
        )}
        {active.mediaKind === 'video' ? (
          <span className="skill-case-player__media-badge"><IconPlayerPlay size={12} aria-hidden="true" />视频案例</span>
        ) : null}
      </div>

      <p className="skill-case-player__summary">{active.summary}</p>
      <ul className="skill-case-player__notes" aria-label="工艺说明">
        {active.craftNotes.map((note, index) => <li key={index}>{note}</li>)}
      </ul>

      <div className="skill-case-player__thumbs" role="tablist" aria-label="切换案例">
        {cases.map((caseItem, index) => {
          const selected = index === activeIndex
          return (
            <button
              key={caseItem.id}
              className={`skill-case-player__thumb${selected ? ' is-active' : ''}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={caseItem.title}
              onClick={() => setActiveIndex(index)}
            >
              <ManagedImage
                className="skill-case-player__thumb-image"
                src={caseItem.posterUrl || caseItem.mediaUrl}
                alt=""
                priority="prefetch"
              />
              <span className="skill-case-player__thumb-label">{caseItem.title}</span>
            </button>
          )
        })}
      </div>

      <footer className="skill-case-player__actions">
        <button className="skill-case-player__primary" type="button" onClick={() => onBringToChat(active)}>
          <IconArrowRight className="skill-case-player__action-icon" size={15} aria-hidden="true" />
          <span>带入新对话</span>
        </button>
        <button
          className={`skill-case-player__favorite${favorited ? ' is-active' : ''}`}
          type="button"
          aria-pressed={favorited}
          disabled={favoriteBusy}
          onClick={onToggleFavorite}
        >
          {favorited
            ? <IconBookmarkFilled className="skill-case-player__action-icon" size={15} aria-hidden="true" />
            : <IconBookmark className="skill-case-player__action-icon" size={15} aria-hidden="true" />}
          <span>{favorited ? '已收藏' : '收藏'}</span>
        </button>
      </footer>
    </section>
  )
}
