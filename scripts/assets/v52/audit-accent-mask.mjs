#!/usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

import { isInside, parseArgs, toPosixPath } from '../../qa/lib.mjs'
import { parseGlb } from '../v51/agent-contract.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../../..')
const args = parseArgs(process.argv.slice(2))
const inputPath = path.resolve(projectRoot, String(args.input ?? 'staging/agent-v52/incoming/agent_base.glb'))
const reportPath = args.report ? path.resolve(projectRoot, String(args.report)) : null
const profile = String(args.profile ?? 'source')
const targetAccent = [0.665387, 0.514918, 0.913099]
const rgbTolerance = profile === 'optimized' ? 0.005 : 0.0005

for (const candidate of [inputPath, ...(reportPath ? [reportPath] : [])]) {
  if (!isInside(projectRoot, candidate)) throw new Error(`Path leaves project root: ${candidate}`)
}

if (typeof globalThis.ProgressEvent === 'undefined') {
  globalThis.ProgressEvent = class ProgressEvent extends Event {
    constructor(type, init = {}) {
      super(type)
      this.lengthComputable = Boolean(init.lengthComputable)
      this.loaded = Number(init.loaded ?? 0)
      this.total = Number(init.total ?? 0)
    }
  }
}

const contents = await readFile(inputPath)
const parsed = parseGlb(contents, toPosixPath(path.relative(projectRoot, inputPath)))
await MeshoptDecoder.ready
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const gltf = await loader.parseAsync(
  contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength),
  `${path.dirname(inputPath)}/`,
)

const failures = []
const checks = []
const check = (id, ok, detail) => {
  checks.push({ id, ok: Boolean(ok), detail })
  if (!ok) failures.push(`${id}: ${detail}`)
}

const meshes = []
gltf.scene.traverse((node) => {
  if (node.isSkinnedMesh) meshes.push(node)
})
check('geometry.single_skinned_mesh', meshes.length === 1, `${meshes.length}/1`)
const mesh = meshes[0]
const color = mesh?.geometry.getAttribute('color')
check('mask.COLOR_0_present', Boolean(color), color ? `${color.count} vertices` : 'missing')
check('mask.COLOR_0_vec4', color?.itemSize === 4, `itemSize=${color?.itemSize ?? 0}`)

let accentVertices = 0
let baseVertices = 0
let nonBinaryAlpha = 0
let accentRgbMismatch = 0
let purpleWithBaseAlpha = 0
if (color?.itemSize === 4) {
  for (let index = 0; index < color.count; index += 1) {
    const rgb = [color.getX(index), color.getY(index), color.getZ(index)]
    const alpha = color.getW(index)
    const purple = rgb.every((value, component) => Math.abs(value - targetAccent[component]) <= rgbTolerance)
    if (Math.abs(alpha - 1) <= 1e-6) {
      accentVertices += 1
      if (!purple) accentRgbMismatch += 1
    } else if (Math.abs(alpha) <= 1e-6) {
      baseVertices += 1
      if (purple) purpleWithBaseAlpha += 1
    } else {
      nonBinaryAlpha += 1
    }
  }
}
check('mask.binary_alpha', nonBinaryAlpha === 0, `${nonBinaryAlpha} non-binary alpha values`)
check('mask.accent_vertices_present', accentVertices > 0, `${accentVertices} accent vertices`)
check('mask.base_vertices_present', baseVertices > 0, `${baseVertices} base vertices`)
check('mask.only_violet_is_accent', accentRgbMismatch === 0, `${accentRgbMismatch} alpha=1 vertices are not violet`)
check('mask.all_violet_is_accent', purpleWithBaseAlpha === 0, `${purpleWithBaseAlpha} violet vertices have alpha=0`)

const document = parsed.document
const materialIndexes = new Set()
for (const definition of document.meshes ?? []) {
  for (const primitive of definition.primitives ?? []) {
    if (primitive.material !== undefined) materialIndexes.add(primitive.material)
    const accessor = document.accessors?.[primitive.attributes?.COLOR_0]
    if (primitive.attributes?.COLOR_0 !== undefined) {
      check('gltf.COLOR_0_accessor_vec4', accessor?.type === 'VEC4', `type=${accessor?.type ?? 'missing'}`)
    }
  }
}
const materialDefinitions = [...materialIndexes].map((index) => document.materials?.[index])
const alphaModes = materialDefinitions.map((material) => material?.alphaMode ?? 'OPAQUE')
check('material.single_material', materialIndexes.size === 1, `${materialIndexes.size}/1`)
check('material.opaque_gltf', alphaModes.every((mode) => mode === 'OPAQUE'), alphaModes.join(', '))
check('material.opaque_three', Boolean(mesh?.material) && !mesh.material.transparent && mesh.material.opacity === 1, {
  transparent: mesh?.material?.transparent,
  opacity: mesh?.material?.opacity,
})
check('runtime.one_draw_call', mesh && !Array.isArray(mesh.material), Array.isArray(mesh?.material) ? mesh.material.length : 1)

const report = {
  schemaVersion: 1,
  audit: 'agent-v52-COLOR_0-alpha-accent-mask',
  ok: failures.length === 0,
  profile,
  input: toPosixPath(path.relative(projectRoot, inputPath)),
  summary: {
    vertexCount: color?.count ?? 0,
    colorItemSize: color?.itemSize ?? 0,
    colorStorage: color?.array?.constructor?.name ?? null,
    accentVertices,
    baseVertices,
    nonBinaryAlpha,
    accentRgbMismatch,
    purpleWithBaseAlpha,
    materialNames: materialDefinitions.map((material) => material?.name ?? null),
    alphaModes,
    drawCallsPerAvatar: mesh ? 1 : 0,
  },
  checks,
  failures,
}

const rendered = `${JSON.stringify(report, null, 2)}\n`
if (reportPath) {
  await mkdir(path.dirname(reportPath), { recursive: true })
  await writeFile(reportPath, rendered, 'utf8')
}
console.log(rendered.trimEnd())
if (!report.ok) process.exitCode = 1
