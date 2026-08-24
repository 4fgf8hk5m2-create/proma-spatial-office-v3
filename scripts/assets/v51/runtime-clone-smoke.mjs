#!/usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'

import { isInside, parseArgs, toPosixPath } from '../../qa/lib.mjs'
import { loadContract } from './agent-contract.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../../..')
const args = parseArgs(process.argv.slice(2))
const inputPath = path.resolve(projectRoot, String(args.input ?? 'staging/agent-v51/incoming/agent_base.glb'))
const contractPath = path.resolve(projectRoot, String(args.contract ?? 'scripts/assets/v51/agent-v51-contract.json'))
const reportPath = args.report ? path.resolve(projectRoot, String(args.report)) : null

for (const candidate of [inputPath, contractPath, ...(reportPath ? [reportPath] : [])]) {
  if (!isInside(projectRoot, candidate)) throw new Error(`Path leaves project root: ${candidate}`)
}

const contract = await loadContract(contractPath)
const input = await readFile(inputPath)
await MeshoptDecoder.ready
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const gltf = await loader.parseAsync(
  input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength),
  `${path.dirname(inputPath)}/`,
)

const failures = []
const checks = []
const check = (id, ok, detail) => {
  checks.push({ id, ok: Boolean(ok), detail })
  if (!ok) failures.push(`${id}: ${detail}`)
}

const prototype = gltf.scene.getObjectByName(contract.semanticNodes.avatarRoot)
check('runtime.prototype', Boolean(prototype), `expected ${contract.semanticNodes.avatarRoot}`)

const expectedClipNames = Object.keys(contract.clips)
const clipNames = gltf.animations.map((clip) => clip.name)
check(
  'runtime.clip_set',
  expectedClipNames.length === clipNames.length && expectedClipNames.every((name) => clipNames.includes(name)),
  `clips: ${clipNames.join(', ')}`,
)

const clones = prototype
  ? Array.from({ length: contract.budgets.maxFullyAnimatedAgents }, () => SkeletonUtils.clone(prototype))
  : []
const mixers = clones.map((clone) => new THREE.AnimationMixer(clone))
check('runtime.clone_count', clones.length === 24, `${clones.length}/24 clones`)
check('runtime.independent_mixers', new Set(mixers).size === clones.length, `${new Set(mixers).size}/${clones.length} unique mixers`)

const skeletons = []
const skinnedMeshesPerClone = []
const drawCallsPerClone = []
for (const clone of clones) {
  const skinnedMeshes = []
  let drawCalls = 0
  clone.traverse((node) => {
    if (!node.isMesh) return
    drawCalls += Array.isArray(node.material) ? node.material.length : 1
    if (node.isSkinnedMesh) {
      skinnedMeshes.push(node)
      skeletons.push(node.skeleton)
    }
  })
  skinnedMeshesPerClone.push(skinnedMeshes.length)
  drawCallsPerClone.push(drawCalls)
}
check(
  'runtime.one_skinned_mesh_per_clone',
  skinnedMeshesPerClone.every((count) => count === contract.budgets.requiredMainSkinnedMeshes),
  `counts: ${skinnedMeshesPerClone.join(', ')}`,
)
check(
  'runtime.independent_skeletons',
  skeletons.length === clones.length && new Set(skeletons).size === skeletons.length,
  `${new Set(skeletons).size}/${skeletons.length} unique skeletons`,
)
const boneObjects = skeletons.flatMap((skeleton) => skeleton.bones)
check(
  'runtime.independent_bones',
  new Set(boneObjects).size === boneObjects.length,
  `${new Set(boneObjects).size}/${boneObjects.length} unique bone objects`,
)
check(
  'runtime.draw_call_budget',
  drawCallsPerClone.every((count) => count <= contract.budgets.maxDrawCallsPerAvatar),
  `per clone: ${drawCallsPerClone.join(', ')}`,
)

const clipsByName = new Map(gltf.animations.map((clip) => [clip.name, clip]))
let transitionActionsClamped = true
let stableActionsRepeated = true
for (const [index, mixer] of mixers.entries()) {
  const clone = clones[index]
  const transitionName = index % 2 === 0 ? 'StandUp' : 'SitDown'
  const transitionClip = clipsByName.get(transitionName)
  if (!transitionClip) {
    transitionActionsClamped = false
    continue
  }
  const transition = mixer.clipAction(transitionClip, clone)
  transition.reset().setLoop(THREE.LoopOnce, 1)
  transition.clampWhenFinished = true
  transition.play()
  mixer.update(transitionClip.duration + 0.1)
  transitionActionsClamped &&= transition.paused && Math.abs(transition.time - transitionClip.duration) <= 1e-6
  mixer.stopAllAction()

  const stableName = ['Idle', 'Walk', 'Sit', 'Type', 'Talk'][index % 5]
  const stableClip = clipsByName.get(stableName)
  if (!stableClip) {
    stableActionsRepeated = false
    continue
  }
  const stable = mixer.clipAction(stableClip, clone)
  stable.reset().setLoop(THREE.LoopRepeat, Number.POSITIVE_INFINITY).play()
  mixer.update(stableClip.duration * 1.25)
  stableActionsRepeated &&= stable.isRunning() && stable.time < stableClip.duration
}
check('runtime.transition_actions_clamp', transitionActionsClamped, 'StandUp/SitDown must stop on their final pose')
check('runtime.stable_actions_repeat', stableActionsRepeated, 'Idle/Walk/Sit/Type/Talk must continue looping')

for (const mixer of mixers) {
  mixer.stopAllAction()
  mixer.uncacheRoot(mixer.getRoot())
}

const report = {
  schemaVersion: 1,
  ok: failures.length === 0,
  input: toPosixPath(path.relative(projectRoot, inputPath)),
  clones: clones.length,
  mixers: mixers.length,
  skeletons: skeletons.length,
  drawCallsPerClone,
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
