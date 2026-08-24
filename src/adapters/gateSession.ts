export function adapterOrigin() {
  if (typeof window !== 'undefined' && /:(4173|4174)$/.test(window.location.host)) {
    return 'http://127.0.0.1:8787'
  }
  return ''
}

export function adapterUrl(path: string) {
  return `${adapterOrigin()}${path}`
}

export function adapterFetch(input: string, init: RequestInit = {}) {
  return fetch(input, {
    ...init,
    credentials: 'include',
    headers: { Accept: 'application/json', ...init.headers },
  })
}

export type GateSession = {
  ok: boolean
  setupRequired: boolean
  authenticated: boolean
  username: string | null
  error?: string
}

export async function loadGateSession(): Promise<GateSession> {
  try {
    const response = await adapterFetch(adapterUrl('/api/adapter/session'))
    const payload = await response.json() as GateSession
    if (!payload || typeof payload.ok !== 'boolean') {
      return { ok: false, setupRequired: false, authenticated: false, username: null, error: 'bad_session' }
    }
    return payload
  } catch {
    return { ok: false, setupRequired: false, authenticated: false, username: null, error: 'bff_unreachable' }
  }
}

export async function submitGate(kind: 'login' | 'setup', username: string, password: string) {
  const response = await adapterFetch(adapterUrl(`/api/adapter/${kind}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const payload = await response.json().catch(() => null) as { ok?: boolean; error?: string; username?: string } | null
  if (!response.ok || !payload?.ok) {
    return { ok: false as const, error: payload?.error ?? `http_${response.status}` }
  }
  return { ok: true as const, username: payload.username ?? username }
}

export async function logoutGate() {
  try {
    await adapterFetch(adapterUrl('/api/adapter/logout'), { method: 'POST' })
  } catch {
    // still leave the floor
  }
}
