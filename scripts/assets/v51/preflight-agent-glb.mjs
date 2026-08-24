#!/usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isInside, parseArgs, toPosixPath } from '../../qa/lib.mjs'
import { auditAgentGlb, loadContract, parseGlb } from './agent-contract.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../../..')
const args = parseArgs(process.argv.slice(2))
const inputPath = path.resolve(projectRoot, String(args.input ?? 'staging/agent-v51/incoming/agent_base.glb'))
const contractPath = path.resolve(projectRoot, String(args.contract ?? 'scripts/assets/v51/agent-v51-contract.json'))
const reportPath = args.report ? path.resolve(projectRoot, String(args.report)) : null
const profile = String(args.profile ?? 'source')

for (const candidate of [inputPath, contractPath, ...(reportPath ? [reportPath] : [])]) {
  if (!isInside(projectRoot, candidate)) throw new Error(`Path leaves project root: ${candidate}`)
}

const parsed = parseGlb(await readFile(inputPath), toPosixPath(path.relative(projectRoot, inputPath)))
const contract = await loadContract(contractPath)
const report = auditAgentGlb(parsed, contract, profile)
report.input = toPosixPath(path.relative(projectRoot, inputPath))
report.contract = toPosixPath(path.relative(projectRoot, contractPath))

const rendered = `${JSON.stringify(report, null, 2)}\n`
if (reportPath) {
  await mkdir(path.dirname(reportPath), { recursive: true })
  await writeFile(reportPath, rendered, 'utf8')
}
console.log(rendered.trimEnd())
if (!report.ok) process.exitCode = 1
