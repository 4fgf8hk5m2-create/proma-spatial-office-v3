import { describe, expect, it } from 'vitest'

import { agentAssignments } from '../src/config/agents'
import { workspaces } from '../src/config/workspaces'
import {
  CEO_WORKSTATION_LOCAL_ANCHORS,
  WORKSTATION_LOCAL_ANCHORS,
  workstationIdByInstanceId,
  workstationIdByRenderInstanceId,
  workstationInstanceIdById,
  workstations,
  workstationsByWorkspaceId,
} from '../src/config/workstations'
import {
  STANDARD_WORKSTATION_COLUMN_LANE_WIDTH_M,
  STANDARD_WORKSTATION_DESK_WIDTH_M,
} from '../src/config/workstationStandards'
import {
  angleBetween,
  forwardFromMatrix,
  inverseTransformPoint,
  subtractVectors,
} from '../src/domain/transforms'
import { WORKSPACE_IDS, WORKSTATION_ANCHOR_NAMES } from '../src/domain/types'
import { assertCampusValid, validateDefaultCampus } from '../src/lib/campusValidation'

const VECTOR_TOLERANCE = 1e-7

function expectVectorClose(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length)
  actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 8))
}

describe('campus catalog', () => {
  it('passes the canonical campus validator with the locked inventory metrics', () => {
    const report = validateDefaultCampus()

    expect(report.valid, report.issues.map((issue) => `[${issue.code}] ${issue.message}`).join('\n')).toBe(true)
    expect(report.metrics).toMatchObject({
      workspaceCount: 10,
      workstationCount: 55,
      occupiedWorkstationCount: agentAssignments.length,
      agentCount: agentAssignments.length,
    })
    expect(() => assertCampusValid()).not.toThrow()
  })

  it('generates one CEO desk and six uniquely identified desks in each remaining workspace', () => {
    expect(workspaces).toHaveLength(10)
    expect(workspaces.map((workspace) => workspace.id)).toEqual(WORKSPACE_IDS)
    expect(new Set(workspaces.map((workspace) => workspace.id)).size).toBe(10)

    expect(workstations).toHaveLength(55)
    expect(new Set(workstations.map((workstation) => workstation.id)).size).toBe(55)

    for (const workspace of workspaces) {
      const workspaceStations = workstationsByWorkspaceId.get(workspace.id)
      const expectedCount = workspace.id === 'ceo' ? 1 : 6
      expect(workspaceStations, workspace.id).toHaveLength(expectedCount)
      expect(workspaceStations?.every((workstation) => workstation.workspaceId === workspace.id)).toBe(true)
      expect(workspaceStations?.map((workstation) => workstation.role)).toEqual(workspace.workstationRoles.slice(0, expectedCount))
    }
  })

  it('preserves canonical instance IDs while reserving retired CEO slots 1 through 5', () => {
    const instanceIds = workstations.map((workstation) => workstation.instanceId)
    const expectedVisibleInstanceIds = [0, ...Array.from({ length: 54 }, (_, index) => index + 6)]

    expect(new Set(instanceIds).size).toBe(55)
    expect([...instanceIds].sort((left, right) => left - right)).toEqual(expectedVisibleInstanceIds)
    expect(workstationIdByInstanceId).toHaveLength(60)
    expect(workstationIdByInstanceId.slice(1, 6)).toEqual([null, null, null, null, null])
    expect(workstationIdByRenderInstanceId).toHaveLength(55)

    workstations.forEach((workstation, renderInstanceId) => {
      expect(workstationIdByInstanceId[workstation.instanceId]).toBe(workstation.id)
      expect(workstationIdByRenderInstanceId[renderInstanceId]).toBe(workstation.id)
      expect(workstationInstanceIdById.get(workstation.id)).toBe(workstation.instanceId)
    })
  })

  it('matches the approved Blender single-desk CEO transform', () => {
    const ceoDesk = workstations.find((workstation) => workstation.id === 'ceo-ws-01')
    expect(ceoDesk?.instanceId).toBe(0)
    expect(ceoDesk?.localTransform.position).toEqual([0, 0, -0.4])
    expect(ceoDesk?.localTransform.yaw).toBeCloseTo(Math.PI, 8)
    expectVectorClose(ceoDesk?.worldTransform.position ?? [], [-16.5, 0.08, -10.6])
    expect(ceoDesk?.worldTransform.yaw).toBeCloseTo(Math.PI, 8)
    expect(CEO_WORKSTATION_LOCAL_ANCHORS).toMatchObject({
      seat: { position: [0, 0.025, 0.82] },
      approach: { position: [0, 0.025, 1.55] },
      cameraFocus: { position: [0, 0.9, 0.18] },
    })
    const expectedWorldAnchors = {
      seat: [-16.5, 0.105, -11.42],
      screenLook: [-16.5, 1.185, -10.422],
      keyboardL: [-16.34, 0.89, -10.73],
      keyboardR: [-16.66, 0.89, -10.73],
      standL: [-15.55, 0.105, -11.3],
      standR: [-17.45, 0.105, -11.3],
      approach: [-16.5, 0.105, -12.15],
      cameraFocus: [-16.5, 0.98, -10.78],
    } as const
    for (const [anchorName, expected] of Object.entries(expectedWorldAnchors)) {
      expectVectorClose(
        ceoDesk?.anchors[anchorName as keyof typeof expectedWorldAnchors].worldPosition ?? [],
        expected,
      )
    }
  })
})

describe('workstation anchors', () => {
  it('uses the approved 1.40m desk width and preserves a 1.25m single-file column lane', () => {
    expect(STANDARD_WORKSTATION_DESK_WIDTH_M).toBe(1.4)
    expect(STANDARD_WORKSTATION_COLUMN_LANE_WIDTH_M).toBeCloseTo(1.25, 8)
  })

  it('derives every anchor from the workstation transform, including the pi-rotated row', () => {
    const rotatedStations = workstations.filter((workstation) => Math.abs(workstation.localTransform.yaw - Math.PI) < 1e-8)
    expect(rotatedStations).toHaveLength(28)

    for (const workstation of workstations) {
      for (const anchorName of WORKSTATION_ANCHOR_NAMES) {
        const anchor = workstation.anchors[anchorName]
        const recoveredLocalPosition = inverseTransformPoint(workstation.worldTransform, anchor.worldPosition)
        expectVectorClose(recoveredLocalPosition, anchor.localTransform.position)
      }
    }
  })

  it('keeps seated and standing agents facing the screen after either workstation rotation', () => {
    for (const workstation of workstations) {
      const screen = workstation.anchors.screenLook.worldPosition

      for (const anchorName of ['seat', 'standL', 'standR'] as const) {
        const anchor = workstation.anchors[anchorName]
        const rawScreenDirection = subtractVectors(screen, anchor.worldPosition)
        const horizontalScreenDirection = [rawScreenDirection[0], 0, rawScreenDirection[2]] as const
        const facingError = angleBetween(forwardFromMatrix(anchor.worldMatrix), horizontalScreenDirection)

        expect(facingError, `${workstation.id}/${anchorName}`).toBeLessThan(VECTOR_TOLERANCE)
      }
    }
  })

  it('places both stand anchors outside the desk-and-chair footprint', () => {
    for (const anchorName of ['standL', 'standR'] as const) {
      const [x, , z] = WORKSTATION_LOCAL_ANCHORS[anchorName].position
      const insideFurnitureFootprint = Math.abs(x) < 0.96 && z > -0.65 && z < 1.24

      expect(insideFurnitureFootprint, anchorName).toBe(false)
      expect(Math.abs(x), anchorName).toBeGreaterThanOrEqual(1.18)
    }
  })

  it('keeps keyboard hand targets symmetric, above the desk and between seat and screen', () => {
    expect(WORKSTATION_LOCAL_ANCHORS.keyboardL.position).toEqual([-0.23, 0.91, 0.14])
    expect(WORKSTATION_LOCAL_ANCHORS.keyboardR.position).toEqual([0.23, 0.91, 0.14])

    for (const workstation of workstations) {
      const keyboardL = inverseTransformPoint(workstation.worldTransform, workstation.anchors.keyboardL.worldPosition)
      const keyboardR = inverseTransformPoint(workstation.worldTransform, workstation.anchors.keyboardR.worldPosition)
      const seat = workstation.anchors.seat.localTransform.position
      const screen = workstation.anchors.screenLook.localTransform.position

      const expectedKeyboardL = workstation.workspaceId === 'ceo' ? [-0.16, 0.81, 0.13] : [-0.23, 0.91, 0.14]
      const expectedKeyboardR = workstation.workspaceId === 'ceo' ? [0.16, 0.81, 0.13] : [0.23, 0.91, 0.14]
      expectVectorClose(keyboardL, expectedKeyboardL)
      expectVectorClose(keyboardR, expectedKeyboardR)
      expect(keyboardL[1]).toBeGreaterThan(seat[1])
      expect(keyboardL[1]).toBeLessThan(screen[1])
      expect(keyboardL[2]).toBeLessThan(seat[2])
      expect(keyboardL[2]).toBeGreaterThan(screen[2])
    }
  })
})

describe('initial occupancy', () => {
  it('keeps assignment, workstation state and workspace initial counts in sync', () => {
    const assignmentsByWorkstation = new Map<string, typeof agentAssignments[number]>()

    for (const assignment of agentAssignments) {
      expect(assignmentsByWorkstation.has(assignment.workstationId), assignment.workstationId).toBe(false)
      assignmentsByWorkstation.set(assignment.workstationId, assignment)
    }

    for (const workstation of workstations) {
      const assignment = assignmentsByWorkstation.get(workstation.id)
      expect(workstation.occupancy.state, workstation.id).toBe(assignment ? 'occupied' : 'idle')
      expect(workstation.occupancy.agentId, workstation.id).toBe(assignment?.id ?? null)
      if (assignment) expect(assignment.workspaceId).toBe(workstation.workspaceId)
    }

    for (const workspace of workspaces) {
      expect(agentAssignments.filter((assignment) => assignment.workspaceId === workspace.id)).toHaveLength(
        workspace.initialOccupancy,
      )
    }
  })

  it('starts both extension workspaces fully idle and unassigned', () => {
    for (const workspaceId of ['extension-a', 'extension-b'] as const) {
      expect(agentAssignments.filter((assignment) => assignment.workspaceId === workspaceId)).toHaveLength(0)
      expect(workstationsByWorkspaceId.get(workspaceId)).toHaveLength(6)
      expect(workstationsByWorkspaceId.get(workspaceId)?.every((workstation) => (
        workstation.occupancy.state === 'idle' && workstation.occupancy.agentId === null
      ))).toBe(true)
    }
  })

  it('provides all six locked operations responsibilities with exactly two occupied seats', () => {
    const operations = workspaces.find((workspace) => workspace.id === 'operations')
    const operationsStations = workstationsByWorkspaceId.get('operations') ?? []
    const operationsAgents = agentAssignments.filter((assignment) => assignment.workspaceId === 'operations')

    expect(operations?.workstationRoles).toEqual([
      '系统健康',
      '运行日志',
      '故障响应',
      '发布配置',
      '安全审计',
      '备份归档',
    ])
    expect(operationsStations.map((workstation) => workstation.role)).toEqual(operations?.workstationRoles)
    expect(operationsStations.filter((workstation) => workstation.occupancy.state === 'occupied')).toHaveLength(2)
    expect(operationsAgents).toHaveLength(2)
    expect(new Set(operationsAgents.map((agent) => agent.id))).toEqual(new Set(['ops-lead', 'runtime-engineer']))
  })
})
