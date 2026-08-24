#!/usr/bin/env node

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fileRecord, isInside, parseArgs, readJson, splitCommaList, toPosixPath, walkFiles } from './lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../..')
const config = await readJson(path.join(scriptDirectory, 'qa.config.json'))
const args = parseArgs(process.argv.slice(2))
const assetRoot = path.resolve(projectRoot, String(args.root || 'public/assets/3d'))
const outputPath = path.resolve(projectRoot, String(args.output || path.join(assetRoot, config.manifestFileName)))
const firstLoadPrefixes = splitCommaList(args['first-load']).map(normalizePrefix)

if (!isInside(projectRoot, assetRoot) || !isInside(projectRoot, outputPath)) {
  throw new Error('资产根目录与manifest输出必须位于项目目录内')
}

const files = (await walkFiles(assetRoot, { allowMissing: false }))
  .filter((filePath) => path.resolve(filePath) !== outputPath)
const records = await Promise.all(files.map((filePath) => fileRecord(filePath, assetRoot)))

records.sort((left, right) => left.path.localeCompare(right.path, 'en'))
const assets = records.map((record) => ({
  ...record,
  scope: '3d',
  firstLoad: firstLoadPrefixes.length === 0
    ? true
    : firstLoadPrefixes.some((prefix) => record.path === prefix || record.path.startsWith(`${prefix}/`)),
}))

const manifest = {
  schemaVersion: 1,
  algorithm: 'sha256',
  assetRoot: toPosixPath(path.relative(path.dirname(outputPath), assetRoot)) || '.',
  budgets: config.budgets,
  assets,
}

await mkdir(path.dirname(outputPath), { recursive: true })
await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`已写入 ${toPosixPath(path.relative(projectRoot, outputPath))}（${assets.length}项）`)
if (firstLoadPrefixes.length === 0) {
  console.log('未传 --first-load，已保守地将全部资产标记为首屏。')
}

function normalizePrefix(value) {
  return value.replace(/^\.\//, '').replace(/\/$/, '')
}
