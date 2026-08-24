import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  createSession,
  readGate,
  readSession,
  setupRequired,
  verifyPassword,
  writeGate,
} from '../server/adapter/auth.mjs'

describe('pfloor gate', () => {
  it('writes a hash that verifies and rejects the wrong password', () => {
    const home = mkdtempSync(join(tmpdir(), 'pfloor-gate-'))
    expect(setupRequired(home)).toBe(true)
    const saved = writeGate(home, 'CEO', 'office-key-1')
    expect(saved.ok).toBe(true)
    expect(setupRequired(home)).toBe(false)
    const gate = readGate(home)
    expect(gate?.username).toBe('CEO')
    expect(gate?.hash).not.toContain('office-key-1')
    expect(verifyPassword(gate, 'office-key-1')).toBe(true)
    expect(verifyPassword(gate, 'wrong-password')).toBe(false)
  })

  it('drops sessions after the gate hash changes', () => {
    const home = mkdtempSync(join(tmpdir(), 'pfloor-gate-'))
    const first = writeGate(home, 'CEO', 'office-key-1')
    const session = createSession('CEO', first.hash)
    expect(readSession(session.token, readGate(home))).toMatchObject({ username: 'CEO' })
    writeGate(home, 'CEO', 'office-key-2')
    expect(readSession(session.token, readGate(home))).toBeNull()
  })
})
