import { describe, expect, it } from 'vitest'

import { dampAngle, measureRoute, samplePingPongRoute } from '../src/lib/agentMovement'

describe('audited ping-pong route motion', () => {
  const route = measureRoute([
    [0, 0.14, 0],
    [0, 0.14, 2],
    [2, 0.14, 2],
  ], [0, 0.14, 0])

  it('starts at rest, reaches the destination at rest and closes without drift', () => {
    const speed = 1
    const outwardSeconds = route.total / speed
    const start = samplePingPongRoute(route, 0, 0, true, speed)
    const end = samplePingPongRoute(route, outwardSeconds, 0, true, speed)
    const closed = samplePingPongRoute(route, outwardSeconds * 2, 0, true, speed)

    expect(start.position).toEqual([0, 0.14, 0])
    expect(start.speedFactor).toBeCloseTo(0, 8)
    expect(end.position).toEqual([2, 0.14, 2])
    expect(end.speedFactor).toBeCloseTo(0, 8)
    expect(closed.position[0]).toBeCloseTo(start.position[0], 8)
    expect(closed.position[1]).toBeCloseTo(start.position[1], 8)
    expect(closed.position[2]).toBeCloseTo(start.position[2], 8)
  })

  it('freezes at the route start when motion is reduced', () => {
    const first = samplePingPongRoute(route, 0, 1.2, false)
    const later = samplePingPongRoute(route, 999, 1.2, false)
    expect(later).toEqual(first)
    expect(later.targetYaw).toBe(1.2)
  })

  it('damps across the pi boundary using the shortest turn', () => {
    const current = Math.PI - 0.05
    const target = -Math.PI + 0.05
    const result = dampAngle(current, target, 12, 1 / 60)
    expect(Math.abs(result - current)).toBeLessThan(0.05)
  })
})
