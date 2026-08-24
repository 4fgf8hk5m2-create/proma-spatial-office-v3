#!/usr/bin/env node

import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assetLooks3d,
  fileRecord,
  formatBytes,
  isInside,
  makeReporter,
  parseArgs,
  readJson,
  sha256File,
  toPosixPath,
  walkFiles,
} from './lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../..')
const args = parseArgs(process.argv.slice(2))
const buildRoot = path.resolve(projectRoot, String(args.build || 'dist'))
const config = await readJson(path.join(scriptDirectory, 'qa.config.json'))
const reporter = makeReporter('asset-budget')

const buildFiles = await walkFiles(buildRoot, { allowMissing: true })
if (buildFiles.length === 0) {
  reporter.fail(`构建目录不存在或为空：${toPosixPath(path.relative(projectRoot, buildRoot))}；请先执行构建`)
  process.exitCode = reporter.finish() ? 0 : 1
} else {
  await checkAssets()
  process.exitCode = reporter.finish() ? 0 : 1
}

async function checkAssets() {
  const requestedManifest = args.manifest
    ? [path.resolve(projectRoot, String(args.manifest))]
    : []
  const discoveredManifests = buildFiles.filter((filePath) => path.basename(filePath) === config.manifestFileName)
  const manifestPaths = [...new Set([...requestedManifest, ...discoveredManifests])]
  const discovered3dPaths = buildFiles.filter((filePath) => {
    return assetLooks3d(toPosixPath(path.relative(buildRoot, filePath)), config)
  })

  if (discovered3dPaths.length > 0 && manifestPaths.length === 0) {
    reporter.fail(`发现 ${discovered3dPaths.length} 个3D资产，但缺少 ${config.manifestFileName}`)
  }

  const manifestEntries = new Map()
  for (const manifestPath of manifestPaths) {
    await verifyManifest(manifestPath, manifestEntries)
  }

  const inventory = new Map()
  for (const filePath of discovered3dPaths) {
    const record = await fileRecord(filePath, buildRoot)
    inventory.set(path.resolve(filePath), {
      ...record,
      absolutePath: path.resolve(filePath),
      firstLoad: manifestEntries.get(path.resolve(filePath))?.firstLoad,
    })
  }

  for (const entry of manifestEntries.values()) {
    if (entry.scope !== '3d') continue
    if (!inventory.has(entry.absolutePath)) {
      inventory.set(entry.absolutePath, entry)
    }
  }

  for (const filePath of discovered3dPaths) {
    if (!manifestEntries.has(path.resolve(filePath))) {
      reporter.fail(`manifest未覆盖构建资产：${toPosixPath(path.relative(buildRoot, filePath))}`)
    }
  }

  for (const entry of inventory.values()) {
    if (typeof entry.firstLoad !== 'boolean') {
      reporter.fail(`3D资产缺少布尔 firstLoad 标记：${entry.path}`)
    }
  }

  const all3dBytes = [...inventory.values()].reduce((total, entry) => total + entry.bytes, 0)
  const firstLoadBytes = [...inventory.values()]
    .filter((entry) => entry.firstLoad === true)
    .reduce((total, entry) => total + entry.bytes, 0)

  reporter.note(`首屏3D ${formatBytes(firstLoadBytes)} / ${formatBytes(config.budgets.firstLoad3dBytes)}`)
  reporter.note(`全部3D ${formatBytes(all3dBytes)} / ${formatBytes(config.budgets.all3dBytes)}`)

  if (firstLoadBytes > config.budgets.firstLoad3dBytes) {
    reporter.fail(`首屏3D资产超限 ${formatBytes(firstLoadBytes - config.budgets.firstLoad3dBytes)}`)
  }
  if (all3dBytes > config.budgets.all3dBytes) {
    reporter.fail(`全部3D资产超限 ${formatBytes(all3dBytes - config.budgets.all3dBytes)}`)
  }

  const duplicateGlbs = new Map()
  for (const entry of inventory.values()) {
    if (path.extname(entry.absolutePath).toLowerCase() !== '.glb') continue
    const items = duplicateGlbs.get(entry.sha256) ?? []
    items.push(entry.path)
    duplicateGlbs.set(entry.sha256, items)
  }
  for (const paths of duplicateGlbs.values()) {
    if (paths.length > 1) {
      reporter.fail(`存在字节完全相同的重复GLB，应改为单资产实例化：${paths.join(', ')}`)
    }
  }

  if (inventory.size === 0) {
    reporter.note('当前构建不含3D资产；大小门禁为0，SHA-256清单核验暂不适用')
  } else {
    reporter.note(`SHA-256已核验 ${manifestEntries.size} 个manifest条目`)
  }
}

async function verifyManifest(manifestPath, manifestEntries) {
  if (!isInside(buildRoot, manifestPath)) {
    reporter.fail(`manifest不在构建目录内：${manifestPath}`)
    return
  }

  let manifest
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch (error) {
    reporter.fail(`无法读取manifest ${toPosixPath(path.relative(buildRoot, manifestPath))}：${error.message}`)
    return
  }

  if (manifest.schemaVersion !== 1 || manifest.algorithm !== 'sha256' || !Array.isArray(manifest.assets)) {
    reporter.fail(`${toPosixPath(path.relative(buildRoot, manifestPath))} schemaVersion/algorithm/assets无效`)
    return
  }

  const assetRoot = path.resolve(path.dirname(manifestPath), String(manifest.assetRoot || '.'))
  if (!isInside(buildRoot, assetRoot)) {
    reporter.fail(`manifest assetRoot越出构建目录：${manifest.assetRoot}`)
    return
  }

  const localPaths = new Set()
  for (const entry of manifest.assets) {
    if (!entry || typeof entry.path !== 'string') {
      reporter.fail(`${path.basename(manifestPath)} 包含无效资产条目`)
      continue
    }

    const absolutePath = path.resolve(assetRoot, entry.path)
    if (!isInside(assetRoot, absolutePath)) {
      reporter.fail(`manifest路径越界：${entry.path}`)
      continue
    }
    if (localPaths.has(absolutePath) || manifestEntries.has(absolutePath)) {
      reporter.fail(`manifest重复声明资产：${entry.path}`)
      continue
    }
    localPaths.add(absolutePath)

    let metadata
    try {
      metadata = await stat(absolutePath)
    } catch {
      reporter.fail(`manifest资产不存在：${entry.path}`)
      continue
    }
    if (!metadata.isFile()) {
      reporter.fail(`manifest条目不是文件：${entry.path}`)
      continue
    }

    const actualSha256 = await sha256File(absolutePath)
    if (!/^[a-f0-9]{64}$/i.test(String(entry.sha256 || '')) || actualSha256 !== String(entry.sha256).toLowerCase()) {
      reporter.fail(`SHA-256不匹配：${entry.path}`)
    }
    if (entry.bytes !== metadata.size) {
      reporter.fail(`字节数不匹配：${entry.path}（manifest ${entry.bytes}，实际 ${metadata.size}）`)
    }

    manifestEntries.set(absolutePath, {
      path: toPosixPath(path.relative(buildRoot, absolutePath)),
      absolutePath,
      bytes: metadata.size,
      sha256: actualSha256,
      scope: entry.scope,
      firstLoad: entry.firstLoad,
    })
  }
}
