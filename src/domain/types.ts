export const WORKSPACE_IDS = [
  'ceo',
  'situation',
  'portrait',
  'extension-a',
  'dispatch',
  'operations',
  'institution',
  'kreport',
  'qa',
  'extension-b',
] as const

export type WorkspaceId = (typeof WORKSPACE_IDS)[number]
export type FocusId = 'overview' | WorkspaceId

export type Vec2 = readonly [number, number]
export type Vec3 = readonly [number, number, number]
export type Mat4 = readonly [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
]

export interface Transform3D {
  readonly position: Vec3
  readonly yaw: number
}

export interface WorkspaceConfig {
  readonly id: WorkspaceId
  readonly label: string
  readonly shortLabel: string
  readonly color: string
  readonly center: Vec3
  readonly size: Vec2
  readonly transform: Transform3D
  readonly worldMatrix: Mat4
  readonly workstationRoles: readonly [string, string, string, string, string, string]
  readonly feature: string
  readonly initialOccupancy: number
}

export const WORKSTATION_SLOTS = ['01', '02', '03', '04', '05', '06'] as const
export type WorkstationSlot = (typeof WORKSTATION_SLOTS)[number]
export type WorkstationId = `${WorkspaceId}-ws-${WorkstationSlot}`

export const WORKSTATION_ANCHOR_NAMES = [
  'seat',
  'screenLook',
  'keyboardL',
  'keyboardR',
  'standL',
  'standR',
  'approach',
  'cameraFocus',
] as const

export type WorkstationAnchorName = (typeof WORKSTATION_ANCHOR_NAMES)[number]

export interface SpatialAnchor {
  readonly name: WorkstationAnchorName
  readonly localTransform: Transform3D
  readonly localMatrix: Mat4
  readonly worldMatrix: Mat4
  readonly worldPosition: Vec3
  readonly worldYaw: number
}

export type WorkstationState = 'idle' | 'occupied' | 'reserved' | 'offline'

export interface WorkstationOccupancy {
  readonly state: WorkstationState
  readonly agentId: string | null
}

export interface WorkstationConfig {
  readonly id: WorkstationId
  readonly instanceId: number
  readonly workspaceId: WorkspaceId
  readonly slot: WorkstationSlot
  readonly role: string
  readonly localTransform: Transform3D
  readonly localMatrix: Mat4
  readonly worldTransform: Transform3D
  readonly worldMatrix: Mat4
  readonly anchors: Readonly<Record<WorkstationAnchorName, SpatialAnchor>>
  readonly occupancy: WorkstationOccupancy
}

export type AgentPose = 'idle' | 'walk' | 'sit' | 'type' | 'talk' | 'stand'
export type AgentRouteMode = 'stationary' | 'ping-pong'

export interface AgentAssignment {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly workspaceId: WorkspaceId
  readonly workstationId: WorkstationId
  readonly routeId: string
  readonly routeMode: AgentRouteMode
  readonly collisionRadius: number
  readonly routeStartId: PathNodeId
  readonly destinationId: PathNodeId
  readonly anchor: WorkstationAnchorName
  readonly pose: AgentPose
  readonly task: string
  readonly phase: string
  readonly progress: number
  readonly color: string
  readonly model: string
  readonly tools: readonly string[]
}

export type PathNodeKind = 'main' | 'department' | 'workstation-approach' | 'landmark'
export type PathEdgeKind = 'main' | 'department' | 'workstation-approach'
export type PathNodeId = string

export interface PathNode {
  readonly id: PathNodeId
  readonly position: Vec3
  readonly kind: PathNodeKind
  readonly clearance: number
  readonly workspaceId?: WorkspaceId
  readonly workstationId?: WorkstationId
  readonly label?: string
}

export interface PathEdge {
  readonly id: string
  readonly from: PathNodeId
  readonly to: PathNodeId
  readonly kind: PathEdgeKind
  readonly width: number
  readonly cost: number
  readonly bidirectional: boolean
}

export interface PathGraph {
  readonly nodes: readonly PathNode[]
  readonly edges: readonly PathEdge[]
}

export interface PathResult {
  readonly found: boolean
  readonly nodeIds: readonly PathNodeId[]
  readonly edgeIds: readonly string[]
  readonly points: readonly Vec3[]
  readonly totalCost: number
  readonly visitedCount: number
}

export type SceneQualityId = 'high' | 'balanced' | 'low' | 'read-only'
export type SceneLod = 0 | 1 | 2

export interface SceneQuality {
  readonly id: SceneQualityId
  readonly label: string
  readonly dpr: Vec2
  readonly focusedWorkspaceLod: SceneLod
  readonly adjacentWorkspaceLod: SceneLod
  readonly distantWorkspaceLod: SceneLod
  readonly maxFullyAnimatedAgents: number
  readonly distantAgentFps: number
  readonly maxDynamicScreens: number
  readonly shadowMode: 'focused' | 'active-only' | 'off'
  readonly contactShadowsInOverview: boolean
  readonly triangleTarget: number
  readonly triangleHardLimit: number
  readonly drawCallTarget: number
  readonly drawCallHardLimit: number
  readonly textureMemoryLimitMb: number
  readonly readOnly: boolean
}

export interface CameraPreset {
  readonly id: FocusId
  readonly target: Vec3
  readonly position: Vec3
  readonly zoom: number
  readonly zoomRange: Vec2
  readonly orthoWidth?: number
  readonly viewShiftY?: number
}

export interface CameraControlConfig {
  readonly overviewTarget: Vec3
  readonly overviewPosition: Vec3
  readonly overviewResponsiveZoom: Vec2
  readonly agentOffset: Vec3
  readonly agentZoomRange: Vec2
  readonly polarAngleRange: Vec2
  readonly panBounds: Readonly<{ minX: number; maxX: number; minZ: number; maxZ: number }>
  readonly allowFullAzimuth: boolean
  readonly hudSafeArea: Readonly<{ top: number; right: number; bottom: number; left: number }>
}
