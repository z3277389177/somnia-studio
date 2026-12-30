import React from 'react'
import { Portal, Title, Text, Group, Button } from '@mantine/core'
import { $ } from '../../canvas/i18n'
import { PanelCard } from '../PanelCard'
import './FeatureTour.css'

export type FeatureTourStep = {
  id: string
  target: string // data-tour key
  title: string
  description: string
}

type Rect = { left: number; top: number; width: number; height: number }

const DOCK_SELECTOR = '[data-tour="floating-nav"]'

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function getTargetElement(targetKey: string): HTMLElement | null {
  if (typeof document === 'undefined') return null
  return document.querySelector(`[data-tour="${CSS.escape(targetKey)}"]`)
}

function getTargetRect(el: HTMLElement | null): Rect | null {
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (!Number.isFinite(r.left) || !Number.isFinite(r.top) || r.width <= 0 || r.height <= 0) return null
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

function intersects(a: Rect, b: Rect | null): boolean {
  if (!b) return false
  return a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top
}

/**
 * The card sits beside the highlight where there is the most room, and never on top of the dock:
 * placements that would cover it lose to any that would not.
 */
export function computeTooltipPosition(opts: {
  highlight: Rect | null
  tooltip: { width: number; height: number }
  viewport: { width: number; height: number }
  avoid: Rect | null
  gap: number
  margin: number
}): { placement: 'right' | 'left' | 'bottom' | 'top' | 'center'; left: number; top: number } {
  const { highlight, tooltip, viewport, avoid, gap, margin } = opts
  if (!highlight) {
    return {
      placement: 'center',
      left: Math.round((viewport.width - tooltip.width) / 2),
      top: Math.round((viewport.height - tooltip.height) / 2),
    }
  }
  const candidates: Array<{ placement: 'right' | 'left' | 'bottom' | 'top'; rect: Rect; score: number }> = [
    { placement: 'right', rect: { left: highlight.left + highlight.width + gap, top: highlight.top + highlight.height / 2 - tooltip.height / 2, width: tooltip.width, height: tooltip.height },
      score: viewport.width - (highlight.left + highlight.width) - gap - margin },
    { placement: 'left', rect: { left: highlight.left - tooltip.width - gap, top: highlight.top + highlight.height / 2 - tooltip.height / 2, width: tooltip.width, height: tooltip.height },
      score: highlight.left - gap - margin },
    { placement: 'bottom', rect: { left: highlight.left + highlight.width / 2 - tooltip.width / 2, top: highlight.top + highlight.height + gap, width: tooltip.width, height: tooltip.height },
      score: viewport.height - (highlight.top + highlight.height) - gap - margin },
    { placement: 'top', rect: { left: highlight.left + highlight.width / 2 - tooltip.width / 2, top: highlight.top - tooltip.height - gap, width: tooltip.width, height: tooltip.height },
      score: highlight.top - gap - margin },
  ]
  const clear = candidates.filter((candidate) => !intersects(candidate.rect, avoid))
  const pool = clear.length ? clear : candidates
  const best = pool.sort((a, b) => b.score - a.score)[0]
  let left = clamp(best.rect.left, margin, viewport.width - tooltip.width - margin)
  let top = clamp(best.rect.top, margin, viewport.height - tooltip.height - margin)
  // A clamped card can slide onto the dock; lift it above the dock when that is where it lands.
  if (avoid && intersects({ left, top, width: tooltip.width, height: tooltip.height }, avoid)) {
    const above = avoid.top - tooltip.height - gap
    top = above >= margin ? above : clamp(avoid.top + avoid.height + gap, margin, viewport.height - tooltip.height - margin)
  }
  return { placement: best.placement, left: Math.round(left), top: Math.round(top) }
}

/** The spotlight hole: the target plus breathing room, kept inside the viewport. */
export function computeHighlight(rect: Rect, viewport: { width: number; height: number }, padding = 10): Rect {
  const left = clamp(rect.left - padding, 8, viewport.width - 16)
  const top = clamp(rect.top - padding, 8, viewport.height - 16)
  return {
    left,
    top,
    width: clamp(rect.width + padding * 2, 24, viewport.width - left - 8),
    height: clamp(rect.height + padding * 2, 24, viewport.height - top - 8),
  }
}

const rectKey = (rect: Rect | null): string => rect ? `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)},${Math.round(rect.height)}` : ''

/**
 * A spotlight tour that never gets in the way: the dimmed layer passes every click through, so the
 * highlighted control stays usable (the "+" opens the add panel mid-tour). The card is the only
 * thing that takes clicks; it avoids the bottom dock and closes on 跳过 / 完成 / Esc.
 */
export function FeatureTour(props: {
  opened: boolean
  steps: FeatureTourStep[]
  onClose: () => void
  className?: string
}) {
  const { opened, steps, onClose } = props
  const [activeIndex, setActiveIndex] = React.useState(0)
  const [highlight, setHighlight] = React.useState<Rect | null>(null)
  const [spotlight, setSpotlight] = React.useState<Rect | null>(null)
  const tooltipRef = React.useRef<HTMLDivElement | null>(null)
  const [tooltipPos, setTooltipPos] = React.useState<{ left: number; top: number } | null>(null)
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose

  React.useEffect(() => {
    if (!opened) return
    setActiveIndex(0)
  }, [opened])

  React.useEffect(() => {
    if (!opened) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [opened])

  const step = steps[activeIndex]

  React.useEffect(() => {
    if (!opened || !step) return
    try {
      getTargetElement(step.target)?.scrollIntoView?.({ block: 'center', inline: 'center' })
    } catch {
      // ignore
    }
  }, [opened, step])

  // Follow the target and the dock frame by frame: panels opening, the dock sliding, scrolls and resizes
  // all move them without any single event the card could listen to.
  React.useEffect(() => {
    if (!opened || !step) return
    let frame = 0
    let last = ''
    const tick = () => {
      const target = getTargetRect(getTargetElement(step.target))
      const dock = getTargetRect(document.querySelector(DOCK_SELECTOR))
      const tooltipSize = tooltipRef.current
        ? { width: tooltipRef.current.offsetWidth || 360, height: tooltipRef.current.offsetHeight || 160 }
        : { width: 360, height: 160 }
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const next = `${rectKey(target)}|${rectKey(dock)}|${tooltipSize.width}x${tooltipSize.height}|${viewport.width}x${viewport.height}`
      if (next !== last) {
        last = next
        setHighlight(target)
        setSpotlight(target ? computeHighlight(target, viewport) : null)
        setTooltipPos(computeTooltipPosition({ highlight: target, tooltip: tooltipSize, viewport, avoid: dock, gap: 14, margin: 12 }))
      }
      frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [opened, step])

  if (!opened || steps.length === 0 || !step) return null

  const isFirst = activeIndex === 0
  const isLast = activeIndex === steps.length - 1

  const tourClassName = ['feature-tour', props.className].filter(Boolean).join(' ')
  const hole = spotlight
    ? { x: spotlight.left, y: spotlight.top, width: spotlight.width, height: spotlight.height, rx: 14 }
    : { x: 0, y: 0, width: 0, height: 0, rx: 0 }

  return (
    <Portal className="feature-tour-portal">
      <div className={tourClassName} style={{ position: 'fixed', inset: 0, zIndex: 5000, pointerEvents: 'none' }} data-highlight={highlight ? 'true' : 'false'}>
        <svg className="feature-tour-spotlight" width="100%" height="100%" aria-hidden="true">
          <defs>
            <mask id="feature-tour-hole">
              <rect width="100%" height="100%" fill="white" />
              <rect x={hole.x} y={hole.y} width={hole.width} height={hole.height} rx={hole.rx} fill="black" />
            </mask>
          </defs>
          <rect className="feature-tour-spotlight__dim" width="100%" height="100%" mask="url(#feature-tour-hole)" />
          {highlight && <rect className="feature-tour-spotlight__ring" x={hole.x} y={hole.y} width={hole.width} height={hole.height} rx={hole.rx} />}
        </svg>

        <div
          className="feature-tour-tooltip-wrap"
          ref={tooltipRef}
          style={{ position: 'absolute', left: tooltipPos?.left ?? 0, top: tooltipPos?.top ?? 0, maxWidth: 380, width: 360 }}
        >
          <PanelCard className="feature-tour-card glass" style={{ pointerEvents: 'auto' }}>
            <Group className="feature-tour-card-header" justify="space-between" align="flex-start" gap="sm" mb={6}>
              <div className="feature-tour-card-title" style={{ minWidth: 0 }}>
                <Title className="feature-tour-title" order={6} style={{ lineHeight: 1.2 }}>
                  {step.title}
                </Title>
                <Text className="feature-tour-step" size="xs" c="dimmed">
                  {activeIndex + 1} / {steps.length}
                </Text>
              </div>
              <Button className="feature-tour-skip" size="xs" variant="subtle" onClick={onClose}>
                {$('跳过')}
              </Button>
            </Group>

            <Text className="feature-tour-description" size="sm" style={{ lineHeight: 1.55 }}>
              {step.description}
            </Text>

            <Group className="feature-tour-footer" justify="space-between" mt="md">
              <Button className="feature-tour-prev" size="xs" variant="default" disabled={isFirst} onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}>
                {$('上一个')}
              </Button>
              <Button
                className="feature-tour-next"
                size="xs"
                onClick={() => {
                  if (isLast) onClose()
                  else setActiveIndex((i) => Math.min(steps.length - 1, i + 1))
                }}
              >
                {isLast ? $('完成') : $('下一个')}
              </Button>
            </Group>
          </PanelCard>
        </div>
      </div>
    </Portal>
  )
}
