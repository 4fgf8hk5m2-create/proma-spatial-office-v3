import { useEffect, useState } from 'react'
import { loadAdapterSnapshot } from '../adapters/loadSnapshot'
import { subscribeAdapterSnapshot } from '../adapters/subscribeSnapshot'
import type { AdapterSnapshot } from '../adapters/promaAdapter'
import { mockPromaAdapter } from '../adapters/promaAdapter'

const POLL_MS = 5000
const STREAM_GRACE_MS = 8000

export function useAdapterSnapshot() {
  const [snapshot, setSnapshot] = useState<AdapterSnapshot>(() => ({
    revision: 'boot',
    source: 'mock',
    connected: false,
    agents: [],
  }))

  useEffect(() => {
    let cancelled = false
    let poll: number | null = null
    let streaming = false

    const applyLive = (live: AdapterSnapshot) => {
      if (!cancelled) {
        streaming = true
        setSnapshot(live)
      }
    }

    const pull = async () => {
      const live = await loadAdapterSnapshot()
      if (cancelled) return
      if (live) {
        setSnapshot(live)
        return
      }
      const fallback = await mockPromaAdapter.getSnapshot()
      if (!cancelled) setSnapshot(fallback)
    }

    const startPoll = () => {
      if (poll != null || cancelled) return
      void pull()
      poll = window.setInterval(() => { void pull() }, POLL_MS)
    }

    void pull()
    const stopStream = subscribeAdapterSnapshot(applyLive, { onError: startPoll })
    const grace = window.setTimeout(() => {
      if (!streaming) startPoll()
    }, STREAM_GRACE_MS)

    return () => {
      cancelled = true
      stopStream()
      window.clearTimeout(grace)
      if (poll != null) window.clearInterval(poll)
    }
  }, [])

  return snapshot
}
