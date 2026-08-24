import { describe, expect, it } from 'vitest'

import { resolveAgentPlacement } from '../src/config/agentPlacements'
import { agentAssignments } from '../src/config/agents'
import { AUDITED_AGENT_ROUTE_CONFIGS } from '../src/config/agentRoutes'
import { FULL_CAMPUS_PREVIEW_SCREENS } from '../src/config/campusPreview'
import {
  cameraSafeArea,
  cameraControls,
  createAgentCameraPreset,
  overviewCameraPreset,
  responsiveOverviewZoom,
  responsiveWorkspaceZoom,
  workspaceCameraPresets,
} from '../src/config/camera'
import { campusPathGraph, NAVIGATION_KEEP_OUTS, PATH_WIDTHS } from '../src/config/navigation'
import { chooseSceneQuality, sceneQualityPresets } from '../src/config/quality'
import { workspaces } from '../src/config/workspaces'
import { workstations } from '../src/config/workstations'
import { workstationApproachNodeId } from '../src/domain/ids'
import { distanceBetween, transformPoint } from '../src/domain/transforms'
import type { PathEdge, PathGraph, PathNode, SceneQuality, Vec3 } from '../src/domain/types'
import { assertCampusValid, validateCampus, validateDefaultCampus } from '../src/lib/campusValidation'
import { findPath } from '../src/lib/pathfinding'
import { useSceneStore } from '../src/state/sceneStore'

const edgeById = new Map(campusPathGraph.edges.map((edge) => [edge.id, edge]))

function expectVectorClose(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length)
  actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 8))
}

describe('audited A* campus routes', () => {
  it('uses the locked width for each main, department and workstation-approach edge', () => {
    const minimumWidthByKind = {
      main: PATH_WIDTHS.main,
      department: PATH_WIDTHS.department,
      'workstation-approach': PATH_WIDTHS.workstationApproach,
    } as const

    expect(PATH_WIDTHS).toEqual({ main: 1.8, department: 1.2, workstationApproach: 0.9 })
    expect(new Set(campusPathGraph.edges.map((edge) => edge.kind))).toEqual(
      new Set(['main', 'department', 'workstation-approach']),
    )

    for (const edge of campusPathGraph.edges) {
      expect(edge.width, edge.id).toBeGreaterThanOrEqual(minimumWidthByKind[edge.kind])
    }
  })

  it('returns connected, multi-segment A* paths for every moving agent', () => {
    const movingAssignments = agentAssignments.filter((assignment) => (
      assignment.routeStartId !== assignment.destinationId
    ))

    expect(movingAssignments.map((assignment) => assignment.id)).toEqual(['proma', 'han', 'tang'])
    expect(movingAssignments.every((assignment) => assignment.pose === 'walk')).toBe(true)

    for (const assignment of movingAssignments) {
      const route = resolveAgentPlacement(assignment).route

      expect(route.found, assignment.id).toBe(true)
      expect(route.edgeIds.length, assignment.id).toBeGreaterThanOrEqual(2)
      expect(route.nodeIds).toHaveLength(route.edgeIds.length + 1)
      expect(route.points).toHaveLength(route.nodeIds.length)
      expect(route.totalCost).toBeGreaterThan(0)

      route.edgeIds.forEach((edgeId, index) => {
        const edge = edgeById.get(edgeId)
        expect(edge, edgeId).toBeDefined()
        const segmentNodes = new Set([route.nodeIds[index], route.nodeIds[index + 1]])
        expect(segmentNodes).toEqual(new Set([edge?.from, edge?.to]))
        expect(edge?.width).toBeGreaterThanOrEqual(0.9)
      })
    }
  })

  it('keeps stationary assignments at home and exposes stable audited path ids for all three walkers', () => {
    const walkers = agentAssignments.filter((assignment) => assignment.pose === 'walk')
    const stationary = agentAssignments.filter((assignment) => assignment.pose !== 'walk')

    expect(walkers.map((assignment) => assignment.routeId)).toEqual([
      'dispatch-to-proma-core-north-bypass-v49',
      'portrait-column-02-03-southbound',
      'qa-column-02-03-northbound',
    ])
    expect(walkers.every((assignment) => (
      assignment.routeMode === 'ping-pong'
      && assignment.collisionRadius === 0.47
      && assignment.routeStartId !== assignment.destinationId
    ))).toBe(true)
    expect(stationary.every((assignment) => (
      assignment.routeMode === 'stationary'
      && assignment.routeStartId === assignment.destinationId
    ))).toBe(true)
    expect(AUDITED_AGENT_ROUTE_CONFIGS[0].sourceLanePathId).toBe('dispatch-column-01-02-northbound')
    expect(AUDITED_AGENT_ROUTE_CONFIGS.map((route) => route.waypoints.map(({ position }) => position))).toEqual([
      [
        [-17.825, 0.14, -3], [-17.825, 0.14, 0], [-17.825, 0.14, 3], [-12.2, 0.14, 3],
        [-11, 0.14, 3], [-11, 0.14, 0], [-10.4, 0.14, 0], [-10.4, 0.14, 2.2],
        [-3.8, 0.14, 2.2], [-3.8, 0.14, 1.9],
      ],
      [[6.834, 0.14, -8.15], [6.834, 0.14, -9.825], [6.834, 0.14, -11.5]],
      [[6.825, 0.14, 7], [6.825, 0.14, 9.35], [6.825, 0.14, 11.7]],
    ])
  })

  it('enforces minimum corridor width instead of bypassing the workstation approach', () => {
    const start = workstationApproachNodeId(workstations[0].id)
    const goal = workstationApproachNodeId(workstations.at(-1)!.id)
    const normalRoute = findPath(campusPathGraph, start, goal, { minimumWidth: PATH_WIDTHS.workstationApproach })
    const tooWideForApproach = findPath(campusPathGraph, start, goal, { minimumWidth: PATH_WIDTHS.department })

    expect(normalRoute.found).toBe(true)
    expect(normalRoute.edgeIds.length).toBeGreaterThan(4)
    expect(tooWideForApproach.found).toBe(false)
  })

  it('keeps default moving routes clear of furniture and detects a deliberately intersecting edge', () => {
    const defaultReport = validateDefaultCampus()
    expect(defaultReport.issues.filter((issue) => issue.code === 'path.furniture-collision')).toEqual([])
    expect(() => assertCampusValid()).not.toThrow()

    const workstation = workstations[0]
    const startPosition = transformPoint(workstation.worldMatrix, [-1.5, 0.1, 0])
    const endPosition = transformPoint(workstation.worldMatrix, [1.5, 0.1, 0])
    const collisionNodes: readonly PathNode[] = [
      {
        id: 'test:furniture-crossing:start',
        position: startPosition,
        kind: 'workstation-approach',
        clearance: PATH_WIDTHS.workstationApproach / 2,
        workspaceId: workstation.workspaceId,
      },
      {
        id: 'test:furniture-crossing:end',
        position: endPosition,
        kind: 'workstation-approach',
        clearance: PATH_WIDTHS.workstationApproach / 2,
        workspaceId: workstation.workspaceId,
      },
    ]
    const collisionEdge: PathEdge = {
      id: 'test:edge:furniture-crossing',
      from: collisionNodes[0].id,
      to: collisionNodes[1].id,
      kind: 'workstation-approach',
      width: PATH_WIDTHS.workstationApproach,
      cost: distanceBetween(startPosition, endPosition),
      bidirectional: true,
    }
    const invalidGraph: PathGraph = {
      nodes: [...campusPathGraph.nodes, ...collisionNodes],
      edges: [...campusPathGraph.edges, collisionEdge],
    }
    const invalidReport = validateCampus({
      workspaces,
      workstations,
      assignments: agentAssignments,
      pathGraph: invalidGraph,
    })

    expect(invalidReport.valid).toBe(false)
    expect(invalidReport.issues).toContainEqual(expect.objectContaining({
      code: 'path.furniture-collision',
      entityId: collisionEdge.id,
    }))
  })

  it('removes the retired meeting landmark and keeps every audited edge outside central keep-outs', () => {
    expect(campusPathGraph.nodes.some((node) => node.id === 'landmark:meeting')).toBe(false)
    expect(NAVIGATION_KEEP_OUTS.map((item) => item.id)).toEqual([
      'proma-hub',
      'worldmonitor-wall',
      'portrait-wall',
    ])
    expect(validateDefaultCampus().issues.filter((issue) => issue.code === 'path.keep-out-collision')).toEqual([])
  })
})

describe('orthographic camera presets and controls', () => {
  it('locks the overview target, position and responsive zoom range', () => {
    expect(overviewCameraPreset.target).toEqual([0.1, 0.8, 0.09])
    expect(overviewCameraPreset.position).toEqual([34, 34, 30])
    expect(overviewCameraPreset.zoomRange).toEqual([18.35, 27.55])
    expect(responsiveOverviewZoom(1280, 720)).toBeCloseTo(720 / (61 / (1400 / 900)))
    expect(responsiveOverviewZoom(1920, 1080)).toBeCloseTo(1080 / (61 / (1400 / 900)))
    expect(responsiveOverviewZoom(1400, 900)).toBeCloseTo(1400 / 61)
  })

  it('locks ten inward-facing Blender workspace review cameras', () => {
    expect(Object.keys(workspaceCameraPresets)).toHaveLength(10)

    const expected = {
      ceo: { position: [-11.5, 4.75, -4.8], target: [-16.25, 1.2, -10.35], ortho: 10.6 },
      situation: { position: [-3.7, 5.9, -7], target: [-5.5, 1.15, -12.2], ortho: 9 },
      portrait: { position: [7.3, 5.9, -7], target: [5.5, 1.35, -11.9], ortho: 7.8 },
      'extension-a': { position: [14.7, 5.9, -7], target: [16.5, 1.22, -11.35], ortho: 13.8 },
      dispatch: { position: [-8.8, 6.5, -3], target: [-16.7, 1.2, 0], ortho: 14.1 },
      operations: { position: [8.8, 6.5, -3], target: [16.7, 1.2, 0], ortho: 14.1 },
      institution: { position: [-14.7, 5.9, 7], target: [-16.5, 1.22, 11.35], ortho: 9.4 },
      kreport: { position: [-3.7, 6.2, 4.6], target: [-5.5, 1.2, 10], ortho: 12.6 },
      qa: { position: [3.45, 6.25, 4.6], target: [5.25, 1.18, 10.15], ortho: 13.8 },
      'extension-b': { position: [14.7, 5.9, 7], target: [16.5, 1.22, 11.35], ortho: 13.8 },
    } as const

    for (const [id, values] of Object.entries(expected)) {
      const preset = workspaceCameraPresets[id as keyof typeof workspaceCameraPresets]
      expect(preset.id).toBe(id)
      expectVectorClose(preset.position, values.position)
      expectVectorClose(preset.target, values.target)
      expect(preset.orthoWidth).toBe(values.ortho)
      expect(preset.zoomRange).toEqual([40, 180])
    }

    expect(cameraSafeArea(1280, 720)).toEqual({ left: 14, right: 14, top: 82, bottom: 160, width: 1252, height: 478 })
    expect(responsiveWorkspaceZoom(workspaceCameraPresets.institution, 1280, 720)).toBeCloseTo(478 / (9.4 / (1400 / 900)))
    expect(responsiveWorkspaceZoom(workspaceCameraPresets.operations, 1440, 900)).toBeCloseTo(658 / (14.1 / (1400 / 900)))
  })

  it('creates an agent focus target at the authoritative resolved anchor and clamps zoom', () => {
    for (const assignment of agentAssignments) {
      const placement = resolveAgentPlacement(assignment)
      const preset = createAgentCameraPreset(placement.position)

      expectVectorClose(preset.target, placement.position)
      expectVectorClose(preset.position, [
        placement.position[0] + 8.5,
        placement.position[1] + 7.5,
        placement.position[2] + 8.5,
      ])
      expect(preset.zoomRange).toEqual([76, 90])
    }

    expect(createAgentCameraPreset([0, 0, 0], 1).zoom).toBe(76)
    expect(createAgentCameraPreset([0, 0, 0], 999).zoom).toBe(90)
  })

  it('keeps every department screen camera on its authored front side', () => {
    for (const screen of FULL_CAMPUS_PREVIEW_SCREENS) {
      const preset = workspaceCameraPresets[screen.workspaceId]
      const normal = [Math.sin(screen.rotationY), 0, Math.cos(screen.rotationY)]
      const toCamera = [
        preset.position[0] - screen.position[0],
        preset.position[1] - screen.position[1],
        preset.position[2] - screen.position[2],
      ]
      const length = Math.hypot(...toCamera)
      const facing = normal.reduce((sum, value, index) => sum + value * toCamera[index] / length, 0)
      expect(facing).toBeGreaterThan(0.65)
    }
  })

  it('reselects the active workspace to reset a manually moved camera', () => {
    useSceneStore.setState({ focus: 'institution', cameraResetToken: 7 })
    useSceneStore.getState().focusWorkspace('institution')
    expect(useSceneStore.getState().cameraResetToken).toBe(8)
    useSceneStore.getState().focusWorkspace('qa')
    expect(useSceneStore.getState().cameraResetToken).toBe(8)
  })

  it('allows full 360-degree azimuth while clamping pitch and campus pan bounds', () => {
    expect(cameraControls.allowFullAzimuth).toBe(true)
    expect(cameraControls.polarAngleRange[0]).toBeGreaterThan(0)
    expect(cameraControls.polarAngleRange[1]).toBeLessThan(Math.PI / 2)
    expect(cameraControls.polarAngleRange[0]).toBeLessThan(cameraControls.polarAngleRange[1])
    expect(cameraControls.panBounds).toEqual({ minX: -24, maxX: 24, minZ: -17, maxZ: 17 })
  })

  it('emits a fresh reset signal even when the camera is already in overview state', () => {
    const initialToken = useSceneStore.getState().cameraResetToken
    useSceneStore.setState({ focus: 'overview' })

    useSceneStore.getState().resetCamera()
    expect(useSceneStore.getState().cameraResetToken).toBe(initialToken + 1)
    expect(useSceneStore.getState().focus).toBe('overview')

    useSceneStore.getState().resetCamera()
    expect(useSceneStore.getState().cameraResetToken).toBe(initialToken + 2)
  })
})

describe('scene quality budgets', () => {
  const presets = Object.values(sceneQualityPresets)

  it.each(presets)('$id stays within the global web delivery ceilings', (quality: SceneQuality) => {
    expect(quality.triangleTarget).toBeLessThanOrEqual(quality.triangleHardLimit)
    expect(quality.triangleHardLimit).toBeLessThanOrEqual(500_000)
    expect(quality.drawCallTarget).toBeLessThanOrEqual(quality.drawCallHardLimit)
    expect(quality.drawCallHardLimit).toBeLessThanOrEqual(150)
    expect(quality.textureMemoryLimitMb).toBeLessThanOrEqual(128)
    expect(quality.maxFullyAnimatedAgents).toBeLessThanOrEqual(24)
    expect(quality.maxDynamicScreens).toBeLessThanOrEqual(6)
    expect(quality.contactShadowsInOverview).toBe(false)
  })

  it('locks the high preset to the agreed overview performance budget', () => {
    expect(sceneQualityPresets.high).toMatchObject({
      maxFullyAnimatedAgents: 24,
      maxDynamicScreens: 6,
      triangleTarget: 300_000,
      triangleHardLimit: 500_000,
      drawCallTarget: 100,
      drawCallHardLimit: 150,
      textureMemoryLimitMb: 128,
      contactShadowsInOverview: false,
      readOnly: false,
    })
  })

  it('selects read-only below 1280px and lower-motion rendering when requested', () => {
    expect(chooseSceneQuality(1279, false)).toBe(sceneQualityPresets['read-only'])
    expect(chooseSceneQuality(1280, false)).toBe(sceneQualityPresets.balanced)
    expect(chooseSceneQuality(1440, false)).toBe(sceneQualityPresets.high)
    expect(chooseSceneQuality(1920, true)).toBe(sceneQualityPresets.low)
    expect(sceneQualityPresets['read-only']).toMatchObject({
      maxFullyAnimatedAgents: 0,
      distantAgentFps: 0,
      maxDynamicScreens: 0,
      shadowMode: 'off',
      readOnly: true,
    })
  })
})
