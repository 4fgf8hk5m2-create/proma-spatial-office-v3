import { normalizeAngle, yawFacingPoint } from '../domain/transforms'
import type { Vec3 } from '../domain/types'

export interface RouteMetrics {
  readonly points: readonly Vec3[]
  readonly lengths: readonly number[]
  readonly total: number
}

export interface MovementSample {
  readonly position: Vec3
  readonly targetYaw: number
  readonly gait: number
  readonly speedFactor: number
  readonly reverse: boolean
}

export function measureRoute(points: readonly Vec3[], fallback: Vec3): RouteMetrics {
  const measuredPoints = points.length > 0 ? points : [fallback]
  const lengths: number[] = []
  let total = 0

  for (let index = 1; index < measuredPoints.length; index += 1) {
    const length = Math.hypot(
      measuredPoints[index][0] - measuredPoints[index - 1][0],
      measuredPoints[index][1] - measuredPoints[index - 1][1],
      measuredPoints[index][2] - measuredPoints[index - 1][2],
    )
    lengths.push(length)
    total += length
  }

  return { points: measuredPoints, lengths, total }
}

export function samplePingPongRoute(
  route: RouteMetrics,
  elapsed: number,
  fallbackYaw: number,
  animated: boolean,
  speedMetresPerSecond = 0.72,
): MovementSample {
  const first = route.points[0] ?? [0, 0, 0]
  if (!animated || route.total <= 0 || route.points.length < 2) {
    return { position: first, targetYaw: fallbackYaw, gait: 0, speedFactor: 0, reverse: false }
  }

  const outwardSeconds = route.total / Math.max(speedMetresPerSecond, 0.001)
  const cycle = positiveModulo(elapsed / outwardSeconds, 2)
  const reverse = cycle >= 1
  const legProgress = reverse ? 2 - cycle : cycle
  // A cosine profile brings the avatar to rest before it reverses direction.
  const easedProgress = (1 - Math.cos(Math.PI * legProgress)) / 2
  const speedFactor = Math.abs(Math.sin(Math.PI * legProgress))
  const position = sampleDistance(route, route.total * easedProgress)
  const directionDistance = Math.min(route.total, Math.max(0.04, route.total * 0.01))
  const facingPoint = sampleDistance(
    route,
    Math.max(0, Math.min(route.total, route.total * easedProgress + (reverse ? -directionDistance : directionDistance))),
  )

  return {
    position,
    targetYaw: distanceSquared(position, facingPoint) > 1e-10
      ? yawFacingPoint(position, facingPoint)
      : fallbackYaw,
    gait: Math.sin(elapsed * 7.6) * speedFactor,
    speedFactor,
    reverse,
  }
}

export function dampAngle(current: number, target: number, responsiveness: number, delta: number): number {
  const difference = normalizeAngle(target - current)
  const alpha = 1 - Math.exp(-Math.max(0, responsiveness) * Math.max(0, delta))
  return normalizeAngle(current + difference * alpha)
}

function sampleDistance(route: RouteMetrics, requestedDistance: number): Vec3 {
  let distance = Math.max(0, Math.min(route.total, requestedDistance))
  let segmentIndex = 0
  while (segmentIndex < route.lengths.length - 1 && distance > route.lengths[segmentIndex]) {
    distance -= route.lengths[segmentIndex]
    segmentIndex += 1
  }

  const start = route.points[segmentIndex]
  const end = route.points[segmentIndex + 1] ?? start
  const segmentLength = route.lengths[segmentIndex] ?? 0
  const alpha = segmentLength > 0 ? distance / segmentLength : 0
  return [
    start[0] + (end[0] - start[0]) * alpha,
    start[1] + (end[1] - start[1]) * alpha,
    start[2] + (end[2] - start[2]) * alpha,
  ]
}

function positiveModulo(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus
}

function distanceSquared(left: Vec3, right: Vec3): number {
  const dx = right[0] - left[0]
  const dy = right[1] - left[1]
  const dz = right[2] - left[2]
  return dx * dx + dy * dy + dz * dz
}
