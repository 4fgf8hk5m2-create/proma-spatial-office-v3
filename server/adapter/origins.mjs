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

export function isHttpsGithubPages(origin) {
  try {
    const url = new URL(String(origin).trim())
    if (url.protocol !== 'https:') return false
    const host = url.hostname
    return host === 'github.io' || host.endsWith('.github.io')
  } catch {
    return false
  }
}

export function isHttpsTailscale(origin) {
  try {
    const url = new URL(String(origin).trim())
    const host = url.hostname
    const tailnet = host === 'ts.net' || host.endsWith('.ts.net')
    if (!tailnet) return false
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export function isHttpsCloudflareTunnel(origin) {
  try {
    const url = new URL(String(origin).trim())
    if (url.protocol !== 'https:') return false
    const host = url.hostname
    return host === 'trycloudflare.com'
      || host.endsWith('.trycloudflare.com')
      || host === 'cfargotunnel.com'
      || host.endsWith('.cfargotunnel.com')
  } catch {
    return false
  }
}

export function allowedOrigin(origin, {
  extra = process.env.ADAPTER_ALLOWED_ORIGINS,
  allowVercel = process.env.ADAPTER_ALLOW_VERCEL,
  allowCloudflare = process.env.ADAPTER_ALLOW_CLOUDFLARE,
  allowGithubPages = process.env.ADAPTER_ALLOW_GITHUB_PAGES,
  allowTailscale = process.env.ADAPTER_ALLOW_TAILSCALE,
} = {}) {
  if (!origin) return false
  const normalized = String(origin).trim().replace(/\/+$/, '')
  if (LOCAL_DEV.includes(normalized)) return true
  if (listedOrigins(extra).includes(normalized)) return true
  const githubOn = allowGithubPages === '1' || allowGithubPages === 'true'
  if (githubOn && isHttpsGithubPages(normalized)) return true
  const tailscaleOn = allowTailscale === '1' || allowTailscale === 'true'
  if (tailscaleOn && isHttpsTailscale(normalized)) return true
  const cloudflareOn = allowCloudflare === '1' || allowCloudflare === 'true'
  if (cloudflareOn && isHttpsCloudflareTunnel(normalized)) return true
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
