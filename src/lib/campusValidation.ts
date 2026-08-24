import { agentAssignments } from '../config/agents'
import { AUDITED_AGENT_ROUTE_CONFIGS } from '../config/agentRoutes'
import { campusPathGraph, NAVIGATION_KEEP_OUTS } from '../config/navigation'
import { workspaces } from '../config/workspaces'
import {
  RESERVED_WORKSTATION_INSTANCE_IDS,
  VISIBLE_WORKSTATION_COUNT,
  WORKSTATION_INSTANCE_CAPACITY,
  workstations,
} from '../config/workstations'
import { STANDARD_WORKSTATION_DESK_WIDTH_M } from '../config/workstationStandards'
import { agentRouteNodeId, workstationApproachNodeId } from '../domain/ids'
import {
  angleBetween,
  distanceBetween,
  forwardFromMatrix,
  inverseTransformPoint,
  multiplyMatrices,
  subtractVectors,
} from '../domain/transforms'
import {
  WORKSPACE_IDS,
  WORKSTATION_ANCHOR_NAMES,
  type AgentAssignment,
  type Mat4,
  type PathEdge,
  type PathGraph,
  type Vec3,
  type WorkstationConfig,
  type WorkspaceConfig,
  type WorkspaceId,
} from '../domain/types'
import { auditPathGraph, findPath, nearestPathNode } from './pathfinding'

export type ValidationSeverity = 'error' | 'warning'

export interface CampusValidationIssue {
  readonly code: string
  readonly severity: ValidationSeverity
  readonly message: string
  readonly entityId?: string
}

export interface CampusValidationMetrics {
  readonly workspaceCount: number
  readonly workstationCount: number
  readonly occupiedWorkstationCount: number
  readonly agentCount: number
  readonly pathNodeCount: number
  readonly pathEdgeCount: number
  readonly movingRouteCount: number
}

export interface CampusValidationReport {
  readonly valid: boolean
  readonly issues: readonly CampusValidationIssue[]
  readonly metrics: CampusValidationMetrics
}

export interface CampusValidationInput {
  readonly workspaces: readonly WorkspaceConfig[]
  readonly workstations: readonly WorkstationConfig[]
  readonly assignments: readonly AgentAssignment[]
  readonly pathGraph: PathGraph
}

const EXPECTED_CENTERS: Readonly<Record<WorkspaceId, Vec3>> = {
  ceo: [-16.5, 0.08, -10.2],
  situation: [-5.5, 0.08, -10.2],
  portrait: [5.5, 0.08, -10.2],
  'extension-a': [16.5, 0.08, -10.2],
  dispatch: [-16.5, 0.08, 0],
  operations: [16.5, 0.08, 0],
  institution: [-16.5, 0.08, 10.2],
  kreport: [-5.5, 0.08, 10.2],
  qa: [5.5, 0.08, 10.2],
  'extension-b': [16.5, 0.08, 10.2],
}

const MATRIX_TOLERANCE = 1e-8
const FACING_TOLERANCE_RADIANS = Math.PI / 180
const PATH_SAMPLE_INTERVAL = 0.05
const WALKER_SAFETY_MARGIN = 0.08

export function validateCampus(input: CampusValidationInput): CampusValidationReport {
  const issues: CampusValidationIssue[] = []
  const addError = (code: string, message: string, entityId?: string) => {
    issues.push({ code, severity: 'error', message, entityId })
  }

  validateWorkspaceCatalog(input.workspaces, addError)
  validateWorkstationCatalog(input.workspaces, input.workstations, addError)
  validateOccupancy(input.workspaces, input.workstations, input.assignments, addError)
  validatePathing(input.pathGraph, input.workstations, input.assignments, addError)

  const movingRouteCount = input.assignments.filter((assignment) => assignment.pose === 'walk').length

  return {
    valid: issues.every((issue) => issue.severity !== 'error'),
    issues,
    metrics: {
      workspaceCount: input.workspaces.length,
      workstationCount: input.workstations.length,
      occupiedWorkstationCount: input.workstations.filter((item) => item.occupancy.state === 'occupied').length,
      agentCount: input.assignments.length,
      pathNodeCount: input.pathGraph.nodes.length,
      pathEdgeCount: input.pathGraph.edges.length,
      movingRouteCount,
    },
  }
}

export function validateDefaultCampus(): CampusValidationReport {
  return validateCampus({ workspaces, workstations, assignments: agentAssignments, pathGraph: campusPathGraph })
}

export function assertCampusValid(input?: CampusValidationInput): CampusValidationReport {
  const report = input ? validateCampus(input) : validateDefaultCampus()
  if (!report.valid) {
    const details = report.issues.map((issue) => `[${issue.code}] ${issue.message}`).join('\n')
    throw new Error(`Campus validation failed:\n${details}`)
  }
  return report
}

function validateWorkspaceCatalog(
  items: readonly WorkspaceConfig[],
  addError: (code: string, message: string, entityId?: string) => void,
): void {
  if (items.length !== WORKSPACE_IDS.length) {
    addError('workspace.count', `Expected ${WORKSPACE_IDS.length} workspaces, received ${items.length}`)
  }

  const seen = new Set<WorkspaceId>()
  for (const workspace of items) {
    if (seen.has(workspace.id)) addError('workspace.duplicate-id', `Duplicate workspace id ${workspace.id}`, workspace.id)
    seen.add(workspace.id)
    if (!WORKSPACE_IDS.includes(workspace.id)) addError('workspace.unknown-id', `Unexpected workspace id ${workspace.id}`, workspace.id)
    if (workspace.size[0] !== 9 || workspace.size[1] !== 7.8) {
      addError('workspace.size', `${workspace.id} must be 9.0 x 7.8 metres`, workspace.id)
    }
    const expectedCenter = EXPECTED_CENTERS[workspace.id]
    if (distanceBetween(workspace.center, expectedCenter) > MATRIX_TOLERANCE) {
      addError('workspace.center', `${workspace.id} center does not match the locked campus plan`, workspace.id)
    }
  }

  for (const expectedId of WORKSPACE_IDS) {
    if (!seen.has(expectedId)) addError('workspace.missing-id', `Missing workspace ${expectedId}`, expectedId)
  }
}

function validateWorkstationCatalog(
  workspaceItems: readonly WorkspaceConfig[],
  workstationItems: readonly WorkstationConfig[],
  addError: (code: string, message: string, entityId?: string) => void,
): void {
  if (workstationItems.length !== VISIBLE_WORKSTATION_COUNT) {
    addError('workstation.count', `Expected exactly ${VISIBLE_WORKSTATION_COUNT} visible workstations, received ${workstationItems.length}`)
  }

  const ids = new Set<string>()
  const instanceIds = new Set<number>()
  const workspaceById = new Map(workspaceItems.map((workspace) => [workspace.id, workspace]))

  for (const workstation of workstationItems) {
    if (ids.has(workstation.id)) addError('workstation.duplicate-id', `Duplicate workstation id ${workstation.id}`, workstation.id)
    if (instanceIds.has(workstation.instanceId)) {
      addError('workstation.duplicate-instance-id', `Duplicate instanceId ${workstation.instanceId}`, workstation.id)
    }
    ids.add(workstation.id)
    instanceIds.add(workstation.instanceId)

    const workspace = workspaceById.get(workstation.workspaceId)
    if (!workspace) {
      addError('workstation.workspace', `${workstation.id} references a missing workspace`, workstation.id)
      continue
    }

    const expectedWorldMatrix = multiplyMatrices(workspace.worldMatrix, workstation.localMatrix)
    if (!matricesNearlyEqual(expectedWorldMatrix, workstation.worldMatrix)) {
      addError('workstation.matrix', `${workstation.id} world matrix is not workspace * local matrix`, workstation.id)
    }

    for (const anchorName of WORKSTATION_ANCHOR_NAMES) {
      const anchor = workstation.anchors[anchorName]
      if (!anchor) {
        addError('anchor.missing', `${workstation.id} is missing ${anchorName}`, workstation.id)
        continue
      }
      const expectedAnchorWorldMatrix = multiplyMatrices(workstation.worldMatrix, anchor.localMatrix)
      if (!matricesNearlyEqual(expectedAnchorWorldMatrix, anchor.worldMatrix)) {
        addError('anchor.matrix', `${workstation.id}/${anchorName} is not derived from the workstation matrix`, workstation.id)
      }
    }

    validateAnchorFacing(workstation, addError)
  }

  for (const workspace of workspaceItems) {
    const count = workstationItems.filter((workstation) => workstation.workspaceId === workspace.id).length
    const expectedCount = workspace.id === 'ceo' ? 1 : 6
    if (count !== expectedCount) {
      addError('workstation.workspace-count', `${workspace.id} has ${count} visible workstations instead of ${expectedCount}`, workspace.id)
    }
  }

  const reservedIds = new Set<number>(RESERVED_WORKSTATION_INSTANCE_IDS)
  const expectedInstanceIds = Array.from(
    { length: WORKSTATION_INSTANCE_CAPACITY },
    (_, index) => index,
  ).filter((instanceId) => !reservedIds.has(instanceId))
  if (expectedInstanceIds.some((instanceId) => !instanceIds.has(instanceId))) {
    addError('workstation.instance-sequence', 'instanceId mapping must preserve 0 and 6 through 59, with CEO slots 1 through 5 reserved')
  }
  if (RESERVED_WORKSTATION_INSTANCE_IDS.some((instanceId) => instanceIds.has(instanceId))) {
    addError('workstation.reserved-instance', 'CEO reserved instanceIds 1 through 5 must not render or accept picking')
  }
}

function validateAnchorFacing(
  workstation: WorkstationConfig,
  addError: (code: string, message: string, entityId?: string) => void,
): void {
  const screen = workstation.anchors.screenLook.worldPosition
  for (const anchorName of ['seat', 'standL', 'standR', 'approach'] as const) {
    const anchor = workstation.anchors[anchorName]
    const facing = forwardFromMatrix(anchor.worldMatrix)
    const rawTowardScreen = subtractVectors(screen, anchor.worldPosition)
    const towardScreen: Vec3 = [rawTowardScreen[0], 0, rawTowardScreen[2]]
    const angle = angleBetween(facing, towardScreen)
    if (angle > FACING_TOLERANCE_RADIANS) {
      addError(
        'anchor.facing',
        `${workstation.id}/${anchorName} misses screen by ${(angle * 180 / Math.PI).toFixed(2)} degrees`,
        workstation.id,
      )
    }
  }
}

function validateOccupancy(
  workspaceItems: readonly WorkspaceConfig[],
  workstationItems: readonly WorkstationConfig[],
  assignments: readonly AgentAssignment[],
  addError: (code: string, message: string, entityId?: string) => void,
): void {
  const workstationById = new Map(workstationItems.map((workstation) => [workstation.id, workstation]))
  const assignmentsByWorkstation = new Map<string, AgentAssignment[]>()
  const agentIds = new Set<string>()

  for (const assignment of assignments) {
    if (agentIds.has(assignment.id)) addError('occupancy.duplicate-agent', `Duplicate agent id ${assignment.id}`, assignment.id)
    agentIds.add(assignment.id)
    const workstation = workstationById.get(assignment.workstationId)
    if (!workstation) {
      addError('occupancy.missing-workstation', `${assignment.id} references ${assignment.workstationId}`, assignment.id)
      continue
    }
    if (workstation.workspaceId !== assignment.workspaceId) {
      addError('occupancy.workspace-mismatch', `${assignment.id} workspace does not match its workstation`, assignment.id)
    }
    const existing = assignmentsByWorkstation.get(assignment.workstationId) ?? []
    assignmentsByWorkstation.set(assignment.workstationId, [...existing, assignment])
  }

  for (const workstation of workstationItems) {
    const occupants = assignmentsByWorkstation.get(workstation.id) ?? []
    if (occupants.length > 1) {
      addError('occupancy.collision', `${workstation.id} has ${occupants.length} assigned agents`, workstation.id)
    }
    const expectedAgentId = occupants[0]?.id ?? null
    if (workstation.occupancy.agentId !== expectedAgentId) {
      addError('occupancy.agent-link', `${workstation.id} occupancy link is out of sync`, workstation.id)
    }
    const expectedState = occupants.length > 0 ? 'occupied' : 'idle'
    if (workstation.occupancy.state !== expectedState) {
      addError('occupancy.state', `${workstation.id} should be ${expectedState}`, workstation.id)
    }
  }

  for (const workspace of workspaceItems) {
    const actualOccupancy = assignments.filter((assignment) => assignment.workspaceId === workspace.id).length
    if (actualOccupancy !== workspace.initialOccupancy) {
      addError(
        'occupancy.initial-count',
        `${workspace.id} expected ${workspace.initialOccupancy} initial agents, received ${actualOccupancy}`,
        workspace.id,
      )
    }
  }

  for (const extensionId of ['extension-a', 'extension-b'] as const) {
    if (assignments.some((assignment) => assignment.workspaceId === extensionId)) {
      addError('occupancy.extension-not-empty', `${extensionId} must start empty`, extensionId)
    }
  }

  const operationsCount = assignments.filter((assignment) => assignment.workspaceId === 'operations').length
  if (operationsCount !== 2) addError('occupancy.operations-count', `operations must start with 2 agents, received ${operationsCount}`)
  if (!assignments.some((assignment) => assignment.workspaceId === 'ceo' && assignment.role === '主席')) {
    addError('occupancy.ceo-chair', 'CEO workspace must include the chairman assignment', 'ceo')
  }
}

function validatePathing(
  pathGraph: PathGraph,
  workstationItems: readonly WorkstationConfig[],
  assignments: readonly AgentAssignment[],
  addError: (code: string, message: string, entityId?: string) => void,
): void {
  const audit = auditPathGraph(pathGraph)
  for (const error of audit.errors) addError('path.graph', error)

  const centralMainNode = nearestPathNode(pathGraph, [0, 0.14, 0], ['main'])
  if (!centralMainNode) {
    addError('path.central-node', 'Path graph has no central main node')
    return
  }

  const nodeIds = new Set(pathGraph.nodes.map((node) => node.id))
  const auditedRouteByAgentId = new Map(AUDITED_AGENT_ROUTE_CONFIGS.map((route) => [route.agentId, route]))
  for (const workstation of workstationItems) {
    const approachNodeId = workstationApproachNodeId(workstation.id)
    const result = findPath(pathGraph, centralMainNode.id, approachNodeId, { minimumWidth: 0.9 })
    if (!result.found) addError('path.workstation-unreachable', `${workstation.id} is unreachable`, workstation.id)
  }

  for (const assignment of assignments) {
    const startId = assignment.routeStartId
    const routeMoves = startId !== assignment.destinationId
    if (assignment.pose === 'walk' && (!routeMoves || assignment.routeMode !== 'ping-pong')) {
      addError('path.walker-route-mode', `${assignment.id} must have a moving ping-pong route`, assignment.id)
    }
    if (assignment.pose === 'walk') {
      const audited = auditedRouteByAgentId.get(assignment.id as 'proma' | 'han' | 'tang')
      if (!audited) {
        addError('path.walker-route-audit', `${assignment.id} has no audited route configuration`, assignment.id)
      } else if (
        assignment.routeId !== audited.pathId
        || assignment.routeMode !== audited.mode
        || assignment.routeStartId !== agentRouteNodeId(audited.agentId, audited.waypoints[0].name)
        || assignment.destinationId !== audited.destinationId
        || Math.abs(assignment.collisionRadius - audited.collisionRadius) > 1e-8
      ) {
        addError('path.walker-route-audit', `${assignment.id} route metadata differs from its audited configuration`, assignment.id)
      }
    }
    if (assignment.pose !== 'walk' && (routeMoves || assignment.routeMode !== 'stationary')) {
      addError('path.stationary-route-mode', `${assignment.id} must remain on a stationary route`, assignment.id)
    }
    if (!nodeIds.has(startId)) {
      addError('path.start-missing', `${assignment.id} route start is missing: ${startId}`, assignment.id)
      continue
    }
    if (!nodeIds.has(assignment.destinationId)) {
      addError('path.destination-missing', `${assignment.id} destination is missing: ${assignment.destinationId}`, assignment.id)
      continue
    }
    const result = findPath(pathGraph, startId, assignment.destinationId, { minimumWidth: 0.9 })
    if (!result.found) addError('path.agent-unreachable', `${assignment.id} has no route to its destination`, assignment.id)
    if (startId !== assignment.destinationId && result.edgeIds.length < 2) {
      addError('path.agent-not-segmented', `${assignment.id} moving route must contain multiple audited segments`, assignment.id)
    }
    if (assignment.pose === 'walk') {
      for (const edgeId of result.edgeIds) {
        const edge = pathGraph.edges.find((candidate) => candidate.id === edgeId)
        const collision = edge
          ? edgeSweptFurnitureCollision(edge, pathGraph, workstationItems, assignment.collisionRadius)
          : null
        if (collision) {
          addError('path.walker-clearance', `${assignment.id}/${edgeId} lacks clearance at ${collision}`, assignment.id)
          break
        }
      }
    }
  }

  for (const edge of pathGraph.edges) {
    const expectedMinimum = edge.kind === 'main' ? 1.8 : edge.kind === 'department' ? 1.2 : 0.9
    if (edge.width < expectedMinimum) {
      addError('path.width', `${edge.id} is ${edge.width}m, expected at least ${expectedMinimum}m`, edge.id)
    }
    const collision = edgeFurnitureCollision(edge, pathGraph, workstationItems)
    if (collision) {
      addError('path.furniture-collision', `${edge.id} intersects ${collision}`, edge.id)
    }
    const keepOut = edgeKeepOutCollision(edge, pathGraph)
    if (keepOut) addError('path.keep-out-collision', `${edge.id} intersects ${keepOut}`, edge.id)
  }
}

function edgeSweptFurnitureCollision(
  edge: PathEdge,
  pathGraph: PathGraph,
  workstationItems: readonly WorkstationConfig[],
  collisionRadius: number,
): string | null {
  const nodeById = new Map(pathGraph.nodes.map((node) => [node.id, node]))
  const start = nodeById.get(edge.from)?.position
  const end = nodeById.get(edge.to)?.position
  if (!start || !end) return null

  const length = distanceBetween(start, end)
  const samples = Math.max(2, Math.ceil(length / PATH_SAMPLE_INTERVAL))
  for (let sample = 0; sample <= samples; sample += 1) {
    const alpha = sample / samples
    const point: Vec3 = [
      start[0] + (end[0] - start[0]) * alpha,
      start[1] + (end[1] - start[1]) * alpha,
      start[2] + (end[2] - start[2]) * alpha,
    ]
    for (const workstation of workstationItems) {
      const local = inverseTransformPoint(workstation.worldTransform, point)
      const inflation = collisionRadius + WALKER_SAFETY_MARGIN
      if (
        Math.abs(local[0]) < STANDARD_WORKSTATION_DESK_WIDTH_M / 2 + inflation
        && local[2] > -0.65 - inflation
        && local[2] < 1.24 + inflation
      ) return workstation.id
    }
  }
  return null
}

function edgeKeepOutCollision(edge: PathEdge, pathGraph: PathGraph): string | null {
  const nodeById = new Map(pathGraph.nodes.map((node) => [node.id, node]))
  const start = nodeById.get(edge.from)?.position
  const end = nodeById.get(edge.to)?.position
  if (!start || !end) return null

  for (const keepOut of NAVIGATION_KEEP_OUTS) {
    if (keepOut.shape === 'circle') {
      if (distancePointToSegment2D(keepOut.center, start, end) < keepOut.radius - 1e-6) return keepOut.id
    } else if (segmentIntersectsBox2D(start, end, keepOut.min, keepOut.max)) {
      return keepOut.id
    }
  }
  return null
}

function distancePointToSegment2D(point: readonly [number, number], start: Vec3, end: Vec3): number {
  const dx = end[0] - start[0]
  const dz = end[2] - start[2]
  const lengthSquared = dx * dx + dz * dz
  if (lengthSquared <= 1e-12) return Math.hypot(point[0] - start[0], point[1] - start[2])
  const alpha = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[2]) * dz) / lengthSquared))
  return Math.hypot(point[0] - (start[0] + dx * alpha), point[1] - (start[2] + dz * alpha))
}

function segmentIntersectsBox2D(
  start: Vec3,
  end: Vec3,
  min: readonly [number, number],
  max: readonly [number, number],
): boolean {
  const steps = Math.max(2, Math.ceil(Math.hypot(end[0] - start[0], end[2] - start[2]) / PATH_SAMPLE_INTERVAL))
  for (let index = 0; index <= steps; index += 1) {
    const alpha = index / steps
    const x = start[0] + (end[0] - start[0]) * alpha
    const z = start[2] + (end[2] - start[2]) * alpha
    if (x >= min[0] && x <= max[0] && z >= min[1] && z <= max[1]) return true
  }
  return false
}

function edgeFurnitureCollision(
  edge: PathEdge,
  pathGraph: PathGraph,
  workstationItems: readonly WorkstationConfig[],
): string | null {
  const nodeById = new Map(pathGraph.nodes.map((node) => [node.id, node]))
  const start = nodeById.get(edge.from)?.position
  const end = nodeById.get(edge.to)?.position
  if (!start || !end) return null

  const length = distanceBetween(start, end)
  const samples = Math.max(2, Math.ceil(length / PATH_SAMPLE_INTERVAL))
  for (let sample = 0; sample <= samples; sample += 1) {
    const alpha = sample / samples
    const point: Vec3 = [
      start[0] + (end[0] - start[0]) * alpha,
      start[1] + (end[1] - start[1]) * alpha,
      start[2] + (end[2] - start[2]) * alpha,
    ]
    for (const workstation of workstationItems) {
      if (pointInsideFurnitureFootprint(point, workstation)) return workstation.id
    }
  }
  return null
}

function pointInsideFurnitureFootprint(point: Vec3, workstation: WorkstationConfig): boolean {
  const local = inverseTransformPoint(workstation.worldTransform, point)
  // The v49 standard kit returns to the approved 1.40m desktop. The chair is
  // narrower, so 0.72m is the conservative horizontal furniture half-width.
  return Math.abs(local[0]) < STANDARD_WORKSTATION_DESK_WIDTH_M / 2 + 0.02
    && local[2] > -0.65
    && local[2] < 1.24
}

function matricesNearlyEqual(left: Mat4, right: Mat4): boolean {
  return left.every((value, index) => Math.abs(value - right[index]) <= MATRIX_TOLERANCE)
}
