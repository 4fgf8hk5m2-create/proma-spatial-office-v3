import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import gsap from 'gsap'
import { MENU_CLOSE_SECONDS, MENU_OPEN_SCALE, MENU_OPEN_SECONDS, shouldPlayMenuMotion } from '../adapters/menuMotion'

export type GrowOrigin = 'down' | 'up' | 'right'

export function useGrowMenu(
  open: boolean,
  menuRef: RefObject<HTMLElement | null>,
  origin: GrowOrigin = 'down',
) {
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (open) setShown(true)
  }, [open])

  useLayoutEffect(() => {
    if (!shown) return undefined

    const riseY = origin === 'up' ? 14 : 0
    const riseX = origin === 'right' ? 16 : 0
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const play = () => {
      const node = menuRef.current
      if (!node) return false
      gsap.killTweensOf(node)
      if (open) {
        if (!shouldPlayMenuMotion(reduceMotion)) {
          gsap.set(node, { autoAlpha: 1, scale: 1, x: 0, y: 0 })
          return true
        }
        gsap.fromTo(node,
          { autoAlpha: 0, scale: MENU_OPEN_SCALE, x: riseX, y: riseY },
          { autoAlpha: 1, scale: 1, x: 0, y: 0, duration: MENU_OPEN_SECONDS, ease: 'power3.out' },
        )
        return true
      }
      if (!shouldPlayMenuMotion(reduceMotion)) {
        setShown(false)
        return true
      }
      gsap.to(node, {
        autoAlpha: 0,
        scale: MENU_OPEN_SCALE,
        x: riseX,
        y: riseY,
        duration: MENU_CLOSE_SECONDS,
        ease: 'power3.in',
        onComplete: () => setShown(false),
      })
      return true
    }

    if (play()) return undefined
    const frame = window.requestAnimationFrame(() => {
      play()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open, shown, origin, menuRef])

  return shown
}
