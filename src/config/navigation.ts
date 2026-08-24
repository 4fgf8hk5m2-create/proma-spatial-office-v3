import { agentAssignments } from './agents'
import { AUDITED_AGENT_ROUTE_CONFIGS } from './agentRoutes'
import { workspaces } from './workspaces'
import { workstations } from './workstations'
import {
  agentRouteNodeId,
  mainPathNodeId,
  workstationApproachNodeId,
  workspaceAccessNodeId,
  workspaceHubNodeId,
} from '../domain/ids'
import { distanceBetween } from '../domain/transforms'
import type { PathEdge, PathEdgeKind, PathGraph, PathNode, PathNodeId, Vec3 } from '../domain/types'
import { findPath } from '../lib/pathfinding'

export const PATH_WIDTHS = {
  main: 1.8,
  department: 1.2,
  workstationApproach: 0.9,
} as const

const nodes = new Map<PathNodeId, PathNode>()
const edges: PathEdge[] = []
const edgeKeys = new Set<string>()

function addNode(node: PathNode): PathNode {
  const existing = nodes.get(node.id)
  if (existing) return existing
  nodes.set(node.id, node)
  return node
}

function addMainNode(x: number, z: number): PathNode {
  return addNode({
    id: mainPathNodeId(x, z),
    position: [x, 0.14, z],
    kind: 'main',
    clearance: PATH_WIDTHS.main / 2,
  })
}

function addEdge(from: PathNode, to: PathNode, kind: PathEdgeKind, width: number): void {
  const key = [from.id, to.id].sort().join('<->')
  if (edgeKeys.has(key)) return
  edgeKeys.add(key)
  edges.push({
    id: `edge:${edges.length.toString().padStart(3, '0')}:${kind}`,
    from: from.id,
    to: to.id,
    kind,
    width,
    cost: distanceBetween(from.position, to.position),
    bidirectional: true,
  })
}

function addMainLine(points: readonly (readonly [number, number])[]): void {
  const lineNodes = points.map(([x, z]) => addMainNode(x, z))
  for (let index = 1; index < lineNodes.length; index += 1) {
    addEdge(lineNodes[index - 1], lineNodes[index], 'main', PATH_WIDTHS.main)
  }
}

const innerVerticalZ = [-16, -10.2, -5.1, 0, 5.1, 10.2, 16] as const
const outerVerticalZ = [-16, -5.1, 0, 5.1, 16] as const

for (const x of [-11, 11] as const) addMainLine(innerVerticalZ.map((z) => [x, z] as const))
addMainLine(([-16, -10.2, -5.1, -2.2] as const).map((z) => [0, z] as const))
addMainLine(([2.2, 5.1, 10.2, 16] as const).map((z) => [0, z] as const))
for (const x of [-22, 22] as const) addMainLine(outerVerticalZ.map((z) => [x, z] as const))
for (const z of [-16, -5.1, 5.1, 16] as const) {
  addMainLine(([-22, -11, 0, 11, 22] as const).map((x) => [x, z] as const))
}

// The former z=0 cross-campus edge ran through the WorldMonitor wall,
// the portrait wall and the Proma hub. Two 1.8m bypasses keep the graph
// redundant while preserving a 2.2m centerline offset from the hub.
addMainLine([[-11, 0], [-10.4, 0], [-10.4, 2.2], [-3.8, 2.2], [0, 2.2], [3.6, 2.2], [3.6, 0], [11, 0]])
addMainLine([[-11, 0], [-10.4, 0], [-10.4, -2.2], [0, -2.2], [3.6, -2.2], [3.6, 0], [11, 0]])

for (const workspace of workspaces) {
  const corridorX = Math.abs(workspace.center[0] + 11) <= Math.abs(workspace.center[0] - 11) ? -11 : 11
  const entryDirection = Math.sign(corridorX - workspace.center[0])
  const mainNode = addMainNode(corridorX, workspace.center[2])
  const accessNode = addNode({
    id: workspaceAccessNodeId(workspace.id),
    position: [workspace.center[0] + entryDirection * (workspace.size[0] / 2 - 0.15), 0.14, workspace.center[2]],
    kind: 'department',
    clearance: PATH_WIDTHS.department / 2,
    workspaceId: workspace.id,
    label: `${workspace.label}入口`,
  })
  const hubNode = addNode({
    id: workspaceHubNodeId(workspace.id),
    position: workspace.id === 'ceo'
      ? [workspace.center[0] + 3, 0.14, workspace.center[2]]
      : [workspace.center[0], 0.14, workspace.center[2]],
    kind: 'department',
    clearance: PATH_WIDTHS.department / 2,
    workspaceId: workspace.id,
    label: `${workspace.label}中央通道`,
  })

  addEdge(mainNode, accessNode, 'department', PATH_WIDTHS.department)
  addEdge(accessNode, hubNode, 'department', PATH_WIDTHS.department)

  for (const workstation of workstations.filter((item) => item.workspaceId === workspace.id)) {
    const approachNode = addNode({
      id: workstationApproachNodeId(workstation.id),
      position: workstation.anchors.approach.worldPosition,
      kind: 'workstation-approach',
      clearance: PATH_WIDTHS.workstationApproach / 2,
      workspaceId: workspace.id,
      workstationId: workstation.id,
      label: `${workspace.shortLabel} ${workstation.slot} 接近点`,
    })
    if (workspace.id === 'ceo') {
      const turnNode = addNode({
        id: `${workstationApproachNodeId(workstation.id)}:east-turn`,
        position: [workspace.center[0] + 3, 0.14, approachNode.position[2]],
        kind: 'department',
        clearance: PATH_WIDTHS.department / 2,
        workspaceId: workspace.id,
        label: `${workspace.shortLabel} 单桌东侧转向点`,
      })
      addEdge(hubNode, turnNode, 'department', PATH_WIDTHS.department)
      addEdge(turnNode, approachNode, 'workstation-approach', PATH_WIDTHS.workstationApproach)
    } else {
      addEdge(hubNode, approachNode, 'workstation-approach', PATH_WIDTHS.workstationApproach)
    }
  }
}

function addLandmark(id: PathNodeId, label: string, position: Vec3, connection: PathNode): void {
  const node = addNode({ id, label, position, kind: 'landmark', clearance: PATH_WIDTHS.department / 2 })
  addEdge(connection, node, 'department', PATH_WIDTHS.department)
}

const hubNorthBypass = addMainNode(-3.8, 2.2)
addLandmark('landmark:proma-hub', 'Proma 调度中枢北侧停靠点', [-3.8, 0.14, 1.9], hubNorthBypass)

function addAgentRoute(
  agentId: string,
  waypoints: readonly { readonly name: string; readonly position: Vec3 }[],
  kind: PathEdgeKind,
  width: number,
): void {
  const routeNodes = waypoints.map(({ name, position }) => addNode({
    id: agentRouteNodeId(agentId, name),
    label: `${agentId} ${name}`,
    position,
    kind: kind === 'main' ? 'main' : 'department',
    clearance: width / 2,
  }))
  for (let index = 1; index < routeNodes.length; index += 1) {
    addEdge(routeNodes[index - 1], routeNodes[index], kind, width)
  }
}

// The approved 1.40m standard desk leaves a verified 1.25m single-file lane.
for (const route of AUDITED_AGENT_ROUTE_CONFIGS) {
  addAgentRoute(route.agentId, route.waypoints, 'department', route.width)
}
export const NAVIGATION_KEEP_OUTS = [
  { id: 'proma-hub', shape: 'circle', center: [-3.8, 0] as const, radius: 1.65 },
  { id: 'worldmonitor-wall', shape: 'box', min: [-9.78, -0.55] as const, max: [-3.82, 0.55] as const },
  { id: 'portrait-wall', shape: 'box', min: [-3.0, -0.55] as const, max: [2.98, 0.55] as const },
] as const

export const campusPathGraph: PathGraph = {
  nodes: [...nodes.values()],
  edges,
}

export const pathNodeById: ReadonlyMap<PathNodeId, PathNode> = new Map(
  campusPathGraph.nodes.map((node) => [node.id, node]),
)

export const activeAgentRoutes = agentAssignments
  .filter((assignment) => assignment.pose === 'walk')
  .map((assignment) => {
    const startId = assignment.routeStartId
    const route = findPath(campusPathGraph, startId, assignment.destinationId, { minimumWidth: 0.9 })
    return { agentId: assignment.id, startId, destinationId: assignment.destinationId, route }
  })
  .filter((item) => item.startId !== item.destinationId)

export function getAgentRoute(agentId: string) {
  const assignment = agentAssignments.find((item) => item.id === agentId)
  if (!assignment) return null
  const startId = assignment.routeStartId
  return findPath(campusPathGraph, startId, assignment.destinationId, { minimumWidth: 0.9 })
}
