import { describe, expect, it, vi } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_COMMAND_TARGET,
  hermesArgv,
  parseCommandBody,
  resolveCommandTarget,
  dispatchCommand,
} from '../server/adapter/sendCommand.mjs'

function makeHome() {
  const root = join(tmpdir(), `pfloor-cmd-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  mkdirSync(join(root, 'profiles', 'test11'), { recursive: true })
  mkdirSync(join(root, 'profiles', 'sitpmv1'), { recursive: true })
  writeFileSync(join(root, 'state.db'), '')
  return root
}

describe('adapter sendCommand', () => {
  it('defaults an empty target to test11 when that profile exists', () => {
    const home = makeHome()
    expect(resolveCommandTarget('', home)).toEqual({ ok: true, targetId: DEFAULT_COMMAND_TARGET })
    expect(resolveCommandTarget('sitpmv1', home)).toEqual({ ok: true, targetId: 'sitpmv1' })
    expect(resolveCommandTarget('unknown', home)).toEqual({ ok: false, error: 'unknown_target' })
    expect(resolveCommandTarget('../etc', home)).toEqual({ ok: false, error: 'unknown_target' })
  })

  it('rejects empty text and builds a profile-scoped hermes argv', () => {
    expect(parseCommandBody({ text: '   ' }).ok).toBe(false)
    expect(parseCommandBody({ targetId: 'sitpmv1', text: '核验信号' })).toMatchObject({
      ok: true,
      targetId: 'sitpmv1',
      text: '核验信号',
    })
    const argv = hermesArgv('sitpmv1', '/tmp/q.txt', '/bin/hermes')
    expect(argv.slice(0, 5)).toEqual(['/bin/hermes', '--profile', 'sitpmv1', 'chat', '--query-file'])
    expect(argv).toContain('--create-if-missing')
    expect(hermesArgv('default', '/tmp/q.txt', '/bin/hermes').slice(0, 2)).toEqual(['/bin/hermes', 'chat'])
  })

  it('spawns hermes detached and returns an audit id', () => {
    const home = makeHome()
    const spawnFn = vi.fn(() => ({ pid: 4242, unref() {} }))
    const result = dispatchCommand({
      targetId: 'test11',
      text: '只回复 pong',
      hermesHome: home,
      spawnFn,
      hermesBin: '/bin/hermes',
    })
    expect(result.accepted).toBe(true)
    expect(result.targetId).toBe('test11')
    expect(result.auditId).toMatch(/^pfloor-/)
    expect(spawnFn).toHaveBeenCalledOnce()
    const [bin, args, opts] = spawnFn.mock.calls[0]
    expect(bin).toBe('/bin/hermes')
    expect(args).toContain('--profile')
    expect(args).toContain('test11')
    expect(opts.detached).toBe(true)
    expect(opts.env.HERMES_SESSION_ID).toBeUndefined()
  })
})
