import type { AdapterAgentState, AdapterSnapshot, AdapterTaskState } from './promaAdapter'
import { comparePersonnelIds } from '../config/workspaceProfiles'

export type PersonnelStateLabel = '执行' | '等待' | '移动' | '空闲' | '阻塞' | '完成'

export type PersonnelRow = {
  readonly id: string
  readonly name: string
  readonly detail: string
  readonly state: AdapterTaskState
  readonly stateLabel: PersonnelStateLabel
  readonly color: string
  readonly progress: number | null
}

const STATE_LABEL: Record<AdapterTaskState, PersonnelStateLabel> = {
  running: '执行',
  waiting: '等待',
  idle: '空闲',
  blocked: '阻塞',
  complete: '完成',
}

const PROFILE_DISPLAY_NAME: Record<string, string> = {
  default: 'CEO',
}

const PROFILE_COLOR: Record<string, string> = {
  default: '#dce4ea',
  test11: '#5ed6a1',
  sitpmv1: '#49cce4',
  scoutv1: '#49cce4',
  personpmv1: '#a983e8',
  rocketv1: '#a983e8',
  instpmv1: '#e8b743',
  kreportpmv1: '#f27669',
  opsv1: '#63b8ff',
  writev1: '#f27669',
  collectv1: '#70d9e8',
  xv1: '#c084fc',
  analystv1: '#5ccf98',
}

export function personnelRowsFromSnapshot(snapshot: AdapterSnapshot): PersonnelRow[] {
  return snapshot.agents.map(rowFromAgent).sort((left, right) => comparePersonnelIds(left.id, right.id))
}

function rowFromAgent(agent: AdapterAgentState): PersonnelRow {
  const separator = agent.milestoneLabel.indexOf(' · ')
  const parsedName = separator > 0 ? agent.milestoneLabel.slice(0, separator) : agent.milestoneLabel
  const name = PROFILE_DISPLAY_NAME[agent.agentId] ?? parsedName
  const detail = separator > 0 ? agent.milestoneLabel.slice(separator + 3) : agent.agentId
  const progress = agent.totalWeight > 0
    ? Math.round((agent.completedWeight / agent.totalWeight) * 100)
    : null
  return {
    id: agent.agentId,
    name,
    detail,
    state: agent.state,
    stateLabel: STATE_LABEL[agent.state],
    color: PROFILE_COLOR[agent.agentId] ?? '#9fb0ba',
    progress,
  }
}

export function countPersonnel(rows: readonly PersonnelRow[]) {
  return {
    running: rows.filter((row) => row.state === 'running').length,
    waiting: rows.filter((row) => row.state === 'waiting').length,
  }
}
