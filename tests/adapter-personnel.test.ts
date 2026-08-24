import { describe, expect, it } from 'vitest'
import { isAdapterSnapshot, loadAdapterSnapshot } from '../src/adapters/loadSnapshot'
import { countPersonnel, personnelRowsFromSnapshot } from '../src/adapters/personnelRows'
import type { AdapterSnapshot } from '../src/adapters/promaAdapter'

const live: AdapterSnapshot = {
  revision: 'abc123abc123abcd',
  source: 'proma',
  connected: true,
  agents: [
    {
      agentId: 'sitpmv1',
      taskId: 'sess-1',
      state: 'running',
      milestoneLabel: '态势 PM -V1.0 · receiving stream response',
      completedWeight: 0,
      totalWeight: 0,
      updatedAt: '2026-08-22T12:00:00.000Z',
    },
    {
      agentId: 'kreportpmv1',
      taskId: null,
      state: 'waiting',
      milestoneLabel: 'K 报 PM -V1.0 · 等待裁决',
      completedWeight: 1,
      totalWeight: 2,
      updatedAt: '2026-08-22T12:00:00.000Z',
    },
  ],
}

describe('adapter snapshot contract', () => {
  it('accepts a connected proma snapshot and rejects a disconnected one for live HUD', async () => {
    expect(isAdapterSnapshot(live)).toBe(true)
    const loaded = await loadAdapterSnapshot(async () => new Response(JSON.stringify(live), { status: 200 }))
    expect(loaded?.connected).toBe(true)
    const down = await loadAdapterSnapshot(async () => { throw new Error('offline') })
    expect(down).toBeNull()
    const mocked = await loadAdapterSnapshot(async () => new Response(JSON.stringify({ ...live, connected: false }), { status: 200 }))
    expect(mocked).toBeNull()
  })

  it('turns snapshot agents into personnel rows without inventing progress', () => {
    const rows = personnelRowsFromSnapshot(live)
    expect(rows[0]).toMatchObject({
      id: 'sitpmv1',
      name: '态势 PM -V1.0',
      detail: 'receiving stream response',
      stateLabel: '执行',
      progress: null,
    })
    expect(rows[1]?.progress).toBe(50)
    expect(countPersonnel(rows)).toEqual({ running: 1, waiting: 1 })
  })

  it('orders live rows CEO → PM → workers', () => {
    const shuffled: AdapterSnapshot = {
      ...live,
      agents: [
        live.agents[1],
        {
          agentId: 'collectv1',
          taskId: null,
          state: 'idle',
          milestoneLabel: '采集工人 V1.0',
          completedWeight: 0,
          totalWeight: 0,
          updatedAt: '2026-08-22T12:00:00.000Z',
        },
        {
          agentId: 'default',
          taskId: null,
          state: 'idle',
          milestoneLabel: 'default',
          completedWeight: 0,
          totalWeight: 0,
          updatedAt: '2026-08-22T12:00:00.000Z',
        },
        live.agents[0],
        {
          agentId: 'scoutv1',
          taskId: null,
          state: 'idle',
          milestoneLabel: 'world monitor 专职工人 V1.0',
          completedWeight: 0,
          totalWeight: 0,
          updatedAt: '2026-08-22T12:00:00.000Z',
        },
      ],
    }
    expect(personnelRowsFromSnapshot(shuffled).map((row) => row.id)).toEqual([
      'default',
      'sitpmv1',
      'kreportpmv1',
      'scoutv1',
      'collectv1',
    ])
    expect(personnelRowsFromSnapshot(shuffled)[0]).toMatchObject({ id: 'default', name: 'CEO' })
  })
})
