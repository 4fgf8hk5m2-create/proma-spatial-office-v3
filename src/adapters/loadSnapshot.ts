import type { AdapterAgentState, AdapterSnapshot, AdapterTaskState } from './promaAdapter'

const TASK_STATES = new Set<AdapterTaskState>(['idle', 'running', 'waiting', 'blocked', 'complete'])

export function isAdapterSnapshot(value: unknown): value is AdapterSnapshot {
  if (!value || typeof value !== 'object') return false
  const snapshot = value as AdapterSnapshot
  if (typeof snapshot.revision !== 'string' || snapshot.revision.length === 0) return false
  if (snapshot.source !== 'mock' && snapshot.source !== 'proma') return false
  if (typeof snapshot.connected !== 'boolean') return false
  if (!Array.isArray(snapshot.agents)) return false
  return snapshot.agents.every(isAdapterAgentState)
}

function isAdapterAgentState(value: unknown): value is AdapterAgentState {
  if (!value || typeof value !== 'object') return false
  const agent = value as AdapterAgentState
  return (
    typeof agent.agentId === 'string' && agent.agentId.length > 0
    && (agent.taskId === null || typeof agent.taskId === 'string')
    && TASK_STATES.has(agent.state)
    && typeof agent.milestoneLabel === 'string'
    && typeof agent.completedWeight === 'number'
    && typeof agent.totalWeight === 'number'
    && typeof agent.updatedAt === 'string'
  )
}

export async function loadAdapterSnapshot(
  fetcher: typeof fetch = fetch,
): Promise<AdapterSnapshot | null> {
  const url = snapshotEndpoint()
  try {
    const response = await fetcher(url, { headers: { Accept: 'application/json' }, credentials: 'include' })
    if (!response.ok) return null
    const payload: unknown = await response.json()
    if (!isAdapterSnapshot(payload) || !payload.connected) return null
    return payload
  } catch {
    return null
  }
}

export function snapshotEndpoint() {
  if (typeof window !== 'undefined' && /:(4173|4174)$/.test(window.location.host)) {
    return 'http://127.0.0.1:8787/api/adapter/snapshot'
  }
  return '/api/adapter/snapshot'
}
