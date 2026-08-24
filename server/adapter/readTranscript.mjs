import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { listProfileHomes } from './buildSnapshot.mjs'
import { resolveCommandTarget } from './sendCommand.mjs'

export const PFLOOR_SESSION_TITLE = 'P Floor'
const MAX_MESSAGES = 80
const PREVIEW = 280

function openReadOnly(dbPath) {
  try {
    return new DatabaseSync(dbPath, { readOnly: true, timeout: 3000 })
  } catch {
    return null
  }
}

function clip(value, limit = PREVIEW) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

function pickSession(db) {
  return db.prepare(`
    SELECT id, title, source, last_activity_at, last_activity_description
    FROM sessions
    WHERE ifnull(archived, 0) = 0
      AND (title = ? OR source = 'pfloor')
    ORDER BY coalesce(last_activity_at, started_at) DESC
    LIMIT 1
  `).get(PFLOOR_SESSION_TITLE) ?? null
}

function isRunning(db, sessionId, nowUnix) {
  try {
    const lease = db.prepare(`
      SELECT expires_at FROM session_turn_leases
      WHERE conversation_id = ? AND expires_at > ?
      LIMIT 1
    `).get(sessionId, nowUnix)
    return Boolean(lease)
  } catch {
    return false
  }
}

function mapMessage(row) {
  if (row.role === 'tool') {
    return {
      id: String(row.id),
      role: 'tool',
      text: clip(row.tool_name ? `${row.tool_name}` : '工具', 80),
      thinking: '',
      at: Number(row.timestamp) || 0,
    }
  }
  if (row.role === 'user') {
    return {
      id: String(row.id),
      role: 'user',
      text: clip(row.content, 2000),
      thinking: '',
      at: Number(row.timestamp) || 0,
    }
  }
  if (row.role === 'assistant') {
    return {
      id: String(row.id),
      role: 'assistant',
      text: clip(row.content, 4000),
      thinking: clip(row.reasoning_content || row.reasoning || '', 2000),
      at: Number(row.timestamp) || 0,
    }
  }
  return null
}

export function readTranscript(hermesHome, rawTarget, now = new Date()) {
  const target = resolveCommandTarget(rawTarget, hermesHome)
  if (!target.ok) {
    return { ok: false, error: target.error, targetId: rawTarget || '', sessionId: null, running: false, messages: [] }
  }
  const home = listProfileHomes(hermesHome).find((item) => item.id === target.targetId)
  if (!home || !existsSync(home.dbPath)) {
    return { ok: true, targetId: target.targetId, sessionId: null, running: false, messages: [] }
  }
  const db = openReadOnly(home.dbPath)
  if (!db) {
    return { ok: false, error: 'db_unreadable', targetId: target.targetId, sessionId: null, running: false, messages: [] }
  }
  try {
    const session = pickSession(db)
    if (!session) {
      return { ok: true, targetId: target.targetId, sessionId: null, running: false, messages: [] }
    }
    const rows = db.prepare(`
      SELECT id, role, content, tool_name, reasoning, reasoning_content, timestamp, active, compacted
      FROM messages
      WHERE session_id = ? AND ifnull(active, 1) = 1 AND ifnull(compacted, 0) = 0
      ORDER BY timestamp ASC, id ASC
    `).all(session.id)
    const mapped = rows.map(mapMessage).filter(Boolean)
    const messages = mapped.slice(-MAX_MESSAGES)
    return {
      ok: true,
      targetId: target.targetId,
      sessionId: session.id,
      running: isRunning(db, session.id, now.getTime() / 1000),
      updatedAt: session.last_activity_at ? new Date(Number(session.last_activity_at) * 1000).toISOString() : now.toISOString(),
      messages,
    }
  } finally {
    db.close()
  }
}
