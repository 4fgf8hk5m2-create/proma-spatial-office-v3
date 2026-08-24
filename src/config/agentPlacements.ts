import { agentAssignmentById } from './agents'
import { campusPathGraph } from './navigation'
import { getWorkstation } from './workstations'
import { yawFacingPoint } from '../domain/transforms'
import type { AgentAssignment, PathResult, SpatialAnchor, WorkstationConfig } from '../domain/types'
import { findPath } from '../lib/pathfinding'

export interface ResolvedAgentPlacement {
  readonly assignment: AgentAssignment
  readonly workstation: WorkstationConfig
  readonly anchor: SpatialAnchor
  readonly position: SpatialAnchor['worldPosition']
  readonly yaw: number
  readonly route: PathResult
}

export function resolveAgentPlacement(agent: string | AgentAssignment): ResolvedAgentPlacement {
  const assignment = typeof agent === 'string' ? agentAssignmentById.get(agent) : agent
  if (!assignment) throw new Error(`Unknown agent: ${agent}`)

  const workstation = getWorkstation(assignment.workstationId)
  const anchor = workstation.anchors[assignment.anchor]
  const startId = assignment.routeStartId
  const route = findPath(campusPathGraph, startId, assignment.destinationId, { minimumWidth: 0.9 })
  const routeStart = route.points[0]
  const routeNext = route.points[1]
  const position = assignment.pose === 'walk' && routeStart ? routeStart : anchor.worldPosition
  const yaw = assignment.pose === 'walk' && routeStart && routeNext
    ? yawFacingPoint(routeStart, routeNext)
    : anchor.worldYaw

  return {
    assignment,
    workstation,
    anchor,
    position,
    yaw,
    route,
  }
}
