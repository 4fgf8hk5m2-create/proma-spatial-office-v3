import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { buildSnapshot, readProfileAgent } from '../server/adapter/buildSnapshot.mjs'

function makeHome() {
  const root = join(tmpdir(), `pfloor-adapter-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const profile = join(root, 'profiles', 'sitpmv1')
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'SOUL.md'), '# 态势 PM -V1.0\n')
  return { root, profile }
}

function createDb(path, { session, lease } = {}) {
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE sessions (
      id TEXT, title TEXT, ended_at REAL, last_activity_at REAL,
      last_activity_description TEXT, started_at REAL, archived INTEGER
    );
    CREATE TABLE session_turn_leases (
      conversation_id TEXT, holder TEXT, acquired_at REAL, expires_at REAL
    );
  `)
  if (session) {
    db.prepare(`
      INSERT INTO sessions (id, title, ended_at, last_activity_at, last_activity_description, started_at, archived)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(session.id, session.title, session.ended_at, session.last_activity_at, session.description, session.started_at, session.archived ?? 0)
  }
  if (lease) {
    db.prepare(`
      INSERT INTO session_turn_leases (conversation_id, holder, acquired_at, expires_at)
      VALUES (?, 'test', ?, ?)
    `).run(lease.conversation_id, lease.acquired_at, lease.expires_at)
  }
  db.close()
}

describe('adapter snapshot builder', () => {
  it('marks an unexpired lease as running and keeps progress unknown', () => {
    const { root, profile } = makeHome()
    const now = new Date('2026-08-22T12:00:00.000Z')
    const nowUnix = now.getTime() / 1000
    createDb(join(profile, 'state.db'), {
      session: {
        id: 'sess-1',
        title: 'Bot Chat',
        ended_at: nowUnix - 10,
        last_activity_at: nowUnix - 5,
        description: 'receiving stream response',
        started_at: nowUnix - 20,
      },
      lease: { conversation_id: 'sess-1', acquired_at: nowUnix - 2, expires_at: nowUnix + 30 },
    })

    const agent = readProfileAgent({ id: 'sitpmv1', dir: profile, dbPath: join(profile, 'state.db') }, now)
    expect(agent).toMatchObject({
      agentId: 'sitpmv1',
      taskId: 'sess-1',
      state: 'running',
      completedWeight: 0,
      totalWeight: 0,
    })
    expect(agent.milestoneLabel).toContain('态势 PM -V1.0')
  })

  it('classifies a waiting title without inventing occupancy for missing profiles', () => {
    const { root, profile } = makeHome()
    const now = new Date('2026-08-22T12:00:00.000Z')
    const nowUnix = now.getTime() / 1000
    createDb(join(profile, 'state.db'), {
      session: {
        id: 'sess-wait',
        title: '等待裁决',
        ended_at: nowUnix - 60,
        last_activity_at: nowUnix - 60,
        description: '',
        started_at: nowUnix - 120,
      },
    })
    createDb(join(root, 'state.db'), {
      session: {
        id: 'default-1',
        title: '运维会话',
        ended_at: nowUnix - 1000,
        last_activity_at: nowUnix - 1000,
        description: '',
        started_at: nowUnix - 2000,
      },
    })

    const snapshot = buildSnapshot(root, now)
    expect(snapshot.source).toBe('proma')
    expect(snapshot.connected).toBe(true)
    expect(snapshot.revision).toMatch(/^[0-9a-f]{16}$/)
    expect(snapshot.agents.map((agent) => agent.agentId).sort()).toEqual(['default', 'sitpmv1'])
    expect(snapshot.agents.find((agent) => agent.agentId === 'sitpmv1')?.state).toBe('waiting')
    expect(snapshot.agents.find((agent) => agent.agentId === 'default')?.state).toBe('idle')
  })

  it('prefers the Bots profile.yaml title over SOUL.md', () => {
    const { profile } = makeHome()
    writeFileSync(join(profile, 'SOUL.md'), '# Test11\n')
    writeFileSync(join(profile, 'profile.yaml'), [
      'description: test11 — guidance',
      'ui_meta:',
      '  hermes-bots:',
      "    title: BOT/Agent运维部",
      '    custom: true',
      '',
    ].join('\n'))
    const agent = readProfileAgent({ id: 'test11', dir: profile, dbPath: join(profile, 'missing.db') }, new Date('2026-08-22T12:00:00.000Z'))
    expect(agent.agentId).toBe('test11')
    expect(agent.milestoneLabel).toMatch(/^BOT\/Agent运维部/)
  })
})
