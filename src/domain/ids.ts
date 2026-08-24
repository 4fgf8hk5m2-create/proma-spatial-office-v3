import type { PathNodeId, WorkstationId, WorkstationSlot, WorkspaceId } from './types'

export function createWorkstationId(workspaceId: WorkspaceId, slot: WorkstationSlot): WorkstationId {
  return `${workspaceId}-ws-${slot}`
}

export function workstationApproachNodeId(workstationId: WorkstationId): PathNodeId {
  return `workstation:${workstationId}:approach`
}

function coordinateToken(value: number): string {
  return value.toFixed(2).replace('-', 'm').replace('.', 'p')
}

export function mainPathNodeId(x: number, z: number): PathNodeId {
  return `main:x${coordinateToken(x)}:z${coordinateToken(z)}`
}

export function agentRouteNodeId(agentId: string, waypoint: string): PathNodeId {
  return `agent-route:${agentId}:${waypoint}`
}

export function workspaceAccessNodeId(workspaceId: WorkspaceId): PathNodeId {
  return `workspace:${workspaceId}:access`
}

export function workspaceHubNodeId(workspaceId: WorkspaceId): PathNodeId {
  return `workspace:${workspaceId}:hub`
}
