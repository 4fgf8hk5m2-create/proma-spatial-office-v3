import { distanceBetween } from '../domain/transforms'
import type { PathEdge, PathGraph, PathNode, PathNodeId, PathResult, Vec3 } from '../domain/types'

interface Neighbor {
  readonly nodeId: PathNodeId
  readonly edge: PathEdge
}

export interface PathfindingOptions {
  readonly minimumWidth?: number
  readonly edgeAllowed?: (edge: PathEdge) => boolean
}

export interface GraphAudit {
  readonly valid: boolean
  readonly errors: readonly string[]
  readonly isolatedNodeIds: readonly PathNodeId[]
}

export function buildAdjacency(graph: PathGraph): ReadonlyMap<PathNodeId, readonly Neighbor[]> {
  const adjacency = new Map<PathNodeId, Neighbor[]>()
  for (const node of graph.nodes) adjacency.set(node.id, [])

  for (const edge of graph.edges) {
    adjacency.get(edge.from)?.push({ nodeId: edge.to, edge })
    if (edge.bidirectional) adjacency.get(edge.to)?.push({ nodeId: edge.from, edge })
  }

  for (const neighbors of adjacency.values()) {
    neighbors.sort((left, right) => (
      left.nodeId.localeCompare(right.nodeId) || left.edge.id.localeCompare(right.edge.id)
    ))
  }

  return adjacency
}

export function findPath(
  graph: PathGraph,
  startId: PathNodeId,
  goalId: PathNodeId,
  options: PathfindingOptions = {},
): PathResult {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))
  const start = nodeById.get(startId)
  const goal = nodeById.get(goalId)
  if (!start || !goal) return missingPathResult()
  if (startId === goalId) {
    return { found: true, nodeIds: [startId], edgeIds: [], points: [start.position], totalCost: 0, visitedCount: 1 }
  }

  const adjacency = buildAdjacency(graph)
  const minimumWidth = options.minimumWidth ?? 0
  const open = new Set<PathNodeId>([startId])
  const cameFrom = new Map<PathNodeId, { nodeId: PathNodeId; edgeId: string }>()
  const gScore = new Map<PathNodeId, number>([[startId, 0]])
  const fScore = new Map<PathNodeId, number>([[startId, distanceBetween(start.position, goal.position)]])
  let visitedCount = 0

  while (open.size > 0) {
    const currentId = [...open].sort((left, right) => {
      const scoreDifference = (fScore.get(left) ?? Number.POSITIVE_INFINITY) - (fScore.get(right) ?? Number.POSITIVE_INFINITY)
      return scoreDifference || left.localeCompare(right)
    })[0]

    open.delete(currentId)
    visitedCount += 1

    if (currentId === goalId) {
      return reconstructPath(nodeById, graph.edges, cameFrom, startId, goalId, gScore.get(goalId) ?? 0, visitedCount)
    }

    for (const neighbor of adjacency.get(currentId) ?? []) {
      if (neighbor.edge.width < minimumWidth || options.edgeAllowed?.(neighbor.edge) === false) continue
      const tentativeScore = (gScore.get(currentId) ?? Number.POSITIVE_INFINITY) + neighbor.edge.cost
      if (tentativeScore >= (gScore.get(neighbor.nodeId) ?? Number.POSITIVE_INFINITY)) continue

      cameFrom.set(neighbor.nodeId, { nodeId: currentId, edgeId: neighbor.edge.id })
      gScore.set(neighbor.nodeId, tentativeScore)
      const neighborNode = nodeById.get(neighbor.nodeId)
      if (!neighborNode) continue
      fScore.set(neighbor.nodeId, tentativeScore + distanceBetween(neighborNode.position, goal.position))
      open.add(neighbor.nodeId)
    }
  }

  return { ...missingPathResult(), visitedCount }
}

function reconstructPath(
  nodeById: ReadonlyMap<PathNodeId, PathNode>,
  edges: readonly PathEdge[],
  cameFrom: ReadonlyMap<PathNodeId, { nodeId: PathNodeId; edgeId: string }>,
  startId: PathNodeId,
  goalId: PathNodeId,
  totalCost: number,
  visitedCount: number,
): PathResult {
  const nodeIds: PathNodeId[] = [goalId]
  const edgeIds: string[] = []
  let current = goalId

  while (current !== startId) {
    const previous = cameFrom.get(current)
    if (!previous) return missingPathResult()
    nodeIds.unshift(previous.nodeId)
    edgeIds.unshift(previous.edgeId)
    current = previous.nodeId
  }

  const edgeIdSet = new Set(edges.map((edge) => edge.id))
  if (edgeIds.some((edgeId) => !edgeIdSet.has(edgeId))) return missingPathResult()

  return {
    found: true,
    nodeIds,
    edgeIds,
    points: nodeIds.map((nodeId) => nodeById.get(nodeId)?.position).filter((point): point is Vec3 => Boolean(point)),
    totalCost,
    visitedCount,
  }
}

function missingPathResult(): PathResult {
  return { found: false, nodeIds: [], edgeIds: [], points: [], totalCost: Number.POSITIVE_INFINITY, visitedCount: 0 }
}

export function findPathOrThrow(
  graph: PathGraph,
  startId: PathNodeId,
  goalId: PathNodeId,
  options?: PathfindingOptions,
): PathResult {
  const result = findPath(graph, startId, goalId, options)
  if (!result.found) throw new Error(`No path from ${startId} to ${goalId}`)
  return result
}

export function nearestPathNode(graph: PathGraph, position: Vec3, kinds?: readonly PathNode['kind'][]): PathNode | null {
  const candidates = kinds ? graph.nodes.filter((node) => kinds.includes(node.kind)) : graph.nodes
  return candidates.reduce<PathNode | null>((nearest, candidate) => {
    if (!nearest) return candidate
    return distanceBetween(candidate.position, position) < distanceBetween(nearest.position, position) ? candidate : nearest
  }, null)
}

export function auditPathGraph(graph: PathGraph): GraphAudit {
  const errors: string[] = []
  const nodeIds = new Set<string>()
  const edgeIds = new Set<string>()

  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) errors.push(`Duplicate path node id: ${node.id}`)
    nodeIds.add(node.id)
  }

  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) errors.push(`Duplicate path edge id: ${edge.id}`)
    edgeIds.add(edge.id)
    if (!nodeIds.has(edge.from)) errors.push(`Edge ${edge.id} has missing from node: ${edge.from}`)
    if (!nodeIds.has(edge.to)) errors.push(`Edge ${edge.id} has missing to node: ${edge.to}`)
    if (!Number.isFinite(edge.cost) || edge.cost <= 0) errors.push(`Edge ${edge.id} has invalid cost`)
    if (!Number.isFinite(edge.width) || edge.width <= 0) errors.push(`Edge ${edge.id} has invalid width`)
  }

  const adjacency = buildAdjacency(graph)
  const isolatedNodeIds = graph.nodes.filter((node) => (adjacency.get(node.id)?.length ?? 0) === 0).map((node) => node.id)
  if (isolatedNodeIds.length > 0) errors.push(`Isolated path nodes: ${isolatedNodeIds.join(', ')}`)

  return { valid: errors.length === 0, errors, isolatedNodeIds }
}
