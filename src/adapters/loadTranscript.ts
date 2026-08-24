export type TranscriptMessage = {
  id: string
  role: 'user' | 'assistant' | 'tool'
  text: string
  thinking: string
  at: number
}

export type TranscriptPayload = {
  ok: boolean
  targetId: string
  sessionId: string | null
  running: boolean
  updatedAt?: string
  messages: TranscriptMessage[]
  error?: string
}

export function transcriptEndpoint(targetId: string) {
  const query = `targetId=${encodeURIComponent(targetId)}`
  if (typeof window !== 'undefined' && /:(4173|4174)$/.test(window.location.host)) {
    return `http://127.0.0.1:8787/api/adapter/transcript?${query}`
  }
  return `/api/adapter/transcript?${query}`
}

export async function loadTranscript(
  targetId: string,
  fetcher: typeof fetch = fetch,
): Promise<TranscriptPayload | null> {
  try {
    const response = await fetcher(transcriptEndpoint(targetId), { headers: { Accept: 'application/json' }, credentials: 'include' })
    if (!response.ok) return null
    const payload = await response.json() as TranscriptPayload
    if (!payload || typeof payload.ok !== 'boolean' || !Array.isArray(payload.messages)) return null
    return payload
  } catch {
    return null
  }
}
