import { describe, expect, it } from 'vitest'
import { createSnapshotHub } from '../server/adapter/snapshotHub.mjs'

describe('snapshot hub', () => {
  it('emits only when revision changes', () => {
    let tick = 0
    const snapshots = [
      { revision: 'a', source: 'proma', connected: true, agents: [] },
      { revision: 'a', source: 'proma', connected: true, agents: [] },
      { revision: 'b', source: 'proma', connected: true, agents: [] },
    ]
    const received = []
    const hub = createSnapshotHub({
      hermesHome: '/tmp/unused',
      intervalMs: 60_000,
      build: () => snapshots[Math.min(tick, snapshots.length - 1)],
    })
    hub.subscribe((snapshot) => received.push(snapshot.revision))
    hub.start()
    expect(received).toEqual(['a'])
    tick = 1
    hub.emitIfChanged()
    expect(received).toEqual(['a'])
    tick = 2
    hub.emitIfChanged()
    expect(received).toEqual(['a', 'b'])
    hub.stop()
  })
})
