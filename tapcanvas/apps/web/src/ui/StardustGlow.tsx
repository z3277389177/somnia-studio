import { useEffect, useRef, type RefObject } from 'react'
import './stardust.css'

const PROXIMITY = 14
const sampleOffsets = [[0, 0], [-PROXIMITY, 0], [PROXIMITY, 0], [0, -PROXIMITY], [0, PROXIMITY]]

type StardustGlowProps = {
  hostRef: RefObject<HTMLElement>
  nearSelector?: string
}

export function StardustGlow({ hostRef, nearSelector }: StardustGlowProps): JSX.Element {
  const glowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const glow = glowRef.current
    const host = hostRef.current
    if (!host || !glow) return

    const motion = window.matchMedia('(any-hover: hover) and (prefers-reduced-motion: no-preference)')
    let frame = 0
    let point = { x: 0, y: 0 }
    let near: Element | null = null

    function highlight(card: Element | null): void {
      if (card === near) return
      near?.removeAttribute('data-stardust-near')
      card?.setAttribute('data-stardust-near', '')
      near = card
    }

    const hide = (): void => {
      cancelAnimationFrame(frame)
      frame = 0
      glow.removeAttribute('data-visible')
      highlight(null)
    }

    const move = (event: PointerEvent): void => {
      if (event.pointerType === 'touch' || !motion.matches) return
      point = { x: event.clientX, y: event.clientY }
      if (frame) return

      frame = requestAnimationFrame(() => {
        frame = 0
        const { x, y } = point
        const { left, top } = host.getBoundingClientRect()
        if (nearSelector) {
          let card: Element | null = null
          for (const [dx, dy] of sampleOffsets) {
            card = document.elementFromPoint(x + dx, y + dy)?.closest(nearSelector) ?? null
            if (card && host.contains(card)) break
            card = null
          }
          highlight(card)
        }
        // 仅移动定尺寸光晕，不重新栅格化全屏星纹或画布视口。
        glow.style.transform = `translate3d(${x - left}px, ${y - top}px, 0) translate(-50%, -50%)`
        glow.setAttribute('data-visible', '')
      })
    }

    host.addEventListener('pointermove', move, { passive: true })
    host.addEventListener('pointerleave', hide)
    host.addEventListener('pointercancel', hide)
    window.addEventListener('blur', hide)
    motion.addEventListener('change', hide)

    return () => {
      hide()
      host.removeEventListener('pointermove', move)
      host.removeEventListener('pointerleave', hide)
      host.removeEventListener('pointercancel', hide)
      window.removeEventListener('blur', hide)
      motion.removeEventListener('change', hide)
    }
  }, [hostRef, nearSelector])

  return <div ref={glowRef} className="tc-stardust-glow" aria-hidden="true" />
}
