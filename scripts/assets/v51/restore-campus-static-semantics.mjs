#!/usr/bin/env node

import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isInside, parseArgs, toPosixPath } from '../../qa/lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../../..')
const args = parseArgs(process.argv.slice(2))
const asset = String(args.asset ?? '')
const sourcePath = path.resolve(projectRoot, String(args.source ?? ''))
const optimizedPath = path.resolve(projectRoot, String(args.optimized ?? ''))
const reportPath = path.resolve(projectRoot, String(args.report ?? ''))

if (!['campus_environment', 'workstation_furniture_kit', 'department_hero_props'].includes(asset)) {
  throw new Error(`Unknown campus asset: ${asset}`)
}
for (const candidate of [sourcePath, optimizedPath, reportPath]) {
  if (!isInside(projectRoot, candidate)) throw new Error(`Path leaves project root: ${candidate}`)
}

const source = parseGlb(await readFile(sourcePath))
const optimizedBuffer = await readFile(optimizedPath)
const optimized = parseGlb(optimizedBuffer)
const desiredNames = semanticNames(asset, source.json)
const sourceByName = firstNodeIndexByName(source.json)
const optimizedByName = firstNodeIndexByName(optimized.json)
const sourceParents = parentIndexMap(source.json)
const restored = []

for (const name of desiredNames) {
  if (optimizedByName.has(name)) continue
  const sourceIndex = sourceByName.get(name)
  if (sourceIndex === undefined) throw new Error(`${asset}: semantic source node missing: ${name}`)
  const sourceNode = source.json.nodes[sourceIndex]
  const restoredNode = { name }
  for (const key of ['translation', 'rotation', 'scale', 'matrix']) {
    if (sourceNode[key] !== undefined) restoredNode[key] = structuredClone(sourceNode[key])
  }
  restoredNode.extras = {
    ...(sourceNode.extras ? structuredClone(sourceNode.extras) : {}),
    semantic_restored_after_batching: true,
    geometry_batched_elsewhere: true,
  }

  const restoredIndex = optimized.json.nodes.length
  optimized.json.nodes.push(restoredNode)
  optimizedByName.set(name, restoredIndex)

  const sourceParentIndex = sourceParents.get(sourceIndex)
  const sourceParentName = sourceParentIndex === undefined
    ? null
    : (source.json.nodes[sourceParentIndex]?.name ?? null)
  const fallbackRoot = asset === 'campus_environment'
    ? 'ROOT_CAMPUS_ENVIRONMENT'
    : asset === 'workstation_furniture_kit'
      ? 'ROOT_WORKSTATION_FURNITURE_KIT'
      : 'ROOT_DEPARTMENT_HERO_PROPS'
  const optimizedParentIndex = optimizedByName.get(sourceParentName ?? '') ?? optimizedByName.get(fallbackRoot)
  if (optimizedParentIndex === undefined) throw new Error(`${asset}: no optimized parent for restored node ${name}`)
  const parent = optimized.json.nodes[optimizedParentIndex]
  parent.children = parent.children ?? []
  parent.children.push(restoredIndex)
  restored.push({ name, sourceParent: sourceParentName, optimizedParent: parent.name ?? fallbackRoot })
}

await writeFile(optimizedPath, rebuildGlb(optimized.json, optimized.remainingChunks))
const report = {
  ok: true,
  asset,
  source: toPosixPath(path.relative(projectRoot, sourcePath)),
  optimized: toPosixPath(path.relative(projectRoot, optimizedPath)),
  desiredSemanticNodes: desiredNames.length,
  restoredCount: restored.length,
  restored,
}
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
console.log(JSON.stringify(report, null, 2))

function semanticNames(id, document) {
  const names = (document.nodes ?? []).map((node) => node.name ?? '')
  if (id === 'campus_environment') {
    const fixed = [
      'ROOT_INSTANCE_CAMPUS_SHELL',
      'ROOT_STATIC_INTERIOR_LOD0',
      'ROOT_ROAD_LOOP_V1',
      'ROOT_OUTER_GREEN_V1',
      'ROOT_TREE_REFINEMENT_V5',
      'ROOT_OFFICE_DISTRICT_V3',
      'ROOT_BUILDING_ACCESS_PATHS_V4',
    ]
    return [...new Set([
      ...fixed,
      ...names.filter((name) => (
        name.startsWith('ANCHOR_WORKSPACE_') ||
        name.startsWith('ANCHOR_CAMPUS_') ||
        name.startsWith('ANCHOR_COURTYARD_') ||
        name === 'ANCHOR_CAMERA_OVERVIEW' ||
        name.startsWith('ANCHOR_ROAD_V1_') ||
        name.startsWith('ANCHOR_ACCESS_V4_')
      )),
    ])]
  }
  if (id === 'workstation_furniture_kit') {
    return [...new Set(names.filter((name) => name.startsWith('ANCHOR_') || name.startsWith('STANDBY_ANCHOR_')))]
  }
  return []
}

function firstNodeIndexByName(document) {
  const map = new Map()
  for (const [index, node] of (document.nodes ?? []).entries()) {
    const name = node.name ?? ''
    if (name && !map.has(name)) map.set(name, index)
  }
  return map
}

function parentIndexMap(document) {
  const parents = new Map()
  for (const [parentIndex, node] of (document.nodes ?? []).entries()) {
    for (const childIndex of node.children ?? []) parents.set(childIndex, parentIndex)
  }
  return parents
}

function parseGlb(buffer) {
  if (buffer.length < 20 || buffer.toString('utf8', 0, 4) !== 'glTF') throw new Error('Invalid GLB')
  const jsonLength = buffer.readUInt32LE(12)
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8').replace(/[\u0000 ]+$/u, ''))
  return {
    json,
    remainingChunks: buffer.subarray(20 + jsonLength),
  }
}

function rebuildGlb(json, remainingChunks) {
  const rawJson = Buffer.from(JSON.stringify(json), 'utf8')
  const paddedLength = Math.ceil(rawJson.length / 4) * 4
  const jsonChunk = Buffer.alloc(paddedLength, 0x20)
  rawJson.copy(jsonChunk)
  const output = Buffer.alloc(20 + paddedLength + remainingChunks.length)
  output.write('glTF', 0, 'utf8')
  output.writeUInt32LE(2, 4)
  output.writeUInt32LE(output.length, 8)
  output.writeUInt32LE(paddedLength, 12)
  output.writeUInt32LE(0x4e4f534a, 16)
  jsonChunk.copy(output, 20)
  remainingChunks.copy(output, 20 + paddedLength)
  return output
}
