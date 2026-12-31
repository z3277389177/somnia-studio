import React from 'react'
import { ManagedImage } from '../../domain/resource-runtime/components/ManagedImage'
import { resolveSkillCoverFallback } from './skillCoverFallback'
import './SkillLogo.css'

export type SkillLogoData = {
  id: string
  key?: string
  name: string
  category?: string
  logoUrl: string | null
}

type SkillLogoProps = {
  skill: SkillLogoData
  className?: string
  priority?: 'critical' | 'visible' | 'prefetch' | 'background'
}

export function SkillLogo({ skill, className = '', priority = 'visible' }: SkillLogoProps): JSX.Element {
  const classes = `tc-skill-logo${className ? ` ${className}` : ''}`
  const fallback = React.useMemo(
    () => resolveSkillCoverFallback({ key: skill.key, name: skill.name, category: skill.category }),
    [skill.key, skill.name, skill.category],
  )
  const candidates = React.useMemo(
    () => [skill.logoUrl, fallback.coverUrl].filter((url): url is string => Boolean(url && url.trim())),
    [skill.logoUrl, fallback.coverUrl],
  )
  const [candidateIndex, setCandidateIndex] = React.useState(0)

  React.useEffect(() => {
    setCandidateIndex(0)
  }, [skill.logoUrl, fallback.coverUrl])

  const src = candidates[candidateIndex] ?? ''
  const style = {
    '--tc-skill-logo-from': fallback.from,
    '--tc-skill-logo-to': fallback.to,
  } as React.CSSProperties

  return (
    <span
      className={`${classes}${src ? ' tc-skill-logo--cover' : ' tc-skill-logo--initial'}`}
      style={style}
      role={src ? undefined : 'img'}
      aria-label={src ? undefined : skill.name}
    >
      <span className="tc-skill-logo__initial" aria-hidden="true">{fallback.initial}</span>
      {src ? (
        <ManagedImage
          key={src}
          className="tc-skill-logo__img"
          src={src}
          alt=""
          priority={priority}
          onError={() => setCandidateIndex((index) => index + 1)}
        />
      ) : null}
    </span>
  )
}
