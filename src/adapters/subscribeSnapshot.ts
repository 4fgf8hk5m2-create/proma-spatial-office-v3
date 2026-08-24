import type { AdapterSnapshot } from './promaAdapter'
import { isAdapterSnapshot, snapshotEndpoint } from './loadSnapshot'

export function snapshotStreamEndpoint() {
  const base = snapshotEndpoint()
  return base.endsWith('/snapshot') ? `${base}/stream` : '/api/adapter/snapshot/stream'
}

type StreamMessage = { data: string }

type EventSourceLike = {
  onmessage: ((event: StreamMessage) => void) | null
  onerror: (() => void) | null
  close: () => void
}

type EventSourceCtor = new (url: string, init?: { withCredentials?: boolean }) => EventSourceLike

export function subscribeAdapterSnapshot(
  listener: (snapshot: AdapterSnapshot) => void,
  {
    EventSourceImpl,
    onError,
  }: {
    EventSourceImpl?: EventSourceCtor
    onError?: () => void
  } = {},
): () => void {
  const Ctor = EventSourceImpl ?? (typeof EventSource === 'undefined' ? undefined : EventSource)
  if (!Ctor) {
    onError?.()
    return () => undefined
  }

  const source = new Ctor(snapshotStreamEndpoint(), { withCredentials: true })
  source.onmessage = (event: StreamMessage) => {
    try {
      const payload: unknown = JSON.parse(event.data)
      if (isAdapterSnapshot(payload) && payload.connected) listener(payload)
    } catch {
      // ignore malformed frames
    }
  }
  source.onerror = () => {
    source.close()
    onError?.()
  }
  return () => source.close()
}
