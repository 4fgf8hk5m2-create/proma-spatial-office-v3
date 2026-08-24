#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from './lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../..')
const args = parseArgs(process.argv.slice(2))
const checks = [
  ['源码契约', 'check-source.mjs', ['--source', String(args.source || 'src')]],
  ['低配fallback', 'check-fallback.mjs', []],
  ['资产预算与manifest', 'check-assets.mjs', ['--build', String(args.build || 'dist')]],
]

if (args.browser) {
  const browserArgs = ['--url', String(args.url || 'http://127.0.0.1:4173')]
  if (args['require-browser']) browserArgs.push('--require-browser')
  checks.push(['浏览器冒烟', 'browser-smoke.mjs', browserArgs])
}

let failed = false
for (const [label, script, checkArgs] of checks) {
  console.log(`\n=== ${label} ===`)
  const result = spawnSync(process.execPath, [path.join(scriptDirectory, script), ...checkArgs], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: 'inherit',
  })
  if (result.status !== 0) failed = true
}

if (failed) {
  console.error('\nQA未通过。请修复上方硬门禁后重跑。')
  process.exitCode = 1
} else {
  console.log('\nQA全部通过。')
}
