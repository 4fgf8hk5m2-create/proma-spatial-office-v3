#!/usr/bin/env node

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditCampusPreview, auditFullCampusCandidate } from './campus-preview-lib.mjs'
import { isInside, parseArgs } from './lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../..')
const args = parseArgs(process.argv.slice(2))
const assetRoot = path.resolve(projectRoot, String(args.root ?? 'public/assets/3d'))
const semanticManifestPath = path.resolve(projectRoot, String(args.manifest ?? path.join(assetRoot, 'manifest.json')))
const inventoryManifestPath = path.resolve(projectRoot, String(args.inventory ?? path.join(assetRoot, '3d-asset-manifest.json')))
const configPath = path.resolve(projectRoot, String(args.config ?? path.join(scriptDirectory, 'campus-preview.config.json')))
const reportPath = args.report ? path.resolve(projectRoot, String(args.report)) : null
const overridePaths = args.agent ? { agent_base: path.resolve(projectRoot, String(args.agent)) } : {}
const campusRunRoot = args['campus-run'] ? path.resolve(projectRoot, String(args['campus-run'])) : null
const agentRunRoot = args['agent-run'] ? path.resolve(projectRoot, String(args['agent-run'])) : null

for (const candidate of [
  assetRoot,
  semanticManifestPath,
  inventoryManifestPath,
  configPath,
  ...Object.values(overridePaths),
  ...(campusRunRoot ? [campusRunRoot] : []),
  ...(agentRunRoot ? [agentRunRoot] : []),
]) {
  if (!isInside(projectRoot, candidate)) throw new Error(`path leaves project root: ${candidate}`)
}
if (reportPath && !isInside(projectRoot, reportPath)) throw new Error(`report path leaves project root: ${reportPath}`)

if (Boolean(campusRunRoot) !== Boolean(agentRunRoot)) {
  throw new Error('--campus-run and --agent-run must be provided together')
}

const report = campusRunRoot && agentRunRoot
  ? await auditFullCampusCandidate({
      projectRoot,
      campusRunRoot,
      agentRunRoot,
      configPath,
      release: args.release === true,
    })
  : await auditCampusPreview({
      projectRoot,
      assetRoot,
      semanticManifestPath,
      inventoryManifestPath,
      configPath,
      overridePaths,
      release: args.release === true,
    })

const rendered = `${JSON.stringify(report, null, 2)}\n`
if (reportPath) {
  await mkdir(path.dirname(reportPath), { recursive: true })
  await writeFile(reportPath, rendered, 'utf8')
  console.log(`campus preview report: ${path.relative(projectRoot, reportPath)}`)
}
console.log(JSON.stringify({
  ok: report.ok,
  mode: report.mode,
  failures: report.failures,
  warnings: report.warnings,
  totals: report.totals,
  clone24: report.clone24,
}, null, 2))
process.exitCode = report.ok ? 0 : 1
