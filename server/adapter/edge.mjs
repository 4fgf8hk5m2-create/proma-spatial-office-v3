import { createServer, request as httpRequest } from 'node:http'
import { createGzip } from 'node:zlib'

const HOSTS = String(process.env.ADAPTER_EDGE_HOSTS || process.env.ADAPTER_EDGE_HOST || '127.0.0.1')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)
const PORT = Number(process.env.ADAPTER_EDGE_PORT || 8790)
const UI = new URL(process.env.ADAPTER_EDGE_UI || 'http://127.0.0.1:4174')
const BFF = new URL(process.env.ADAPTER_EDGE_BFF || 'http://127.0.0.1:8787')

export function upstreamFor(pathname, { bff = BFF, ui = UI } = {}) {
  if (pathname === '/healthz' || pathname.startsWith('/api/adapter')) return bff
  return ui
}

export function cacheControlFor(pathname) {
  if (pathname.startsWith('/assets/')) return 'public, max-age=31536000, immutable'
  if (pathname.startsWith('/campus-preview/') || pathname.startsWith('/login/')) {
    return 'public, max-age=86400'
  }
  return null
}

export function shouldGzip(pathname, contentType = '', acceptEncoding = '', upstreamEncoding = '') {
  if (!String(acceptEncoding).includes('gzip')) return false
  if (pathname === '/healthz' || pathname.startsWith('/api/adapter')) return false
  if (/(?:^|\b)(?:gzip|br|deflate|zstd)(?:\b|$)/i.test(String(upstreamEncoding))) return false
  return /javascript|ecmascript|css|json|svg|html|xml|text\/plain|wasm/.test(String(contentType))
}

function createEdgeServer() {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`).pathname
    const dest = upstreamFor(pathname)
    const headers = {
      ...request.headers,
      host: dest.host,
    }
    const upstream = httpRequest({
      protocol: dest.protocol,
      hostname: dest.hostname,
      port: dest.port,
      path: request.url,
      method: request.method,
      headers,
    }, (incoming) => {
      const outgoing = { ...incoming.headers }
      const cache = cacheControlFor(pathname)
      if (cache) outgoing['cache-control'] = cache
      const gzip = shouldGzip(
        pathname,
        outgoing['content-type'],
        request.headers['accept-encoding'],
        outgoing['content-encoding'],
      )
      if (gzip) {
        outgoing['content-encoding'] = 'gzip'
        outgoing['vary'] = 'Accept-Encoding'
        delete outgoing['content-length']
        response.writeHead(incoming.statusCode ?? 502, outgoing)
        incoming.pipe(createGzip()).pipe(response)
        return
      }
      response.writeHead(incoming.statusCode ?? 502, outgoing)
      incoming.pipe(response)
    })
    upstream.on('error', () => {
      response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end('edge upstream down')
    })
    request.pipe(upstream)
  })
  server.requestTimeout = 0
  server.headersTimeout = 0
  server.timeout = 0
  return server
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const host of HOSTS) {
    createEdgeServer().listen(PORT, host, () => {
      process.stdout.write(`adapter-edge listening on http://${host}:${PORT} ui=${UI.origin} bff=${BFF.origin}\n`)
    })
  }
}
