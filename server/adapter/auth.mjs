import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const COOKIE_NAME = 'pfloor_session'
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
export const MIN_PASSWORD_CHARS = 8

const sessions = new Map()

export function gatePath(hermesHome) {
  return join(hermesHome, 'pfloor-gate.json')
}

export function readGate(hermesHome) {
  const path = gatePath(hermesHome)
  if (!existsSync(path)) return null
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    if (!raw || typeof raw.username !== 'string' || typeof raw.hash !== 'string' || typeof raw.salt !== 'string') {
      return null
    }
    return raw
  } catch {
    return null
  }
}

export function setupRequired(hermesHome) {
  return readGate(hermesHome) == null
}

function scryptKey(password, salt, keylen = 32) {
  return scryptSync(password, Buffer.from(salt, 'hex'), keylen, { N: 16384, r: 8, p: 1 })
}

export function writeGate(hermesHome, username, password) {
  const name = String(username ?? '').trim()
  const pass = String(password ?? '')
  if (!name) return { ok: false, error: 'empty_username' }
  if (pass.length < MIN_PASSWORD_CHARS) return { ok: false, error: 'password_too_short' }
  const salt = randomBytes(16).toString('hex')
  const hash = scryptKey(pass, salt).toString('hex')
  const body = {
    username: name,
    salt,
    hash,
    kdf: 'scrypt',
    updatedAt: new Date().toISOString(),
  }
  writeFileSync(gatePath(hermesHome), `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 })
  return { ok: true, username: name, hash }
}

export function verifyPassword(gate, password) {
  if (!gate) return false
  try {
    const actual = scryptKey(String(password ?? ''), gate.salt)
    const expected = Buffer.from(gate.hash, 'hex')
    if (actual.length !== expected.length) return false
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

export function parseCookies(header) {
  const out = {}
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=')
    if (index < 1) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (key) out[key] = decodeURIComponent(value)
  }
  return out
}

export function createSession(username, gateHash) {
  const token = randomBytes(32).toString('hex')
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000
  sessions.set(token, { username, gateHash, expiresAt })
  return { token, expiresAt }
}

export function destroySession(token) {
  if (token) sessions.delete(token)
}

export function readSession(token, gate) {
  if (!token || !gate) return null
  const row = sessions.get(token)
  if (!row) return null
  if (row.expiresAt <= Date.now() || row.gateHash !== gate.hash) {
    sessions.delete(token)
    return null
  }
  return row
}

export function sessionFromRequest(request, hermesHome) {
  const gate = readGate(hermesHome)
  const token = parseCookies(request.headers.cookie)[COOKIE_NAME]
  return { gate, token, session: readSession(token, gate) }
}

export function sessionCookie(token, maxAge = SESSION_TTL_SECONDS, { secure = false } = {}) {
  const flags = `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`
  return secure ? `${flags}; Secure` : flags
}

export function clearSessionCookie(secure = false) {
  const flags = `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
  return secure ? `${flags}; Secure` : flags
}
