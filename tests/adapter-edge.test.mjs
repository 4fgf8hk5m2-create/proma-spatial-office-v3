import { describe, expect, it } from 'vitest'
import { cacheControlFor, shouldGzip, upstreamFor } from '../server/adapter/edge.mjs'

describe('adapter edge cache and gzip', () => {
  it('long-caches hashed assets and login/campus files', () => {
    expect(cacheControlFor('/assets/index-abc.js')).toContain('immutable')
    expect(cacheControlFor('/login/campus.jpg')).toContain('86400')
    expect(cacheControlFor('/campus-preview/x.glb')).toContain('86400')
    expect(cacheControlFor('/')).toBe(null)
    expect(cacheControlFor('/api/adapter/session')).toBe(null)
  })

  it('gzips JS/CSS/HTML when the browser asks, never the BFF', () => {
    expect(shouldGzip('/assets/a.js', 'text/javascript', 'gzip, deflate')).toBe(true)
    expect(shouldGzip('/index.html', 'text/html', 'gzip')).toBe(true)
    expect(shouldGzip('/login/campus.jpg', 'image/jpeg', 'gzip')).toBe(false)
    expect(shouldGzip('/api/adapter/snapshot/stream', 'text/event-stream', 'gzip')).toBe(false)
    expect(shouldGzip('/assets/a.js', 'text/javascript', 'identity')).toBe(false)
    expect(shouldGzip('/assets/a.js', 'text/javascript', 'gzip', 'gzip')).toBe(false)
    expect(shouldGzip('/index.html', 'text/html', 'gzip', 'br')).toBe(false)
  })

  it('keeps API on the BFF', () => {
    const bff = new URL('http://127.0.0.1:8787')
    const ui = new URL('http://127.0.0.1:4174')
    expect(upstreamFor('/api/adapter/session', { bff, ui })).toBe(bff)
    expect(upstreamFor('/', { bff, ui })).toBe(ui)
  })
})
