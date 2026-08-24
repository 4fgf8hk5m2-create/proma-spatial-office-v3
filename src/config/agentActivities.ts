import { auditedAgentRouteByAgentId } from './agentRoutes'
import type { Vec3 } from '../domain/types'

export const AVERY_LIFECYCLE_V50_ID = 'avery-lifecycle-v50'

export const AVERY_LIFECYCLE_V50 = {
  id: AVERY_LIFECYCLE_V50_ID,
  agentId: 'han',
  pathId: 'portrait-column-02-03-southbound',
  fps: 30,
  cycleFrames: 620,
  phaseFrames: {
    seated: 1,
    standUp: 61,
    standingDeparture: 103,
    walk: 115,
    standingReturn: 506,
    sitDown: 524,
    seatedReturn: 566,
  },
  anchors: {
    seat: [5.5, 0.14, -10.93],
    egress1: [5.85, 0.14, -10.974],
    egress2: [6.15, 0.14, -11.012],
    standR: [6.45, 0.14, -10.9],
    laneJoin: [6.834, 0.14, -11.05],
  },
} as const satisfies {
  readonly id: string
  readonly agentId: string
  readonly pathId: string
  readonly fps: number
  readonly cycleFrames: number
  readonly phaseFrames: Readonly<Record<string, number>>
  readonly anchors: Readonly<Record<string, Vec3>>
}

export const AVERY_LIFECYCLE_EVENT_START_FRAME = AVERY_LIFECYCLE_V50.phaseFrames.standUp
export const AVERY_LIFECYCLE_EVENT_DURATION_SECONDS = (
  AVERY_LIFECYCLE_V50.cycleFrames - AVERY_LIFECYCLE_EVENT_START_FRAME + 1
) / AVERY_LIFECYCLE_V50.fps

const auditedAveryRoute = auditedAgentRouteByAgentId.get('han')
if (!auditedAveryRoute || auditedAveryRoute.pathId !== AVERY_LIFECYCLE_V50.pathId) {
  throw new Error('Avery lifecycle v50 must reuse the audited v49 portrait route')
}

/** The exact v49 lane points, kept as references instead of copied coordinates. */
export const AVERY_LIFECYCLE_V50_ROUTE_POINTS = auditedAveryRoute.waypoints.map(
  ({ position }) => position,
)
