export * from './agentPlacements'
export * from './agentActivities'
export * from './agents'
export * from './camera'
export * from './navigation'
export * from './quality'
export * from './workspaces'
export * from './workspaceProfiles'
export * from './workstations'

import { agentAssignments } from './agents'
import { campusPathGraph } from './navigation'
import { sceneQualityPresets } from './quality'
import { getWorkspace, workspaces } from './workspaces'
import { getWorkstation, workstations } from './workstations'

export const WORKSPACES = workspaces
export const WORKSTATIONS = workstations
export const AGENT_ASSIGNMENTS = agentAssignments
export const PATH_GRAPH = campusPathGraph
export const SCENE_QUALITY = sceneQualityPresets

export const getWorkspaceById = getWorkspace
export const getWorkstationById = getWorkstation
