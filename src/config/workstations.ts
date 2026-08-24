import { agentAssignments } from './agents'
import { workspaces } from './workspaces'
import { createWorkstationId } from '../domain/ids'
import {
  composeTransform,
  matrixToTransform,
  matrixYaw,
  multiplyMatrices,
  transformPoint,
  yawFacingPoint,
} from '../domain/transforms'
import {
  WORKSTATION_ANCHOR_NAMES,
  WORKSTATION_SLOTS,
  type AgentAssignment,
  type SpatialAnchor,
  type Transform3D,
  type WorkstationAnchorName,
  type WorkstationConfig,
  type WorkstationId,
  type WorkspaceId,
} from '../domain/types'
export {
  STANDARD_WORKSTATION_COLUMN_LANE_WIDTH_M,
  STANDARD_WORKSTATION_COLUMN_PITCH_M,
  STANDARD_WORKSTATION_DESK_WIDTH_M,
} from './workstationStandards'

export const WORKSTATION_LAYOUT_2X3 = [
  [-2.65, -1.55, 0],
  [0, -1.55, 0],
  [2.65, -1.55, 0],
  [-2.65, 1.55, Math.PI],
  [0, 1.55, Math.PI],
  [2.65, 1.55, Math.PI],
] as const satisfies readonly (readonly [number, number, number])[]

export const VISIBLE_WORKSTATION_COUNT = 55
export const WORKSTATION_INSTANCE_CAPACITY = 60
export const RESERVED_WORKSTATION_INSTANCE_IDS = [1, 2, 3, 4, 5] as const

const screenPosition = [0, 1.32, -0.2] as const
const standLeftPosition = [-1.18, 0.02, 0.58] as const
const standRightPosition = [1.18, 0.02, 0.58] as const

export const WORKSTATION_LOCAL_ANCHORS: Readonly<Record<WorkstationAnchorName, Transform3D>> = {
  seat: { position: [0, 0.02, 0.88], yaw: 0 },
  screenLook: { position: screenPosition, yaw: Math.PI },
  keyboardL: { position: [-0.23, 0.91, 0.14], yaw: 0 },
  keyboardR: { position: [0.23, 0.91, 0.14], yaw: 0 },
  standL: { position: standLeftPosition, yaw: yawFacingPoint(standLeftPosition, screenPosition) },
  standR: { position: standRightPosition, yaw: yawFacingPoint(standRightPosition, screenPosition) },
  approach: { position: [0, 0.02, 1.35], yaw: 0 },
  cameraFocus: { position: [0, 1.1, 0.15], yaw: 0 },
}

export const CEO_WORKSTATION_LOCAL_ANCHORS: Readonly<Record<WorkstationAnchorName, Transform3D>> = {
  seat: { position: [0, 0.025, 0.82], yaw: 0 },
  screenLook: { position: [0, 1.105, -0.178], yaw: Math.PI },
  keyboardL: { position: [-0.16, 0.81, 0.13], yaw: 0 },
  keyboardR: { position: [0.16, 0.81, 0.13], yaw: 0 },
  standL: { position: [-0.95, 0.025, 0.7], yaw: yawFacingPoint([-0.95, 0.025, 0.7], [0, 1.105, -0.178]) },
  standR: { position: [0.95, 0.025, 0.7], yaw: yawFacingPoint([0.95, 0.025, 0.7], [0, 1.105, -0.178]) },
  approach: { position: [0, 0.025, 1.55], yaw: 0 },
  cameraFocus: { position: [0, 0.9, 0.18], yaw: 0 },
}

const occupantsByWorkstation = new Map<WorkstationId, readonly AgentAssignment[]>()
for (const assignment of agentAssignments) {
  const existing = occupantsByWorkstation.get(assignment.workstationId) ?? []
  occupantsByWorkstation.set(assignment.workstationId, [...existing, assignment])
}

function createAnchors(
  workstationWorldMatrix: WorkstationConfig['worldMatrix'],
  localAnchors: Readonly<Record<WorkstationAnchorName, Transform3D>> = WORKSTATION_LOCAL_ANCHORS,
): WorkstationConfig['anchors'] {
  const anchorEntries = WORKSTATION_ANCHOR_NAMES.map((name) => {
    const localTransform = localAnchors[name]
    const localMatrix = composeTransform(localTransform)
    const worldMatrix = multiplyMatrices(workstationWorldMatrix, localMatrix)
    const anchor: SpatialAnchor = {
      name,
      localTransform,
      localMatrix,
      worldMatrix,
      worldPosition: transformPoint(worldMatrix, [0, 0, 0]),
      worldYaw: matrixYaw(worldMatrix),
    }
    return [name, anchor] as const
  })

  return Object.fromEntries(anchorEntries) as unknown as WorkstationConfig['anchors']
}

export const workstations: readonly WorkstationConfig[] = workspaces.flatMap((workspace, workspaceIndex) => {
  const visibleLayout = workspace.id === 'ceo'
    ? WORKSTATION_LAYOUT_2X3.slice(0, 1)
    : WORKSTATION_LAYOUT_2X3
  return visibleLayout.map(([localX, localZ, yaw], slotIndex) => {
    const slot = WORKSTATION_SLOTS[slotIndex]
    const id = createWorkstationId(workspace.id, slot)
    const localTransform = workspace.id === 'ceo'
      ? { position: [0, 0, -0.4] as const, yaw: Math.PI }
      : { position: [localX, 0.04, localZ] as const, yaw }
    const localMatrix = composeTransform(localTransform)
    const worldMatrix = multiplyMatrices(workspace.worldMatrix, localMatrix)
    const assignments = occupantsByWorkstation.get(id) ?? []

    return {
      id,
      instanceId: workspaceIndex * WORKSTATION_LAYOUT_2X3.length + slotIndex,
      workspaceId: workspace.id,
      slot,
      role: workspace.workstationRoles[slotIndex],
      localTransform,
      localMatrix,
      worldTransform: matrixToTransform(worldMatrix),
      worldMatrix,
      anchors: createAnchors(
        worldMatrix,
        workspace.id === 'ceo' ? CEO_WORKSTATION_LOCAL_ANCHORS : WORKSTATION_LOCAL_ANCHORS,
      ),
      occupancy: {
        state: assignments.length > 0 ? 'occupied' : 'idle',
        agentId: assignments[0]?.id ?? null,
      },
    } satisfies WorkstationConfig
  })
})

export const workstationById: ReadonlyMap<WorkstationId, WorkstationConfig> = new Map(
  workstations.map((item) => [item.id, item]),
)

export const workstationsByWorkspaceId: ReadonlyMap<WorkspaceId, readonly WorkstationConfig[]> = new Map(
  workspaces.map((workspace) => [
    workspace.id,
    workstations.filter((workstation) => workstation.workspaceId === workspace.id),
  ]),
)

/** Canonical 0..59 Blender/R3F instance contract; CEO slots 02..06 stay reserved holes. */
export const workstationIdByInstanceId: readonly (WorkstationId | null)[] = Array.from(
  { length: WORKSTATION_INSTANCE_CAPACITY },
  (_, instanceId) => workstations.find((item) => item.instanceId === instanceId)?.id ?? null,
)

/** Dense runtime picking order used by InstancedMesh, which renders only 55 visible desks. */
export const workstationIdByRenderInstanceId: readonly WorkstationId[] = workstations.map((item) => item.id)

export const workstationInstanceIdById: ReadonlyMap<WorkstationId, number> = new Map(
  workstations.map((item) => [item.id, item.instanceId]),
)

export function getWorkstation(workstationId: WorkstationId): WorkstationConfig {
  const found = workstationById.get(workstationId)
  if (!found) throw new Error(`Unknown workstation: ${workstationId}`)
  return found
}

export function resolveAgentAnchor(assignment: AgentAssignment): SpatialAnchor {
  return getWorkstation(assignment.workstationId).anchors[assignment.anchor]
}
