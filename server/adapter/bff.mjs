import { createServer } from 'node:http'
import { defaultHermesHome } from './buildSnapshot.mjs'
import { readTranscript } from './readTranscript.mjs'
import { dispatchCommand, parseCommandBody, resolveCommandTarget } from './sendCommand.mjs'
import { createSnapshotHub } from './snapshotHub.mjs'
import {
  clearSessionCookie,
  createSession,
  destroySession,
  readGate,
  sessionCookie,
  sessionFromRequest,
  setupRequired,
  verifyPassword,
  writeGate,
} from './auth.mjs'
import { allowedOrigin } from './origins.mjs'

const HOST = process.env.ADAPTER_BFF_HOST || '127.0.0.1'
const PORT = Number(process.env.ADAPTER_BFF_PORT || 8787)
const HERMES_HOME = defaultHermesHome()
const snapshotHub = createSnapshotHub({ hermesHome: HERMES_HOME }).start()

const OPEN_PATHS = new Set([
  '/healthz',
  '/api/adapter/session',
  '/api/adapter/login',
  '/api/adapter/setup',
  '/api/adapter/logout',
])

function requestSecure(request) {
  return String(request.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https'
}

function corsHeaders(origin = '') {
  const allow = allowedOrigin(origin) ? origin : ''
  return {
    'Cache-Control': 'no-store',
    ...(allow ? {
      'Access-Control-Allow-Origin': allow,
      'Access-Control-Allow-Credentials': 'true',
    } : {}),
  }
}

function send(response, status, body, origin = '', extraHeaders = {}) {
  const json = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    ...corsHeaders(origin),
    ...extraHeaders,
  })
  response.end(json)
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > 64 * 1024) {
        reject(new Error('payload_too_large'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('invalid_json'))
      }
    })
    request.on('error', reject)
  })
}

function issueSession(response, origin, username, gateHash, secure = false) {
  const issued = createSession(username, gateHash)
  send(response, 200, { ok: true, authenticated: true, username }, origin, {
    'Set-Cookie': sessionCookie(issued.token, undefined, { secure }),
  })
}

const server = createServer((request, response) => {
  const origin = request.headers.origin ?? ''
  if (request.method === 'OPTIONS') {
    const allow = allowedOrigin(origin)
    response.writeHead(allow ? 204 : 403, {
      ...(allow ? {
        ...corsHeaders(origin),
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Accept, Content-Type',
      } : {}),
    })
    response.end()
    return
  }

  const url = new URL(request.url ?? '/', `http://${HOST}:${PORT}`)

  if (request.method === 'GET' && url.pathname === '/healthz') {
    send(response, 200, { ok: true }, origin)
    return
  }

  if (request.method === 'GET' && url.pathname === '/api/adapter/session') {
    const { gate, session } = sessionFromRequest(request, HERMES_HOME)
    send(response, 200, {
      ok: true,
      setupRequired: gate == null,
      authenticated: Boolean(session),
      username: session?.username ?? gate?.username ?? null,
    }, origin)
    return
  }

  if (request.method === 'POST' && url.pathname === '/api/adapter/setup') {
    void (async () => {
      try {
        if (!setupRequired(HERMES_HOME)) {
          send(response, 409, { ok: false, error: 'already_setup' }, origin)
          return
        }
        const body = await readJson(request)
        const saved = writeGate(HERMES_HOME, body.username, body.password)
        if (!saved.ok) {
          send(response, 400, saved, origin)
          return
        }
        issueSession(response, origin, saved.username, saved.hash, requestSecure(request))
      } catch (error) {
        send(response, 400, { ok: false, error: String(error?.message ?? error) }, origin)
      }
    })()
    return
  }

  if (request.method === 'POST' && url.pathname === '/api/adapter/login') {
    void (async () => {
      try {
        const gate = readGate(HERMES_HOME)
        if (!gate) {
          send(response, 409, { ok: false, error: 'setup_required' }, origin)
          return
        }
        const body = await readJson(request)
        const username = String(body.username ?? '').trim()
        if (username !== gate.username || !verifyPassword(gate, body.password)) {
          send(response, 401, { ok: false, error: 'bad_credentials' }, origin)
          return
        }
        issueSession(response, origin, gate.username, gate.hash, requestSecure(request))
      } catch (error) {
        send(response, 400, { ok: false, error: String(error?.message ?? error) }, origin)
      }
    })()
    return
  }

  if (request.method === 'POST' && url.pathname === '/api/adapter/logout') {
    const { token } = sessionFromRequest(request, HERMES_HOME)
    destroySession(token)
    send(response, 200, { ok: true, authenticated: false }, origin, {
      'Set-Cookie': clearSessionCookie(requestSecure(request)),
    })
    return
  }

  if (!OPEN_PATHS.has(url.pathname)) {
    const { session } = sessionFromRequest(request, HERMES_HOME)
    if (!session) {
      send(response, 401, { error: 'unauthorized' }, origin)
      return
    }
  }

  if (request.method === 'GET' && url.pathname === '/api/adapter/snapshot') {
    try {
      send(response, 200, snapshotHub.current(), origin)
    } catch (error) {
      send(response, 500, { error: 'snapshot_failed', message: String(error?.message ?? error) }, origin)
    }
    return
  }
  if (request.method === 'GET' && url.pathname === '/api/adapter/snapshot/stream') {
    const allow = allowedOrigin(origin) ? origin : ''
    if (origin && !allow) {
      send(response, 403, { error: 'origin_not_allowed' }, origin)
      return
    }
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...corsHeaders(origin),
    })
    const writeSnap = (snapshot) => {
      response.write(`id: ${snapshot.revision}\ndata: ${JSON.stringify(snapshot)}\n\n`)
    }
    try {
      writeSnap(snapshotHub.current())
    } catch (error) {
      response.write(`event: error\ndata: ${JSON.stringify({ error: String(error?.message ?? error) })}\n\n`)
    }
    const unsubscribe = snapshotHub.subscribe(writeSnap)
    const heartbeat = setInterval(() => {
      response.write(': ping\n\n')
    }, 15000)
    heartbeat.unref?.()
    request.on('close', () => {
      unsubscribe()
      clearInterval(heartbeat)
    })
    return
  }
  if (request.method === 'GET' && url.pathname === '/api/adapter/transcript') {
    try {
      send(response, 200, readTranscript(HERMES_HOME, url.searchParams.get('targetId') ?? ''), origin)
    } catch (error) {
      send(response, 500, { ok: false, error: 'transcript_failed', message: String(error?.message ?? error) }, origin)
    }
    return
  }
  if (request.method === 'POST' && url.pathname === '/api/adapter/command') {
    void (async () => {
      try {
        const parsed = parseCommandBody(await readJson(request))
        if (!parsed.ok) {
          send(response, 400, { accepted: false, error: parsed.error }, origin)
          return
        }
        const target = resolveCommandTarget(parsed.targetId, HERMES_HOME)
        if (!target.ok) {
          send(response, 400, { accepted: false, error: target.error }, origin)
          return
        }
        const result = dispatchCommand({
          targetId: target.targetId,
          text: parsed.text,
          hermesHome: HERMES_HOME,
        })
        send(response, result.accepted ? 202 : 500, result, origin)
      } catch (error) {
        const code = error?.message === 'invalid_json' || error?.message === 'payload_too_large'
          ? 400
          : 500
        send(response, code, { accepted: false, error: String(error?.message ?? error) }, origin)
      }
    })()
    return
  }
  send(response, 404, { error: 'not_found' }, origin)
})

server.listen(PORT, HOST, () => {
  process.stdout.write(`adapter-bff listening on http://${HOST}:${PORT}\n`)
})
