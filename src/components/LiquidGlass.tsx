import { createElement, useRef, type ElementType, type HTMLAttributes, type ReactNode } from 'react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'

type LiquidGlassProps = HTMLAttributes<HTMLElement> & {
  as?: ElementType
  children: ReactNode
  density?: 'navigation' | 'standard' | 'dense'
}

/**
 * One of the four root-level glass surfaces. Child controls deliberately do not
 * create additional backdrop-filter layers.
 */
export function LiquidGlass({
  as: Component = 'div',
  children,
  className = '',
  density = 'standard',
  ...props
}: LiquidGlassProps) {
  const surfaceRef = useRef<HTMLElement>(null)

  useGSAP(() => {
    const surface = surfaceRef.current
    if (!surface) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const xTo = gsap.quickTo(surface, '--shine-x', { duration: reducedMotion ? 0 : 0.24, ease: 'power2.out' })
    const yTo = gsap.quickTo(surface, '--shine-y', { duration: reducedMotion ? 0 : 0.24, ease: 'power2.out' })

    const handlePointerMove = (event: PointerEvent) => {
      if (reducedMotion) return
      const bounds = surface.getBoundingClientRect()
      xTo(event.clientX - bounds.left)
      yTo(event.clientY - bounds.top)
    }
    const handlePointerEnter = () => surface.setAttribute('data-reflecting', 'true')
    const handlePointerLeave = () => surface.removeAttribute('data-reflecting')

    surface.addEventListener('pointermove', handlePointerMove, { passive: true })
    surface.addEventListener('pointerenter', handlePointerEnter, { passive: true })
    surface.addEventListener('pointerleave', handlePointerLeave, { passive: true })
    return () => {
      surface.removeEventListener('pointermove', handlePointerMove)
      surface.removeEventListener('pointerenter', handlePointerEnter)
      surface.removeEventListener('pointerleave', handlePointerLeave)
    }
  }, { scope: surfaceRef })

  return createElement(Component, {
    ...props,
    ref: surfaceRef,
    className: `liquid-glass-root ${className}`.trim(),
    'data-density': density,
  }, children)
}
