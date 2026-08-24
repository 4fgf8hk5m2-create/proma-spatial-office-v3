#!/usr/bin/env node

/**
 * Blender intentionally exports an opaque material and therefore serializes
 * COLOR_0 as VEC3.  Restore the authored mask as COLOR_0.A without changing
 * material opacity: the unique violet RGB receives alpha 1, all other palette
 * colours receive alpha 0.  This is deterministic because violet is unique in
 * the locked v51 palette.
 */

import { mkdir, rename } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'

import { isInside, parseArgs, toPosixPath } from '../../qa/lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../../..')
const args = parseArgs(process.argv.slice(2))
const inputPath = path.resolve(projectRoot, String(args.input ?? 'staging/agent-v52/incoming/agent_base.glb'))
const outputPath = path.resolve(projectRoot, String(args.output ?? args.input ?? 'staging/agent-v52/incoming/agent_base.glb'))
for (const candidate of [inputPath, outputPath]) {
  if (!isInside(projectRoot, candidate)) throw new Error(`Path leaves project root: ${candidate}`)
}

const target = [0.665387, 0.514918, 0.913099]
const tolerance = 0.002
const io = new NodeIO()
const document = await io.read(inputPath)

let primitiveCount = 0
let vertexCount = 0
let accentVertices = 0
let baseVertices = 0
for (const mesh of document.getRoot().listMeshes()) {
  for (const primitive of mesh.listPrimitives()) {
    const color = primitive.getAttribute('COLOR_0')
    if (!color) continue
    primitiveCount += 1
    const source = color.getArray()
    if (!source) throw new Error('COLOR_0 has no array')
    const components = color.getElementSize()
    if (components !== 3 && components !== 4) throw new Error(`Expected COLOR_0 VEC3/VEC4, got ${components}`)
    const count = color.getCount()
    const rgba = new Float32Array(count * 4)
    for (let index = 0; index < count; index += 1) {
      const rgb = [source[index * components], source[index * components + 1], source[index * components + 2]]
      const accent = rgb.every((value, component) => Math.abs(value - target[component]) <= tolerance)
      rgba[index * 4] = rgb[0]
      rgba[index * 4 + 1] = rgb[1]
      rgba[index * 4 + 2] = rgb[2]
      rgba[index * 4 + 3] = accent ? 1 : 0
      accentVertices += accent ? 1 : 0
      baseVertices += accent ? 0 : 1
    }
    color.setType('VEC4').setArray(rgba).setNormalized(false)
    vertexCount += count
  }
}
if (primitiveCount !== 1 || vertexCount !== 5052 || accentVertices !== 851 || baseVertices !== 4201) {
  throw new Error(
    `Unexpected mask population: primitives=${primitiveCount}, vertices=${vertexCount}, accent=${accentVertices}, base=${baseVertices}`,
  )
}

for (const material of document.getRoot().listMaterials()) {
  material.setAlphaMode('OPAQUE').setAlpha(1)
  material.setExtras({
    ...material.getExtras(),
    accent_mask_attribute: 'COLOR_0',
    accent_mask_channel: 'A',
    alpha_mode_contract: 'OPAQUE',
  })
}

await mkdir(path.dirname(outputPath), { recursive: true })
const samePath = inputPath === outputPath
const writePath = samePath ? `${outputPath}.v52-mask.tmp.glb` : outputPath
await io.write(writePath, document)
if (samePath) await rename(writePath, outputPath)

console.log(JSON.stringify({
  input: toPosixPath(path.relative(projectRoot, inputPath)),
  output: toPosixPath(path.relative(projectRoot, outputPath)),
  primitiveCount,
  vertexCount,
  accentVertices,
  baseVertices,
  attribute: 'COLOR_0',
  channel: 'A',
  alphaMode: 'OPAQUE',
}))
