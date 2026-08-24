export type AdapterCommandResult = {
  accepted: boolean
  auditId?: string
  targetId?: string
  error?: string
}

export function commandEndpoint() {
  if (typeof window !== 'undefined' && /:(4173|4174)$/.test(window.location.host)) {
    return 'http://127.0.0.1:8787/api/adapter/command'
  }
  return '/api/adapter/command'
}

export async function sendAdapterCommand(
  command: { targetId: string; text: string },
  fetcher: typeof fetch = fetch,
): Promise<AdapterCommandResult> {
  const response = await fetcher(commandEndpoint(), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(command),
  })
  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!payload || typeof payload !== 'object') {
    return { accepted: false, error: `http_${response.status}` }
  }
  const body = payload as AdapterCommandResult
  if (typeof body.accepted !== 'boolean') {
    return { accepted: false, error: `http_${response.status}` }
  }
  return body
}
