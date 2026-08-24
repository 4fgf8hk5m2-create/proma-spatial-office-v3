import { describe, expect, it } from 'vitest'

import { snapshotStreamEndpoint, subscribeAdapterSnapshot } from '../src/adapters/subscribeSnapshot'

describe('adapter snapshot subscribe', () => {
  it('points the stream at the same BFF host as snapshot', () => {
    expect(snapshotStreamEndpoint()).toMatch(/\/api\/adapter\/snapshot\/stream$/)
  })

  it('forwards connected snapshots and unsubscribes by closing the source', () => {
    const closed: string[] = []
    const seen: string[] = []
    let instance: {
      onmessage: ((event: { data: string }) => void) | null
      onerror: (() => void) | null
      close: () => void
    }
    class FakeEventSource {
      onmessage: ((event: { data: string }) => void) | null = null
      onerror: (() => void) | null = null
      constructor(public url: string) {
        instance = this
      }
      close() {
        closed.push(this.url)
      }
    }
    const stop = subscribeAdapterSnapshot((snapshot) => seen.push(snapshot.revision), {
      EventSourceImpl: FakeEventSource as unknown as new (url: string) => EventSource,
    })
    instance!.onmessage?.({
      data: JSON.stringify({
        revision: 'live-1',
        source: 'proma',
        connected: true,
        agents: [],
      }),
    })
    instance!.onmessage?.({
      data: JSON.stringify({ revision: 'bad', source: 'proma', connected: false, agents: [] }),
    })
    stop()
    expect(seen).toEqual(['live-1'])
    expect(closed).toHaveLength(1)
  })
})
