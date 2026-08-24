import { agentRouteNodeId } from '../domain/ids'
import type { PathNodeId, Vec3 } from '../domain/types'
import { STANDARD_WORKSTATION_COLUMN_LANE_WIDTH_M } from './workstationStandards'

export interface AuditedAgentRouteConfig {
  readonly pathId: string
  readonly sourceLanePathId?: string
  readonly agentId: 'proma' | 'han' | 'tang'
  readonly mode: 'ping-pong'
  readonly width: number
  readonly collisionRadius: number
  readonly capacity: 1
  readonly waypoints: readonly { readonly name: string; readonly position: Vec3 }[]
  readonly destinationId: PathNodeId
}

export const AUDITED_AGENT_ROUTE_CONFIGS: readonly AuditedAgentRouteConfig[] = [
  {
    pathId: 'dispatch-to-proma-core-north-bypass-v49',
    sourceLanePathId: 'dispatch-column-01-02-northbound',
    agentId: 'proma',
    mode: 'ping-pong',
    // The route-level width is the 1.25m bottleneck in the department aisle;
    // its north-bypass/main-corridor segments are physically 1.8m wide.
    width: STANDARD_WORKSTATION_COLUMN_LANE_WIDTH_M,
    collisionRadius: 0.47,
    capacity: 1,
    waypoints: [
      { name: 'south', position: [-17.825, 0.14, -3] },
      { name: 'mid', position: [-17.825, 0.14, 0] },
      { name: 'north', position: [-17.825, 0.14, 3] },
      { name: 'perimeter', position: [-12.2, 0.14, 3] },
      { name: 'west-spine', position: [-11, 0.14, 3] },
      { name: 'west-portal', position: [-11, 0.14, 0] },
      { name: 'bypass-west', position: [-10.4, 0.14, 0] },
      { name: 'bypass-northwest', position: [-10.4, 0.14, 2.2] },
      { name: 'bypass-hub', position: [-3.8, 0.14, 2.2] },
      { name: 'hub-approach', position: [-3.8, 0.14, 1.9] },
    ],
    destinationId: agentRouteNodeId('proma', 'hub-approach'),
  },
  {
    pathId: 'portrait-column-02-03-southbound',
    agentId: 'han',
    mode: 'ping-pong',
    width: STANDARD_WORKSTATION_COLUMN_LANE_WIDTH_M,
    collisionRadius: 0.47,
    capacity: 1,
    waypoints: [
      { name: 'north', position: [6.834, 0.14, -8.15] },
      { name: 'mid', position: [6.834, 0.14, -9.825] },
      { name: 'south', position: [6.834, 0.14, -11.5] },
    ],
    destinationId: agentRouteNodeId('han', 'south'),
  },
  {
    pathId: 'qa-column-02-03-northbound',
    agentId: 'tang',
    mode: 'ping-pong',
    width: STANDARD_WORKSTATION_COLUMN_LANE_WIDTH_M,
    collisionRadius: 0.47,
    capacity: 1,
    waypoints: [
      { name: 'south', position: [6.825, 0.14, 7] },
      { name: 'mid', position: [6.825, 0.14, 9.35] },
      { name: 'north', position: [6.825, 0.14, 11.7] },
    ],
    destinationId: agentRouteNodeId('tang', 'north'),
  },
] as const

export const auditedAgentRouteByAgentId = new Map(
  AUDITED_AGENT_ROUTE_CONFIGS.map((route) => [route.agentId, route]),
)
