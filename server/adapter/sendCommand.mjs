import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { listProfileHomes } from './buildSnapshot.mjs'

export const DEFAULT_COMMAND_TARGET = 'test11'
export const MAX_COMMAND_CHARS = 4000

const PROFILE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i

export function listCommandTargets(hermesHome) {
  return listProfileHomes(hermesHome).map((home) => home.id)
}

export function resolveCommandTarget(rawTarget, hermesHome) {
  const targets = listCommandTargets(hermesHome)
  const requested = String(rawTarget ?? '').trim()
  if (!requested) {
    if (targets.includes(DEFAULT_COMMAND_TARGET)) return { ok: true, targetId: DEFAULT_COMMAND_TARGET }
    if (targets.includes('default')) return { ok: true, targetId: 'default' }
    return { ok: false, error: 'no_profile' }
  }
  if (!PROFILE_ID.test(requested) || !targets.includes(requested)) {
    return { ok: false, error: 'unknown_target' }
  }
  return { ok: true, targetId: requested }
}

export function parseCommandBody(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'invalid_json' }
  }
  const text = typeof raw.text === 'string' ? raw.text.trim() : ''
  if (!text) return { ok: false, error: 'empty_text' }
  if (text.length > MAX_COMMAND_CHARS) return { ok: false, error: 'text_too_long' }
  return {
    ok: true,
    targetId: typeof raw.targetId === 'string' ? raw.targetId : '',
    text,
  }
}

export function hermesArgv(targetId, queryFile, hermesBin = 'hermes') {
  const argv = [hermesBin]
  if (targetId !== 'default') argv.push('--profile', targetId)
  argv.push(
    'chat',
    '--query-file', queryFile,
    '-Q',
    '--source', 'pfloor',
    '--continue', 'P Floor',
    '--create-if-missing',
    '--max-turns', '20',
  )
  return argv
}

function cleanEnv(base = process.env) {
  const env = { ...base }
  for (const key of Object.keys(env)) {
    if (key.startsWith('HERMES_') || key.startsWith('_HERMES') || key === 'AI_AGENT') {
      delete env[key]
    }
  }
  env.HOME = base.HOME || homedir()
  env.PATH = base.PATH || '/usr/bin:/bin'
  env.HERMES_INTERACTIVE = '0'
  return env
}

export function resolveHermesBin() {
  if (process.env.HERMES_BIN?.trim()) return process.env.HERMES_BIN.trim()
  const candidates = [
    join(homedir(), '.local/bin/hermes'),
    join(homedir(), '.hermes/hermes-agent/venv/bin/hermes'),
  ]
  return candidates.find((path) => existsSync(path)) || 'hermes'
}

export function dispatchCommand({ targetId, text, hermesHome, spawnFn = spawn, hermesBin = resolveHermesBin() }) {
  const auditId = `pfloor-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
  const queryFile = join(tmpdir(), `${auditId}.txt`)
  writeFileSync(queryFile, text, 'utf8')
  const argv = hermesArgv(targetId, queryFile, hermesBin)
  const [bin, ...args] = argv
  try {
    const child = spawnFn(bin, args, {
      detached: true,
      stdio: 'ignore',
      env: cleanEnv(),
      cwd: hermesHome,
    })
    child.unref?.()
    return { accepted: true, auditId, targetId, pid: child.pid ?? null }
  } catch (error) {
    return { accepted: false, auditId, targetId, error: String(error?.message ?? error) }
  }
}
