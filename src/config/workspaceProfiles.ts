import { agentAssignmentById } from './agents'
import type { WorkspaceId } from '../domain/types'

/** Workspace click only sets the default command / personnel focus. No 3D seat bind. */
export const WORKSPACE_COMMAND_PROFILES = {
  situation: 'sitpmv1',
  portrait: 'personpmv1',
  institution: 'instpmv1',
  kreport: 'kreportpmv1',
  operations: 'opsv1',
} as const satisfies Partial<Record<WorkspaceId, string>>

/** Skill Lead campus actors → Bot profiles. Display names stay English. */
export const CAMPUS_LEAD_PROFILES = {
  'ceo-chair': 'default',
  lin: 'sitpmv1',
  song: 'personpmv1',
  gu: 'instpmv1',
  qin: 'kreportpmv1',
  'ops-lead': 'opsv1',
} as const

/**
 * Leftover seated workers → remaining Bots. Same desk, same zone.
 * Shared crafts (采集/核验) are assigned, not duplicated across floors.
 */
export const CAMPUS_WORKER_PROFILES = {
  yu: 'scoutv1',
  han: 'rocketv1',
  he: 'collectv1',
  luo: 'writev1',
  wen: 'xv1',
  tang: 'analystv1',
  'runtime-engineer': 'test11',
} as const

export const CAMPUS_COMMAND_PROFILES = {
  ...CAMPUS_LEAD_PROFILES,
  ...CAMPUS_WORKER_PROFILES,
} as const

const PROFILE_CAMPUS_AGENTS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(CAMPUS_COMMAND_PROFILES).map(([campusId, profileId]) => [profileId, campusId]),
)

export function campusAgentForProfile(profileId: string): string | null {
  return PROFILE_CAMPUS_AGENTS[profileId] ?? null
}

export function workspaceIdForProfile(profileId: string): WorkspaceId | null {
  const campusId = campusAgentForProfile(profileId)
  if (!campusId) return null
  return agentAssignmentById.get(campusId)?.workspaceId ?? null
}

export type WorkspaceCommandProfileId = (typeof WORKSPACE_COMMAND_PROFILES)[keyof typeof WORKSPACE_COMMAND_PROFILES]

export const DEFAULT_LIVE_COMMAND_TARGET = 'test11'

export function commandProfileForWorkspace(workspaceId: WorkspaceId): string | null {
  return WORKSPACE_COMMAND_PROFILES[workspaceId as keyof typeof WORKSPACE_COMMAND_PROFILES] ?? null
}

export function commandProfileForCampusAgent(agentId: string): string | null {
  return CAMPUS_COMMAND_PROFILES[agentId as keyof typeof CAMPUS_COMMAND_PROFILES] ?? null
}

export function isCampusAgentId(agentId: string): boolean {
  return agentAssignmentById.has(agentId)
}

/** Profile the HUD should treat as selected, or null when a campus extra should not steal the dock. */
export function liveFocusProfileId(selectedAgentId: string | null): string | null {
  if (!selectedAgentId) return null
  const fromCampus = commandProfileForCampusAgent(selectedAgentId)
  if (fromCampus) return fromCampus
  if (isCampusAgentId(selectedAgentId)) return null
  return selectedAgentId
}

export function isPersonnelRowSelected(rowId: string, selectedAgentId: string | null): boolean {
  if (!selectedAgentId) return false
  if (rowId === selectedAgentId) return true
  return liveFocusProfileId(selectedAgentId) === rowId
}

/** Live dock target, or null when the selection has no Bot (send stays disabled). */
export function resolveLiveCommandTarget(selectedAgentId: string | null): string | null {
  return liveFocusProfileId(selectedAgentId)
}

/** CEO → PM（态势/人物/机构/K报/运维）→ 工人 → 沙盒/未挂名. Campus ids share rank with their Bot. */
export const PERSONNEL_SORT_RANK: Readonly<Record<string, number>> = {
  default: 10,
  'ceo-chair': 10,
  sitpmv1: 20,
  lin: 20,
  personpmv1: 21,
  song: 21,
  instpmv1: 22,
  gu: 22,
  kreportpmv1: 23,
  qin: 23,
  opsv1: 24,
  'ops-lead': 24,
  test11: 25,
  'runtime-engineer': 25,
  scoutv1: 30,
  yu: 30,
  rocketv1: 31,
  han: 31,
  collectv1: 32,
  he: 32,
  writev1: 33,
  luo: 33,
  xv1: 34,
  wen: 34,
  analystv1: 26,
  tang: 26,
  proma: 90,
  'dispatch-scheduler': 91,
}

export function personnelSortRank(id: string): number {
  return PERSONNEL_SORT_RANK[id] ?? 100
}

export function comparePersonnelIds(left: string, right: string): number {
  const delta = personnelSortRank(left) - personnelSortRank(right)
  return delta !== 0 ? delta : left.localeCompare(right)
}
