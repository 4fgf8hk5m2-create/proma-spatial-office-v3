#!/usr/bin/env node

import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isInside, parseArgs, toPosixPath } from '../../qa/lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../../..')
const args = parseArgs(process.argv.slice(2))
const expectedDir = path.resolve(String(args.expected ?? ''))
const candidateDir = path.resolve(String(args.candidate ?? ''))
const output = path.resolve(projectRoot, String(args.output ?? 'staging/campus-v51/reproducibility.json'))

if (!isInside(projectRoot, expectedDir) || !isInside(projectRoot, output)) {
  throw new Error('Expected assets and report must remain inside the project root')
}

const files = [
  'campus_environment.glb',
  'workstation_furniture_kit.glb',
  'department_hero_props.glb',
]
const records = []
const failures = []

for (const file of files) {
  const expected = await readFile(path.join(expectedDir, file))
  const candidate = await readFile(path.join(candidateDir, file))
  const expectedSha256 = sha256(expected)
  const candidateSha256 = sha256(candidate)
  const identical = expected.length === candidate.length && expectedSha256 === candidateSha256
  records.push({
    file,
    bytes: expected.length,
    expectedSha256,
    candidateSha256,
    byteIdentical: identical,
  })
  if (!identical) failures.push(`${file}: deterministic rebuild mismatch`)
}

const report = {
  ok: failures.length === 0,
  expectedDirectory: toPosixPath(path.relative(projectRoot, expectedDir)),
  candidateDirectory: '<temporary directory removed after verification>',
  files: records,
  failures,
}
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
console.log(JSON.stringify(report, null, 2))
if (!report.ok) process.exitCode = 1

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}
