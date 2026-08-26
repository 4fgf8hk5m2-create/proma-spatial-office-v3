import { describe, expect, it } from 'vitest'
import { allowedOrigin, cookieShouldBeSecure, listedOrigins } from '../server/adapter/origins.mjs'
import { sessionCookie } from '../server/adapter/auth.mjs'

describe('adapter public origins', () => {
  it('keeps local vite preview and listed HTTPS hosts', () => {
    expect(allowedOrigin('http://127.0.0.1:4173')).toBe(true)
    expect(allowedOrigin('https://evil.example')).toBe(false)
    expect(allowedOrigin('https://p-floor.vercel.app', { extra: 'https://p-floor.vercel.app' })).toBe(true)
    expect(listedOrigins('https://a.vercel.app, https://b.vercel.app')).toEqual([
      'https://a.vercel.app',
      'https://b.vercel.app',
    ])
  })

  it('can allow vercel.app hosts when asked, and marks cookies Secure on HTTPS', () => {
    expect(allowedOrigin('https://p-floor-abc.vercel.app', { allowVercel: '1' })).toBe(true)
    expect(allowedOrigin('http://p-floor-abc.vercel.app', { allowVercel: '1' })).toBe(false)
    expect(cookieShouldBeSecure({ forwardedProto: 'https' })).toBe(true)
    expect(cookieShouldBeSecure({ forwardedProto: 'http' })).toBe(false)
    expect(sessionCookie('tok', 60, { secure: true })).toContain('Secure')
  })

  it('can allow Cloudflare tunnel hosts when asked', () => {
    expect(allowedOrigin('https://abc.trycloudflare.com', { allowCloudflare: '1' })).toBe(true)
    expect(allowedOrigin('http://abc.trycloudflare.com', { allowCloudflare: '1' })).toBe(false)
    expect(allowedOrigin('https://abc.pages.dev', { allowCloudflare: '1' })).toBe(false)
    expect(allowedOrigin('https://evil.example', { allowCloudflare: '1' })).toBe(false)
  })

  it('can allow github.io hosts when asked', () => {
    expect(allowedOrigin('https://4fgf8hk5m2-create.github.io', { allowGithubPages: '1' })).toBe(true)
    expect(allowedOrigin('http://4fgf8hk5m2-create.github.io', { allowGithubPages: '1' })).toBe(false)
    expect(allowedOrigin('https://evil.example', { allowGithubPages: '1' })).toBe(false)
  })

  it('can allow Tailscale MagicDNS hosts when asked', () => {
    expect(allowedOrigin('https://oliviamac-mini.tail317776.ts.net', { allowTailscale: '1' })).toBe(true)
    expect(allowedOrigin('http://oliviamac-mini.tail317776.ts.net:8790', { allowTailscale: '1' })).toBe(true)
    expect(allowedOrigin('https://evil.example', { allowTailscale: '1' })).toBe(false)
  })
})
