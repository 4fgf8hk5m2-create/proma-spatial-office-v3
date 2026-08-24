import { createServer } from 'node:http'
import { buildSnapshot, defaultHermesHome } from './buildSnapshot.mjs'

const HOST = '127.0.0.1'
const PORT = Number(process.env.ADAPTER_BFF_PORT || 8787)

function send(response, status, body) {
  const json = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
  })
  response.end(json)
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://${HOST}:${PORT}`)
  if (request.method === 'GET' && url.pathname === '/healthz') {
    send(response, 200, { ok: true, hermesHome: defaultHermesHome() })
    return
  }
  if (request.method === 'GET' && url.pathname === '/api/adapter/snapshot') {
    send(response, 200, buildSnapshot())
    return
  }
  send(response, 404, { error: 'not_found' })
})

await new Promise((resolve, reject) => {
  server.listen(PORT, HOST, resolve)
  server.on('error', reject)
})

const snapshot = await fetch(`http://${HOST}:${PORT}/api/adapter/snapshot`).then((res) => {
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
})
const health = await fetch(`http://${HOST}:${PORT}/healthz`).then((res) => res.json())
const missing = await fetch(`http://${HOST}:${PORT}/nope`).then((res) => res.status)

await new Promise((resolve) => server.close(resolve))

if (!snapshot.connected || snapshot.source !== 'proma' || !Array.isArray(snapshot.agents)) {
  throw new Error('snapshot contract failed')
}
if (!health.ok) throw new Error('health failed')
if (missing !== 404) throw new Error('404 contract failed')

process.stdout.write(JSON.stringify({
  ok: true,
  host: `http://${HOST}:${PORT}`,
  revision: snapshot.revision,
  agents: snapshot.agents.length,
  states: Object.fromEntries(snapshot.agents.map((agent) => [agent.agentId, agent.state])),
}, null, 2) + '\n')
