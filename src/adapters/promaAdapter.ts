export type AdapterTaskState = 'idle' | 'running' | 'waiting' | 'blocked' | 'complete'

export type AdapterAgentState = {
  agentId: string
  taskId: string | null
  state: AdapterTaskState
  milestoneLabel: string
  completedWeight: number
  totalWeight: number
  updatedAt: string
}

export type AdapterSnapshot = {
  revision: string
  source: 'mock' | 'proma'
  connected: boolean
  agents: AdapterAgentState[]
}

export type AdapterCommand = {
  targetId: string
  text: string
  attachmentUrls?: string[]
}

export interface PromaRuntimeAdapter {
  readonly mode: 'mock' | 'proma'
  getSnapshot(): Promise<AdapterSnapshot>
  sendCommand(command: AdapterCommand): Promise<{ accepted: boolean; auditId: string }>
  subscribe(listener: (snapshot: AdapterSnapshot) => void): () => void
}

const mockStates: AdapterAgentState[] = [
  { agentId: 'proma', taskId: 'task-eu-signal', state: 'running', milestoneLabel: '全局编排 5/8', completedWeight: 5, totalWeight: 8, updatedAt: '2026-08-04T09:44:00Z' },
  { agentId: 'ceo-admin', taskId: 'task-kreport', state: 'waiting', milestoneLabel: '等待裁决 1/2', completedWeight: 1, totalWeight: 2, updatedAt: '2026-08-04T09:43:46Z' },
]

/**
 * UI-only adapter. It never calls Proma/Hermes, reads credentials, or mutates
 * private session files. A production adapter can implement the same contract.
 */
export const mockPromaAdapter: PromaRuntimeAdapter = {
  mode: 'mock',
  async getSnapshot() {
    return {
      revision: 'mock-2026-08-04-a',
      source: 'mock',
      connected: false,
      agents: mockStates,
    }
  },
  async sendCommand() {
    return { accepted: true, auditId: `mock-${Date.now().toString(36)}` }
  },
  subscribe() {
    return () => undefined
  },
}
