import { useEffect, useState } from 'react'
import { loadTranscript, type TranscriptPayload } from '../adapters/loadTranscript'

const POLL_MS = 800

const empty: TranscriptPayload = {
  ok: false,
  targetId: '',
  sessionId: null,
  running: false,
  messages: [],
}

export function useCommandTranscript(targetId: string, enabled: boolean) {
  const [transcript, setTranscript] = useState<TranscriptPayload>(empty)

  useEffect(() => {
    if (!enabled || !targetId) {
      setTranscript(empty)
      return
    }
    let cancelled = false
    const pull = async () => {
      const next = await loadTranscript(targetId)
      if (!cancelled && next) setTranscript(next)
    }
    void pull()
    const timer = window.setInterval(() => { void pull() }, POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [enabled, targetId])

  return transcript
}
