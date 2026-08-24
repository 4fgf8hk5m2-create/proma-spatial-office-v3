import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { agentAssignments } from '../src/config/agents'
import { cameraControls, createAgentCameraPreset, responsiveOverviewZoom } from '../src/config/camera'
import { activeAgentRoutes, campusPathGraph, NAVIGATION_KEEP_OUTS } from '../src/config/navigation'
import { FULL_CAMPUS_PREVIEW_SCREENS } from '../src/config/campusPreview'
import { chooseSceneQuality, sceneQualityPresets } from '../src/config/quality'
import { workspaces } from '../src/config/workspaces'
import {
  ACTIVE_WORKSTATION_SCREEN_COLOR,
  IDLE_WORKSTATION_SCREEN_COLOR,
} from '../src/config/workstationScreens'
import {
  workstationIdByInstanceId,
  workstationIdByRenderInstanceId,
  workstationInstanceIdById,
  workstations,
} from '../src/config/workstations'
import { useSceneStore } from '../src/state/sceneStore'

const root = process.cwd()
const spatialCampusSource = readFileSync(path.join(root, 'src/components/SpatialCampus.tsx'), 'utf8')
const blenderAssetsSource = readFileSync(path.join(root, 'src/components/scene/BlenderAssets.tsx'), 'utf8')
const fullCampusAssetsSource = readFileSync(path.join(root, 'src/components/scene/FullCampusPreviewAssets.tsx'), 'utf8')
const workstationSource = readFileSync(path.join(root, 'src/components/scene/InstancedWorkstations.tsx'), 'utf8')
const agentSource = readFileSync(path.join(root, 'src/components/scene/InstancedAgents.tsx'), 'utf8')
const campusPreviewSource = readFileSync(path.join(root, 'src/config/campusPreview.ts'), 'utf8')
const appSource = readFileSync(path.join(root, 'src/App.tsx'), 'utf8')
const atmosphereSource = readFileSync(path.join(root, 'src/components/scene/Atmosphere.tsx'), 'utf8')

function expectVec3WithinCentimetre(actual: readonly number[], expected: readonly number[]) {
  expect(actual).toHaveLength(3)
  actual.forEach((value, index) => expect(Math.abs(value - expected[index])).toBeLessThanOrEqual(0.01))
}

describe('complete campus preview QA contract', () => {
  it('keeps ten workspaces and fifty-five visible workstation IDs stable for picking', () => {
    expect(workspaces).toHaveLength(10)
    expect(workstations).toHaveLength(55)
    expect(new Set(workspaces.map((workspace) => workspace.id)).size).toBe(10)
    expect(new Set(workstations.map((workstation) => workstation.id)).size).toBe(55)
    expect(new Set(workstations.map((workstation) => workstation.instanceId)).size).toBe(55)

    workstationIdByInstanceId.forEach((id, instanceId) => {
      if (id) expect(workstationInstanceIdById.get(id)).toBe(instanceId)
    })
    expect(workstationIdByInstanceId.slice(1, 6)).toEqual([null, null, null, null, null])
    expect(workstationIdByRenderInstanceId).toHaveLength(55)
    const ceoDesk = workstations.find((workstation) => workstation.id === 'ceo-ws-01')
    expect(ceoDesk).toBeDefined()
    expect(ceoDesk?.instanceId).toBe(0)
    expect(ceoDesk?.worldTransform.position[0]).toBeCloseTo(-16.5, 2)
    expect(ceoDesk?.worldTransform.position[1]).toBeCloseTo(0.08, 2)
    expect(ceoDesk?.worldTransform.position[2]).toBeCloseTo(-10.6000004, 2)
    expect(ceoDesk?.worldTransform.yaw).toBeCloseTo(Math.PI, 6)
    if (!ceoDesk) throw new Error('CEO workstation missing')
    expectVec3WithinCentimetre(ceoDesk.anchors.seat.worldPosition, [-16.5, 0.105, -11.42])
    expectVec3WithinCentimetre(ceoDesk.anchors.screenLook.worldPosition, [-16.5, 1.185, -10.422])
    expectVec3WithinCentimetre(ceoDesk.anchors.keyboardL.worldPosition, [-16.34, 0.89, -10.73])
    expectVec3WithinCentimetre(ceoDesk.anchors.keyboardR.worldPosition, [-16.66, 0.89, -10.73])
    expectVec3WithinCentimetre(ceoDesk.anchors.standL.worldPosition, [-15.55, 0.105, -11.3])
    expectVec3WithinCentimetre(ceoDesk.anchors.standR.worldPosition, [-17.45, 0.105, -11.3])
    expectVec3WithinCentimetre(ceoDesk.anchors.approach.worldPosition, [-16.5, 0.105, -12.15])
    expectVec3WithinCentimetre(ceoDesk.anchors.cameraFocus.worldPosition, [-16.5, 0.98, -10.78])
    for (const retiredId of ['ceo-ws-02', 'ceo-ws-03', 'ceo-ws-04', 'ceo-ws-05', 'ceo-ws-06']) {
      expect(workstations.some((workstation) => workstation.id === retiredId)).toBe(false)
      expect(workstationIdByRenderInstanceId).not.toContain(retiredId)
    }
    expect(workstationSource).toContain('workstationIdByRenderInstanceId[index]')
    expect(workstationSource).toContain('activateWorkstation(workstation.id)')
    expect(blenderAssetsSource).toContain('userData.workstationIds')
    expect(agentSource).toContain('selectAgentAt(assignment.id')
    expect(new Set(agentAssignments.map((agent) => agent.id)).size).toBe(agentAssignments.length)
  })

  it('keeps labels, clicks, occupancy and assignments bidirectionally consistent', () => {
    const assignmentsByWorkstation = new Map<string, typeof agentAssignments>()
    for (const assignment of agentAssignments) {
      const existing = assignmentsByWorkstation.get(assignment.workstationId) ?? []
      assignmentsByWorkstation.set(assignment.workstationId, [...existing, assignment])
    }

    for (const workstation of workstations) {
      const assignments = assignmentsByWorkstation.get(workstation.id) ?? []
      expect(workstation.role.trim().length, workstation.id).toBeGreaterThan(0)
      expect(assignments.length, workstation.id).toBeLessThanOrEqual(1)
      expect(workstation.occupancy.agentId, workstation.id).toBe(assignments[0]?.id ?? null)
      expect(workstation.occupancy.state, workstation.id).toBe(assignments.length === 1 ? 'occupied' : 'idle')
    }
    for (const assignment of agentAssignments) {
      const workstation = workstations.find((candidate) => candidate.id === assignment.workstationId)
      expect(workstation, assignment.id).toBeDefined()
      expect(workstation?.occupancy.agentId, assignment.id).toBe(assignment.id)
      expect(workstation?.workspaceId, assignment.id).toBe(assignment.workspaceId)
    }
  })

  it('locks exactly eight department main screens with semantic IDs and no extension screen', () => {
    const expected = [
      { id: 'ceo', workspaceId: 'ceo', position: [-16.5, 1.47, -13.84], rotationY: 0 },
      { id: 'situation', workspaceId: 'situation', position: [-5.5, 2.05, -13.612], rotationY: 0 },
      { id: 'portrait', workspaceId: 'portrait', position: [5.5, 2.06, -13.492], rotationY: 0 },
      { id: 'dispatch', workspaceId: 'dispatch', position: [-20.369, 1.455, 0], rotationY: Math.PI / 2 },
      { id: 'operations', workspaceId: 'operations', position: [20.369, 1.47, 0], rotationY: -Math.PI / 2 },
      { id: 'institution', workspaceId: 'institution', position: [-16.5, 2.06, 13.492], rotationY: Math.PI },
      { id: 'kreport', workspaceId: 'kreport', position: [-5.5, 2.06, 13.492], rotationY: Math.PI },
      { id: 'qa', workspaceId: 'qa', position: [5.5, 2.06, 13.492], rotationY: Math.PI },
    ] as const

    expect(FULL_CAMPUS_PREVIEW_SCREENS).toHaveLength(8)
    expect(FULL_CAMPUS_PREVIEW_SCREENS.map((screen) => screen.id)).toEqual(expected.map((screen) => screen.id))
    expect(new Set(FULL_CAMPUS_PREVIEW_SCREENS.map((screen) => screen.id)).size).toBe(8)
    FULL_CAMPUS_PREVIEW_SCREENS.forEach((screen, index) => {
      expect(screen.workspaceId).toBe(expected[index].workspaceId)
      expectVec3WithinCentimetre(screen.position, expected[index].position)
      expect(screen.rotationY).toBeCloseTo(expected[index].rotationY, 8)
      expect(screen.id).not.toMatch(/^extension-/)
      expect(screen.workspaceId).not.toMatch(/^extension-/)
    })
    expect(fullCampusAssetsSource).toContain("semanticId: spec.id, semanticType: 'dynamic-screen'")
    expect(fullCampusAssetsSource).toContain('DYNAMIC_SCREEN_CONTENT_8')
  })

  it('keeps moving agents on audited paths and exposes explicit keep-outs', () => {
    expect(activeAgentRoutes.length).toBeGreaterThan(0)
    expect(activeAgentRoutes.every((entry) => entry.route.found)).toBe(true)
    expect(activeAgentRoutes.every((entry) => entry.route.edgeIds.length >= 2)).toBe(true)
    expect(campusPathGraph.nodes.every((node) => node.id.length > 0 && node.position.length === 3)).toBe(true)
    expect(campusPathGraph.edges.every((edge) => edge.id.length > 0 && edge.width >= 0.9)).toBe(true)
    expect(NAVIGATION_KEEP_OUTS.map((item) => item.id)).toEqual([
      'proma-hub',
      'worldmonitor-wall',
      'portrait-wall',
    ])
  })

  it('locks 360-degree orbit, zoom tiers, polar limits and pan bounds', () => {
    expect(cameraControls.allowFullAzimuth).toBe(true)
    expect(cameraControls.polarAngleRange[0]).toBeGreaterThan(0)
    expect(cameraControls.polarAngleRange[1]).toBeLessThan(Math.PI / 2)
    expect(cameraControls.panBounds).toEqual({ minX: -24, maxX: 24, minZ: -17, maxZ: 17 })
    expect(responsiveOverviewZoom(1280, 720)).toBeCloseTo(720 / (61 / (1400 / 900)))
    expect(responsiveOverviewZoom(1920, 1080)).toBeCloseTo(1080 / (61 / (1400 / 900)))
    expect(createAgentCameraPreset([0, 0.8, 0], 200).zoom).toBe(90)
    expect(spatialCampusSource).toContain('minZoom={14}')
    expect(spatialCampusSource).toContain('maxZoom={180}')
    expect(spatialCampusSource).not.toContain('minAzimuthAngle=')
    expect(spatialCampusSource).not.toContain('maxAzimuthAngle=')
    expect(spatialCampusSource).toContain('THREE.MathUtils.clamp(control.target.x')
    expect(spatialCampusSource).toContain('THREE.MathUtils.clamp(control.target.z')
  })

  it('switches day/night and degrades deterministically for reduced motion and small screens', () => {
    expect(useSceneStore.getInitialState().showGrid).toBe(false)
    useSceneStore.setState({ night: false, showGrid: false, qualityId: 'high' })
    expect(useSceneStore.getState().showGrid).toBe(false)
    useSceneStore.getState().toggleNight()
    expect(useSceneStore.getState().night).toBe(true)
    useSceneStore.getState().setNight(false)
    expect(useSceneStore.getState().night).toBe(false)

    expect(chooseSceneQuality(1440, true)).toBe(sceneQualityPresets.low)
    expect(chooseSceneQuality(1279, false)).toBe(sceneQualityPresets['read-only'])
    expect(sceneQualityPresets.low.maxFullyAnimatedAgents).toBeLessThan(24)
    expect(sceneQualityPresets['read-only'].maxFullyAnimatedAgents).toBe(0)
    expect(appSource).toContain("matchMedia('(prefers-reduced-motion: reduce)')")
    expect(spatialCampusSource).toContain('<AtmosphereBackdrop night={night} />')
    expect(spatialCampusSource).toContain('THREE.AgXToneMapping')
    expect(spatialCampusSource).toContain('far: 420')
    expect(atmosphereSource).toContain("haze: '#c3dce8'")
    expect(atmosphereSource).toContain("haze: '#152536'")
    expect(atmosphereSource).toContain('circleGeometry args={[210, 48]}')
    expect(blenderAssetsSource).toContain('useLayoutEffect(() =>')
    expect(blenderAssetsSource).toContain('mixer.update(0)')
    expect(blenderAssetsSource).toContain('next.paused = !shouldAnimate')
    expect(blenderAssetsSource).not.toContain('next.fadeIn(CROSS_FADE_SECONDS)')
  })

  it('preserves procedural, WebGL and read-only fallbacks when GLBs or rendering fail', () => {
    expect(blenderAssetsSource).toContain('componentDidCatch')
    expect(spatialCampusSource).toContain('<BlenderAssetBoundary fallback={proceduralAssets}')
    expect(spatialCampusSource).toContain('<Suspense fallback={proceduralAssets}>')
    expect(spatialCampusSource).toContain('className="webgl-fallback"')
    expect(spatialCampusSource).toContain('<a href="/fallback/">')
    expect(appSource).toContain('if (readOnly) return <ReadOnlyCampus />')
    expect(appSource).toContain('当前窗口小于 1280×720')
  })

  it('aligns Blender static-world Y with the audited Proma Z coordinates', () => {
    expect(fullCampusAssetsSource).toContain('function alignBlenderWorldToCampus')
    expect(fullCampusAssetsSource).toContain('object.scale.z *= -1')
    expect(fullCampusAssetsSource).toContain("object.userData.coordinateBasis = 'blender-xzy-to-proma-xzy'")
    expect(fullCampusAssetsSource).toContain('alignBlenderWorldToCampus(cloneSemanticScene(')
    expect(fullCampusAssetsSource).toContain('CAMPUS_ENVIRONMENT_ROOT,')
    expect(fullCampusAssetsSource).toContain('return alignBlenderWorldToCampus(object)')
  })

  it('requires visible tree and streetlight meshes instead of empty Blender instance roots', () => {
    const campusAuditSource = readFileSync(
      path.join(root, 'scripts/assets/v51/audit-campus-v51.mjs'),
      'utf8',
    )
    expect(campusAuditSource).toContain("['tree_instances', 18]")
    expect(campusAuditSource).toContain("['streetlight_instances', 10]")
    expect(campusAuditSource).toContain("['realized_tree_meshes', 18]")
    expect(campusAuditSource).toContain("['realized_streetlight_meshes', 10]")
    expect(fullCampusAssetsSource).toContain('function cloneSemanticScene')
    expect(fullCampusAssetsSource).toContain('CAMPUS_ENVIRONMENT_ROOT,')
    expect(fullCampusAssetsSource).toContain('enhanceStreetlights: true')
    expect(fullCampusAssetsSource).toContain("material.emissive.set(options.night ? '#ffbf4f'")
    expect(fullCampusAssetsSource).toContain(
      'cloneSemanticScene(gltf.scene, DEPARTMENT_HERO_PROPS_ROOT)',
    )
  })

  it('keeps the full-campus candidate isolated, manifest-gated and four-layer recoverable', () => {
    expect(campusPreviewSource).toContain("const CAMPUS_RUN = 'campus-v51/runs/20260821T100000Z'")
    expect(campusPreviewSource).toContain("const AGENT_RUN = 'agent-v52/runs/20260820T092000Z'")
    expect(campusPreviewSource).toContain("'/__proma-staging__'")
    expect(campusPreviewSource).toContain("CAMPUS_RUN + '/3d-asset-manifest.json'")
    expect(campusPreviewSource).not.toContain("DEFAULT_STAGING_ASSET_BASE = '/assets/3d")
    expect(spatialCampusSource).toContain("mode === 'full-campus'")
    expect(spatialCampusSource).toContain('data-campus-mode={mode}')
    expect(spatialCampusSource).toContain('promaCampusMode = mode')
    expect(appSource).toContain("showPreviewSwitch && focus === 'overview'")
    expect(spatialCampusSource).toContain("mode === 'full-campus' && focus === 'overview'")
    expect(spatialCampusSource.match(/recordPreviewFallback\('/g)?.length ?? 0).toBeGreaterThanOrEqual(4)
    expect(spatialCampusSource.match(/<FullCampusManifestAssetGate/g)?.length ?? 0).toBe(4)
    expect(fullCampusAssetsSource).toContain('manifest.assets.find')
    expect(fullCampusAssetsSource).toContain('userData.workstationIds')
    expect(fullCampusAssetsSource).not.toContain('FULL_CAMPUS_WORKSTATIONS_60')
    expect(fullCampusAssetsSource).toContain('FULL_CAMPUS_WORKSTATIONS_55')
    expect(fullCampusAssetsSource).toContain('ROOT_WORKSTATION_CEO_REFINED_V7')
    expect(fullCampusAssetsSource).toContain('ROOT_WORKSTATION_STANDARD_STANDBY_V8')
    expect(fullCampusAssetsSource).toContain("['ROOT_PD47_LOD1', 'ROOT_PD47_LOD2']")
    expect(blenderAssetsSource).toContain('node instanceof THREE.InstancedMesh')
    expect(blenderAssetsSource).toContain('node.getMatrixAt(sourceInstanceId')
  })

  it('publishes renderer budget counters for Chromium/WebKit smoke gates', () => {
    expect(spatialCampusSource).toContain('__PROMA_SCENE_STATS__')
    expect(spatialCampusSource).toContain('gl.info.render.calls')
    expect(spatialCampusSource).toContain('gl.info.render.triangles')
    expect(spatialCampusSource).toContain('promaCalls')
    expect(spatialCampusSource).toContain('promaTriangles')
    expect(sceneQualityPresets.high.drawCallHardLimit).toBe(150)
    expect(sceneQualityPresets.high.triangleHardLimit).toBe(500_000)
  })

  it('keeps occupied and standby workstation screens visibly instance-coloured', () => {
    expect(ACTIVE_WORKSTATION_SCREEN_COLOR).toBe('#49cce4')
    expect(IDLE_WORKSTATION_SCREEN_COLOR).toBe('#000000')
    expect(blenderAssetsSource).toContain("color: '#ffffff', vertexColors: false")
    expect(blenderAssetsSource).toContain('mesh.setColorAt(instanceIndex, color)')
    expect(blenderAssetsSource).toContain('ACTIVE_WORKSTATION_SCREEN_COLOR')
    expect(blenderAssetsSource).toContain('IDLE_WORKSTATION_SCREEN_COLOR')
    expect(workstationSource).toContain('color="#ffffff" vertexColors={false}')
    expect(workstationSource).toContain('screenRef.current?.setColorAt(index, color)')
    expect(workstationSource).toContain('ACTIVE_WORKSTATION_SCREEN_COLOR')
    expect(workstationSource).toContain('IDLE_WORKSTATION_SCREEN_COLOR')
  })
})
