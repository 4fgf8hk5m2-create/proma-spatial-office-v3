import { useLayoutEffect, useRef, type RefObject } from 'react'
import gsap from 'gsap'
import type { FocusId } from '../domain'

type HudNavOrbProps = {
  readonly navRef: RefObject<HTMLElement | null>
  readonly focus: FocusId
}

type OrbMetrics = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

function visibleActiveControl(nav: HTMLElement): HTMLElement | null {
  for (const layout of nav.querySelectorAll<HTMLElement>('.hud-nav-layout')) {
    if (getComputedStyle(layout).display === 'none') continue
    return layout.querySelector<HTMLElement>('.is-active')
  }
  return null
}

function orbMetrics(nav: HTMLElement, target: HTMLElement): OrbMetrics {
  const navBox = nav.getBoundingClientRect()
  const box = target.getBoundingClientRect()
  const height = Math.max(box.height + 10, 46)
  const width = Math.max(box.width + 8, height)
  return {
    x: box.left - navBox.left + box.width / 2 - width / 2,
    y: box.top - navBox.top + box.height / 2 - height / 2,
    width,
    height,
  }
}

function sameMetrics(a: OrbMetrics | null, b: OrbMetrics) {
  if (!a) return false
  return Math.abs(a.x - b.x) < 0.5
    && Math.abs(a.y - b.y) < 0.5
    && Math.abs(a.width - b.width) < 0.5
    && Math.abs(a.height - b.height) < 0.5
}

/**
 * Sliding glass lens for workspace nav. Painted highlights only — no extra
 * backdrop-filter, so the four HUD glass roots stay the only blur surfaces.
 *
 * Resize observers must not live in the focus effect: observing re-fires
 * immediately and was snapping the hop to the destination in one frame.
 */
export function HudNavOrb({ navRef, focus }: HudNavOrbProps) {
  const orbRef = useRef<HTMLSpanElement>(null)
  const firstPaintRef = useRef(true)
  const motionRef = useRef<gsap.core.Timeline | null>(null)
  const lastMetricsRef = useRef<OrbMetrics | null>(null)
  const placeRef = useRef<(animate: boolean) => void>(() => {})

  placeRef.current = (animate: boolean) => {
    const nav = navRef.current
    const orb = orbRef.current
    if (!nav || !orb) return

    const target = visibleActiveControl(nav)
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const instant = reduceMotion || !animate
    motionRef.current?.kill()

    if (!target) {
      motionRef.current = gsap.timeline().to(orb, {
        autoAlpha: 0,
        duration: instant ? 0 : 0.16,
        ease: 'power2.out',
        overwrite: 'auto',
      })
      return
    }

    const next = orbMetrics(nav, target)
    if (sameMetrics(lastMetricsRef.current, next) && Number(gsap.getProperty(orb, 'autoAlpha')) > 0.9) {
      return
    }

    const from = lastMetricsRef.current
    const canHop = Boolean(from) && !instant && !sameMetrics(from, next)
    gsap.set(orb, { display: 'block', transformOrigin: '50% 50%' })

    if (!canHop) {
      gsap.set(orb, { ...next, autoAlpha: 1, scale: instant ? 1 : 0.78 })
      lastMetricsRef.current = next
      if (!instant) {
        motionRef.current = gsap.timeline({ overwrite: 'auto' }).to(orb, {
          scale: 1,
          y: next.y,
          autoAlpha: 1,
          duration: 0.32,
          ease: 'back.out(1.7)',
        })
      }
      return
    }

    const travel = Math.abs(next.x - from!.x)
    const lift = Math.min(11, Math.max(6, travel * 0.12))
    gsap.set(orb, { ...from, autoAlpha: 1 })
    lastMetricsRef.current = next
    motionRef.current = gsap.timeline({ overwrite: 'auto' })
      .to(orb, {
        scale: 1.14,
        y: from!.y - lift,
        duration: 0.16,
        ease: 'power2.out',
      }, 0)
      .to(orb, {
        x: next.x,
        width: next.width,
        height: next.height,
        autoAlpha: 1,
        duration: 0.42,
        ease: 'power3.inOut',
      }, 0)
      .to(orb, {
        y: next.y,
        scale: 1,
        duration: 0.26,
        ease: 'power2.out',
      }, 0.2)
  }

  useLayoutEffect(() => {
    const animate = !firstPaintRef.current
    firstPaintRef.current = false
    placeRef.current(animate)
  }, [focus])

  useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return

    let armed = false
    const snap = () => {
      if (!armed) return
      if (motionRef.current?.isActive()) return
      placeRef.current(false)
    }

    window.addEventListener('resize', snap)
    const observer = new ResizeObserver(snap)
    observer.observe(nav)
    const arm = window.requestAnimationFrame(() => {
      armed = true
    })

    return () => {
      window.cancelAnimationFrame(arm)
      window.removeEventListener('resize', snap)
      observer.disconnect()
    }
  }, [navRef])

  return <span ref={orbRef} className="hud-nav-orb" aria-hidden="true" />
}
