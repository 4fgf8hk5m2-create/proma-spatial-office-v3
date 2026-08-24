import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const DEFAULT_HERMES_HOME = join(homedir(), '.hermes')
export const RUNNING_WINDOW_MS = 10 * 60 * 1000

const WAITING_RE = /等待|裁决|blocked|waiting/i

export function defaultHermesHome() {
  return process.env.HERMES_HOME?.trim() || DEFAULT_HERMES_HOME
}

function isoFromUnix(value) {
  if (value == null || Number.isNaN(Number(value))) return null
  return new Date(Number(value) * 1000).toISOString()
}

function botsDisplayTitle(dir) {
  const profileYaml = join(dir, 'profile.yaml')
  if (!existsSync(profileYaml)) return null
  const text = readFileSync(profileYaml, 'utf8')
  const block = text.match(/(?:^|\n)(?: {2})?hermes-bots:\n([\s\S]*?)(?=\n\S|\n_ui_meta|\n[^\s]|$)/)
  const raw = block?.[1]?.match(/^\s+title:\s*(.+)\s*$/m)?.[1]
  if (!raw) return null
  const title = raw.trim().replace(/^['"]|['"]$/g, '').trim()
  return title || null
}

export function displayName(dir, profileId) {
  const fromBots = botsDisplayTitle(dir)
  if (fromBots) return fromBots
  const soul = join(dir, 'SOUL.md')
  if (profileId !== 'default' && existsSync(soul)) {
    const match = readFileSync(soul, 'utf8').match(/^#\s+(.+)$/m)
    if (match?.[1]) return match[1].trim()
  }
  return profileId
}

function openReadOnly(dbPath) {
  try {
    return new DatabaseSync(dbPath, { readOnly: true, timeout: 3000 })
  } catch {
    return null
  }
}

function latestSession(db) {
  return db.prepare(`
    SELECT id, title, ended_at, last_activity_at, last_activity_description
    FROM sessions
    WHERE ifnull(archived, 0) = 0
    ORDER BY coalesce(last_activity_at, started_at) DESC
    LIMIT 1
  `).get()
}

function activeLease(db, nowUnix) {
  try {
    return db.prepare(`
      SELECT conversation_id, expires_at
      FROM session_turn_leases
      WHERE expires_at > ?
      ORDER BY expires_at DESC
      LIMIT 1
    `).get(nowUnix) ?? null
  } catch {
    return null
  }
}

function classify({ lease, session, nowMs }) {
  if (lease) return 'running'
  if (!session) return 'idle'

  const label = `${session.title ?? ''} ${session.last_activity_description ?? ''}`
  if (WAITING_RE.test(label)) return 'waiting'

  const activityMs = session.last_activity_at == null ? null : Number(session.last_activity_at) * 1000
  const open = session.ended_at == null
  if (open && activityMs != null && nowMs - activityMs <= RUNNING_WINDOW_MS) return 'running'
  return 'idle'
}

function milestoneLabel(profileLabel, session) {
  const activity = session?.last_activity_description?.trim()
  if (activity) return `${profileLabel} · ${activity}`
  const title = session?.title?.trim()
  if (title && title !== 'Bot Chat') return `${profileLabel} · ${title}`
  return profileLabel
}

export function listProfileHomes(hermesHome) {
  const homes = [{ id: 'default', dir: hermesHome, dbPath: join(hermesHome, 'state.db') }]
  const profilesDir = join(hermesHome, 'profiles')
  if (!existsSync(profilesDir)) return homes
  for (const name of readdirSync(profilesDir, { withFileTypes: true })) {
    if (!name.isDirectory() || name.name.startsWith('.')) continue
    const dir = join(profilesDir, name.name)
    homes.push({ id: name.name, dir, dbPath: join(dir, 'state.db') })
  }
  return homes
}

export function readProfileAgent(home, now = new Date()) {
  const nowMs = now.getTime()
  const nowUnix = nowMs / 1000
  const profileLabel = displayName(home.dir, home.id)
  const base = {
    agentId: home.id,
    taskId: null,
    state: 'idle',
    milestoneLabel: profileLabel,
    completedWeight: 0,
    totalWeight: 0,
    updatedAt: now.toISOString(),
  }

  if (!existsSync(home.dbPath)) {
    return { ...base, milestoneLabel: `${profileLabel} · 无会话库` }
  }

  const db = openReadOnly(home.dbPath)
  if (!db) {
    return { ...base, milestoneLabel: `${profileLabel} · 会话库不可读`, state: 'blocked' }
  }

  try {
    const session = latestSession(db)
    const lease = activeLease(db, nowUnix)
    const state = classify({ lease, session, nowMs })
    const updatedAt = isoFromUnix(session?.last_activity_at) ?? now.toISOString()
    return {
      ...base,
      taskId: lease?.conversation_id ?? session?.id ?? null,
      state,
      milestoneLabel: milestoneLabel(profileLabel, session),
      updatedAt,
    }
  } catch {
    return { ...base, milestoneLabel: `${profileLabel} · 会话库不可读`, state: 'blocked' }
  } finally {
    db.close()
  }
}

export function buildSnapshot(hermesHome = defaultHermesHome(), now = new Date()) {
  const homes = listProfileHomes(hermesHome)
  const agents = homes.map((home) => readProfileAgent(home, now))
  const readable = agents.filter((agent) => !agent.milestoneLabel.endsWith('会话库不可读') && !agent.milestoneLabel.endsWith('无会话库')).length
  const body = {
    revision: '',
    source: 'proma',
    connected: readable > 0,
    agents,
  }
  body.revision = createHash('sha256').update(JSON.stringify(agents)).digest('hex').slice(0, 16)
  return body
}
