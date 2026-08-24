import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { readTranscript } from '../server/adapter/readTranscript.mjs'

function makeHome() {
  const root = join(tmpdir(), `pfloor-tr-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const profile = join(root, 'profiles', 'test11')
  mkdirSync(profile, { recursive: true })
  const db = new DatabaseSync(join(profile, 'state.db'))
  db.exec(`
    CREATE TABLE sessions (
      id TEXT, title TEXT, source TEXT, started_at REAL, last_activity_at REAL,
      last_activity_description TEXT, archived INTEGER
    );
    CREATE TABLE session_turn_leases (
      conversation_id TEXT, holder TEXT, acquired_at REAL, expires_at REAL
    );
    CREATE TABLE messages (
      id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, tool_name TEXT,
      reasoning TEXT, reasoning_content TEXT, timestamp REAL, active INTEGER, compacted INTEGER
    );
  `)
  const now = 1_700_000_000
  db.prepare(`INSERT INTO sessions (id, title, source, started_at, last_activity_at, last_activity_description, archived)
    VALUES ('sess-pf', 'P Floor', 'cli', ?, ?, '', 0)`).run(now, now)
  db.prepare(`INSERT INTO messages (session_id, role, content, tool_name, reasoning, reasoning_content, timestamp, active, compacted)
    VALUES ('sess-pf', 'user', '只回复 pong', NULL, '', '', ?, 1, 0)`).run(now)
  db.prepare(`INSERT INTO messages (session_id, role, content, tool_name, reasoning, reasoning_content, timestamp, active, compacted)
    VALUES ('sess-pf', 'assistant', 'pong', NULL, 'probe', 'The user wants a probe', ?, 1, 0)`).run(now + 1)
  db.close()
  return { root, now }
}

describe('adapter transcript', () => {
  it('reads the P Floor session including assistant thinking', () => {
    const { root } = makeHome()
    const transcript = readTranscript(root, 'test11')
    expect(transcript.ok).toBe(true)
    expect(transcript.targetId).toBe('test11')
    expect(transcript.sessionId).toBe('sess-pf')
    expect(transcript.messages).toHaveLength(2)
    expect(transcript.messages[0]).toMatchObject({ role: 'user', text: '只回复 pong' })
    expect(transcript.messages[1]).toMatchObject({ role: 'assistant', text: 'pong', thinking: 'The user wants a probe' })
  })

  it('returns an empty thread for a profile with no P Floor session', () => {
    const { root } = makeHome()
    mkdirSync(join(root, 'profiles', 'sitpmv1'), { recursive: true })
    const transcript = readTranscript(root, 'sitpmv1')
    expect(transcript).toMatchObject({ ok: true, targetId: 'sitpmv1', sessionId: null, messages: [] })
  })
})
