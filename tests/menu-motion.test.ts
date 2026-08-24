import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { MENU_OPEN_SCALE, shouldPlayMenuMotion } from '../src/adapters/menuMotion'

describe('menu grow motion', () => {
  it('skips grow/shrink when the user asked to reduce motion', () => {
    expect(shouldPlayMenuMotion(false)).toBe(true)
    expect(shouldPlayMenuMotion(true)).toBe(false)
    expect(MENU_OPEN_SCALE).toBe(0.72)
  })

  it('grows personnel, top-nav, and @ menus from the trigger', () => {
    const hud = readFileSync(path.join(process.cwd(), 'src/components/HudShell.tsx'), 'utf8')
    const hook = readFileSync(path.join(process.cwd(), 'src/hooks/useGrowMenu.ts'), 'utf8')
    expect(hud).toContain('hud-staff-menu')
    expect(hud).toContain('useGrowMenu')
    expect(hud).toContain('mentionShown')
    expect(hud).toContain('hud-inspector-motion')
    expect(hud).toContain("useGrowMenu(inspectorOpen, inspectorRef, 'right')")
    expect(hook).toContain("origin === 'right'")
  })
})
