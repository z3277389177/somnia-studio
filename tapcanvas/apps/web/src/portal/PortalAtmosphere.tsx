import type { RefObject } from 'react'
import { StardustGlow } from '../ui/StardustGlow'

const HIGHLIGHT_CARDS = [
  '.somnia-composer',
  '.somnia-entry-card',
  '.canvas-hub-template-card:not(.canvas-hub-template-card--skeleton)',
  '.canvas-hub-card:not(.canvas-hub-card--skeleton)',
  '.asset-card',
  '.neo-tv-work-card',
  '.prompt-library-card',
  '.skill-portal-card:not(.skill-portal-card--skeleton)',
].join(', ')

export function PortalAtmosphere({ hostRef }: { hostRef: RefObject<HTMLElement> }): JSX.Element {
  return (
    <div className="tc-portal-atmosphere" aria-hidden="true">
      <div className="tc-stardust-pattern" />
      <StardustGlow hostRef={hostRef} nearSelector={HIGHLIGHT_CARDS} />
    </div>
  )
}
