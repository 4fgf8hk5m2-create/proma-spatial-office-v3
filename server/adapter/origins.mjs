const LOCAL_DEV = [
  'http://127.0.0.1:4173',
  'http://localhost:4173',
  'http://127.0.0.1:4174',
  'http://localhost:4174',
]

export function listedOrigins(raw = process.env.ADAPTER_ALLOWED_ORIGINS ?? '') {
  return String(raw)
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

export function allowedOrigin(origin, {
  extra = process.env.ADAPTER_ALLOWED_ORIGINS,
  allowVercel = process.env.ADAPTER_ALLOW_VERCEL,
} = {}) {
  if (!origin) return false
  const normalized = String(origin).trim().replace(/\/+$/, '')
  if (LOCAL_DEV.includes(normalized)) return true
  if (listedOrigins(extra).includes(normalized)) return true
  const vercelOn = allowVercel === '1' || allowVercel === 'true'
  if (vercelOn) {
    try {
      const url = new URL(normalized)
      if (url.protocol === 'https:' && (url.hostname === 'vercel.app' || url.hostname.endsWith('.vercel.app'))) {
        return true
      }
    } catch {
      return false
    }
  }
  return false
}

export function cookieShouldBeSecure({
  forwardedProto = '',
  force = process.env.ADAPTER_COOKIE_SECURE,
} = {}) {
  if (force === '0' || force === 'false') return false
  if (force === '1' || force === 'true') return true
  return String(forwardedProto).split(',')[0].trim() === 'https'
}
