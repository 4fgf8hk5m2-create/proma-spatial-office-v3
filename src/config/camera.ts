import type { CameraControlConfig, CameraPreset, FocusId, Vec3, WorkspaceId } from '../domain/types'

const BLENDER_REFERENCE_WIDTH = 1400
const BLENDER_REFERENCE_HEIGHT = 900
const WORKSPACE_ZOOM_RANGE = [40, 180] as const

export const cameraControls: CameraControlConfig = {
  // Blender ROOT_CAM_OVERVIEW_NAV_V49 after (x, y, z) -> (x, z, y).
  overviewTarget: [0.1, 0.8, 0.09],
  overviewPosition: [34, 34, 30],
  overviewResponsiveZoom: [18.35, 27.55],
  agentOffset: [8.5, 7.5, 8.5],
  agentZoomRange: [76, 90],
  polarAngleRange: [Math.PI * 0.18, Math.PI * 0.48],
  panBounds: { minX: -24, maxX: 24, minZ: -17, maxZ: 17 },
  allowFullAzimuth: true,
  hudSafeArea: { top: 82, right: 336, bottom: 160, left: 304 },
}

export const overviewCameraPreset: CameraPreset = {
  id: 'overview',
  target: cameraControls.overviewTarget,
  position: cameraControls.overviewPosition,
  zoom: 22.95,
  zoomRange: cameraControls.overviewResponsiveZoom,
}

function blenderWorkspaceCamera(
  id: WorkspaceId,
  position: Vec3,
  target: Vec3,
  orthoWidth: number,
  viewShiftY = 0,
): CameraPreset {
  return {
    id,
    position,
    target,
    orthoWidth,
    viewShiftY,
    zoom: BLENDER_REFERENCE_WIDTH / orthoWidth,
    zoomRange: WORKSPACE_ZOOM_RANGE,
  }
}

export const workspaceCameraPresets: Readonly<Record<WorkspaceId, CameraPreset>> = {
  ceo: blenderWorkspaceCamera('ceo', [-11.5, 4.75, -4.8], [-16.25, 1.2, -10.35], 10.6, 0.004),
  situation: blenderWorkspaceCamera('situation', [-3.7, 5.9, -7], [-5.5, 1.15, -12.2], 9),
  portrait: blenderWorkspaceCamera('portrait', [7.3, 5.9, -7], [5.5, 1.35, -11.9], 7.8, 0.06),
  'extension-a': blenderWorkspaceCamera('extension-a', [14.7, 5.9, -7], [16.5, 1.22, -11.35], 13.8),
  dispatch: blenderWorkspaceCamera('dispatch', [-8.8, 6.5, -3], [-16.7, 1.2, 0], 14.1),
  operations: blenderWorkspaceCamera('operations', [8.8, 6.5, -3], [16.7, 1.2, 0], 14.1),
  institution: blenderWorkspaceCamera('institution', [-14.7, 5.9, 7], [-16.5, 1.22, 11.35], 9.4, 0.06),
  kreport: blenderWorkspaceCamera('kreport', [-3.7, 6.2, 4.6], [-5.5, 1.2, 10], 12.6, 0.02),
  qa: blenderWorkspaceCamera('qa', [3.45, 6.25, 4.6], [5.25, 1.18, 10.15], 13.8),
  'extension-b': blenderWorkspaceCamera('extension-b', [14.7, 5.9, 7], [16.5, 1.22, 11.35], 13.8),
}

export const cameraPresets = {
  overview: overviewCameraPreset,
  ...workspaceCameraPresets,
} satisfies Readonly<Record<'overview' | WorkspaceId, CameraPreset>>

export interface AgentCameraPreset {
  readonly target: Vec3
  readonly position: Vec3
  readonly zoom: number
  readonly zoomRange: readonly [number, number]
}

export function createAgentCameraPreset(target: Vec3, zoom = 84): AgentCameraPreset {
  const [minimumZoom, maximumZoom] = cameraControls.agentZoomRange
  return {
    target,
    position: [
      target[0] + cameraControls.agentOffset[0],
      target[1] + cameraControls.agentOffset[1],
      target[2] + cameraControls.agentOffset[2],
    ],
    zoom: Math.max(minimumZoom, Math.min(maximumZoom, zoom)),
    zoomRange: cameraControls.agentZoomRange,
  }
}

export function responsiveOverviewZoom(viewportWidth: number, viewportHeight: number): number {
  const [minimumZoom, maximumZoom] = cameraControls.overviewResponsiveZoom
  const blenderOrthoWidth = 61
  const blenderAspect = 1400 / 900
  const blenderOrthoHeight = blenderOrthoWidth / blenderAspect
  const heightLimitedZoom = viewportHeight / blenderOrthoHeight
  const widthLimitedZoom = viewportWidth / blenderOrthoWidth
  return Math.max(minimumZoom, Math.min(maximumZoom, heightLimitedZoom, widthLimitedZoom))
}

export function cameraSafeArea(viewportWidth: number, viewportHeight: number, inspectorOpen = false) {
  const desktop = viewportWidth >= 1440
  const left = desktop ? 304 : 14
  const right = inspectorOpen ? (desktop ? 336 : 304) : desktop ? 20 : 14
  const top = 82
  const bottom = 160
  return {
    left,
    right,
    top,
    bottom,
    width: Math.max(1, viewportWidth - left - right),
    height: Math.max(1, viewportHeight - top - bottom),
  }
}

export function responsiveWorkspaceZoom(
  preset: CameraPreset,
  viewportWidth: number,
  viewportHeight: number,
  inspectorOpen = false,
) {
  if (!preset.orthoWidth) return preset.zoom
  const safe = cameraSafeArea(viewportWidth, viewportHeight, inspectorOpen)
  const referenceAspect = BLENDER_REFERENCE_WIDTH / BLENDER_REFERENCE_HEIGHT
  const orthoHeight = preset.orthoWidth / referenceAspect
  const desired = Math.min(safe.width / preset.orthoWidth, safe.height / orthoHeight)
  return Math.max(preset.zoomRange[0], Math.min(preset.zoomRange[1], desired))
}

export function getCameraPreset(focus: FocusId): CameraPreset {
  return cameraPresets[focus]
}

export function computeCameraFocus(focus: FocusId, agentPosition?: Vec3): CameraPreset | AgentCameraPreset {
  return agentPosition ? createAgentCameraPreset(agentPosition) : getCameraPreset(focus)
}
