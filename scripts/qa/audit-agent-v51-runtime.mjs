#!/usr/bin/env node

/** Independent Three.js runtime gate for a staged v51 agent GLB. */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { isInside, parseArgs, toPosixPath } from './lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../..')
const args = parseArgs(process.argv.slice(2))
const inputPath = path.resolve(projectRoot, String(args.input ?? 'staging/agent-v51/incoming/agent_base.glb'))
const reportPath = args.report ? path.resolve(projectRoot, String(args.report)) : null
const rootName = String(args.root ?? 'ROOT_AGENT_VISUAL')
const rigName = String(args.rig ?? 'RIG_AGENT_BASE')
const expectedClips = ['Idle', 'Walk', 'Sit', 'Type', 'Talk', 'SitDown', 'StandUp']
const loopingClips = new Set(['Idle', 'Walk', 'Sit', 'Type', 'Talk'])
const transitionPairs = [
  ['Sit', 'end', 'StandUp', 'start'],
  ['StandUp', 'end', 'Idle', 'start'],
  ['Idle', 'end', 'Walk', 'start'],
  ['Walk', 'end', 'Idle', 'start'],
  ['Idle', 'end', 'SitDown', 'start'],
  ['SitDown', 'end', 'Sit', 'start'],
]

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

const failures = []
const checks = []
const check = (id, ok, details) => {
  checks.push({ id, ok: Boolean(ok), details })
  if (!ok) failures.push(id)
}

const contents = await readFile(inputPath)
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const gltf = await new Promise((resolve, reject) => {
  const arrayBuffer = contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength)
  loader.parse(arrayBuffer, `${path.dirname(inputPath)}/`, resolve, reject)
})

const sourceRoot = gltf.scene.getObjectByName(rootName)
const sourceRig = gltf.scene.getObjectByName(rigName)
check('semantic.root', Boolean(sourceRoot), rootName)
check('semantic.rig', Boolean(sourceRig), rigName)
check('semantic.rig_under_root', Boolean(sourceRoot && sourceRig && isDescendant(sourceRoot, sourceRig)), { rootName, rigName })

const sourceSkinnedMeshes = []
sourceRoot?.traverse((node) => {
  if (node.isSkinnedMesh) sourceSkinnedMeshes.push(node)
})
check('runtime.single_skinned_mesh', sourceSkinnedMeshes.length === 1, sourceSkinnedMeshes.map((mesh) => mesh.name))
const sourceMesh = sourceSkinnedMeshes[0]

const clipNames = gltf.animations.map((clip) => clip.name)
check(
  'runtime.exact_seven_clips',
  clipNames.length === expectedClips.length && expectedClips.every((name) => clipNames.includes(name)),
  clipNames,
)
const clips = new Map(gltf.animations.map((clip) => [clip.name, clip]))

let weightSummary = null
let inverseBindSummary = null
let geometrySummary = null
if (sourceMesh) {
  const geometry = sourceMesh.geometry
  const position = geometry.getAttribute('position')
  const skinIndex = geometry.getAttribute('skinIndex')
  const skinWeight = geometry.getAttribute('skinWeight')
  const skeleton = sourceMesh.skeleton
  const badWeightSums = []
  const invalidJointIndexes = []
  const unweighted = []
  if (position && skinIndex && skinWeight) {
    for (let index = 0; index < position.count; index += 1) {
      let sum = 0
      let positive = 0
      for (let component = 0; component < 4; component += 1) {
        const weight = skinWeight.getComponent(index, component)
        const joint = skinIndex.getComponent(index, component)
        if (!Number.isFinite(weight) || weight < -1e-8) badWeightSums.push({ vertex: index, component, weight })
        if (weight > 1e-8) {
          positive += 1
          sum += weight
          if (!Number.isInteger(joint) || joint < 0 || joint >= skeleton.bones.length) {
            invalidJointIndexes.push({ vertex: index, component, joint })
          }
        }
      }
      if (positive === 0) unweighted.push(index)
      else if (Math.abs(sum - 1) > 1e-3) badWeightSums.push({ vertex: index, sum })
    }
  }
  weightSummary = {
    vertexCount: position?.count ?? 0,
    hasSkinIndex: Boolean(skinIndex),
    hasSkinWeight: Boolean(skinWeight),
    unweightedCount: unweighted.length,
    unweighted: unweighted.slice(0, 50),
    badWeightSumCount: badWeightSums.length,
    badWeightSums: badWeightSums.slice(0, 50),
    invalidJointIndexCount: invalidJointIndexes.length,
    invalidJointIndexes: invalidJointIndexes.slice(0, 50),
  }
  check(
    'skin.weights_valid',
    Boolean(position && skinIndex && skinWeight) && unweighted.length === 0 && badWeightSums.length === 0 && invalidJointIndexes.length === 0,
    weightSummary,
  )

  const badInverseBinds = []
  skeleton.boneInverses.forEach((matrix, index) => {
    const finite = matrix.elements.every(Number.isFinite)
    const determinant = finite ? matrix.determinant() : Number.NaN
    if (!finite || !Number.isFinite(determinant) || Math.abs(determinant) < 1e-8) {
      badInverseBinds.push({ index, bone: skeleton.bones[index]?.name, determinant })
    }
  })
  inverseBindSummary = {
    bones: skeleton.bones.length,
    inverseBindMatrices: skeleton.boneInverses.length,
    bad: badInverseBinds,
  }
  check(
    'skin.inverse_bind_matrices',
    skeleton.bones.length === skeleton.boneInverses.length && badInverseBinds.length === 0,
    inverseBindSummary,
  )

  const materialCount = Array.isArray(sourceMesh.material) ? sourceMesh.material.length : 1
  const drawCalls = Math.max(1, geometry.groups.length || 1)
  const triangles = geometry.index ? geometry.index.count / 3 : (position?.count ?? 0) / 3
  geometrySummary = {
    materials: materialCount,
    drawCallsPerAvatar: drawCalls,
    drawCallsAt24: drawCalls * 24,
    triangles,
    bytes: contents.length,
  }
  check('budget.materials', materialCount <= 2, geometrySummary)
  check('budget.draw_calls_24', drawCalls <= 2 && drawCalls * 24 <= 48, geometrySummary)
  check('budget.triangles', triangles >= 8000 && triangles <= 12000, geometrySummary)
  check('budget.bytes', contents.length <= 2 * 1024 * 1024, geometrySummary)
}

let runtimeSummary = null
if (sourceRoot && sourceMesh && expectedClips.every((name) => clips.has(name))) {
  const groundSamples = {}
  const rootMotion = {}
  const loopPoseDeltas = {}
  const clipPoseEndpoints = new Map()
  const invalidBounds = []
  for (const clipName of expectedClips) {
    const clip = clips.get(clipName)
    const sample = SkeletonUtils.clone(sourceRoot)
    resetTransform(sample)
    const sampleMesh = firstSkinnedMesh(sample)
    const sampleRootBone = sample.getObjectByName('root')
    const mixer = new THREE.AnimationMixer(sample)
    const action = mixer.clipAction(clip)
    action.reset()
    if (loopingClips.has(clipName)) {
      action.setLoop(THREE.LoopRepeat, Number.POSITIVE_INFINITY)
    } else {
      // The lifecycle contract defines StandUp/SitDown as one-shot clips.
      // Evaluating them with AnimationAction's default LoopRepeat makes an
      // exact sample at clip.duration wrap to frame zero and produces a false
      // transition discontinuity at the final pose.
      action.setLoop(THREE.LoopOnce, 1)
      action.clampWhenFinished = true
    }
    action.play()
    const rows = []
    const rootTranslations = []
    const steps = Math.max(1, Math.ceil(clip.duration * 30))
    let startSignature = null
    let endSignature = null
    for (let step = 0; step <= steps; step += 1) {
      const time = clip.duration * (step / steps)
      mixer.setTime(time)
      sample.updateMatrixWorld(true)
      sampleMesh.skeleton.update()
      const bounds = skinnedBounds(sampleMesh)
      if (![bounds.minY, bounds.maxY].every(Number.isFinite)) invalidBounds.push({ clip: clipName, time })
      rows.push({ time: round(time), minY: round(bounds.minY) })
      rootTranslations.push(sampleRootBone?.position.clone() ?? new THREE.Vector3())
      if (step === 0) startSignature = bonePoseSignature(sampleMesh.skeleton)
      if (step === steps) endSignature = bonePoseSignature(sampleMesh.skeleton)
    }
    const origin = rootTranslations[0]
    rootMotion[clipName] = Math.max(...rootTranslations.map((position) => position.distanceTo(origin)))
    groundSamples[clipName] = rows
    clipPoseEndpoints.set(clipName, { start: startSignature, end: endSignature })
    if (loopingClips.has(clipName)) loopPoseDeltas[clipName] = signatureDelta(startSignature, endSignature)
    mixer.stopAllAction()
    mixer.uncacheRoot(sample)
  }

  const groundFailures = []
  for (const [clip, rows] of Object.entries(groundSamples)) {
    for (const row of rows) {
      if (row.minY < -0.02 || row.minY > 0.03) groundFailures.push({ clip, ...row })
    }
  }
  check('runtime.finite_bounds', invalidBounds.length === 0, invalidBounds)
  check('runtime.dense_ground_contact', groundFailures.length === 0, { count: groundFailures.length, failures: groundFailures.slice(0, 100) })
  check('runtime.zero_root_motion', Object.values(rootMotion).every((value) => value <= 1e-4), rootMotion)
  check('runtime.loop_pose_closure', Object.values(loopPoseDeltas).every((value) => value <= 1e-3), loopPoseDeltas)

  const transitionDeltas = {}
  for (const [left, leftEndpoint, right, rightEndpoint] of transitionPairs) {
    const key = `${left}.${leftEndpoint}->${right}.${rightEndpoint}`
    transitionDeltas[key] = signatureDelta(
      clipPoseEndpoints.get(left)[leftEndpoint],
      clipPoseEndpoints.get(right)[rightEndpoint],
    )
  }
  check('runtime.transition_boundaries', Object.values(transitionDeltas).every((value) => value <= 5e-3), transitionDeltas)

  const clones = Array.from({ length: 24 }, () => SkeletonUtils.clone(sourceRoot))
  clones.forEach(resetTransform)
  const cloneMeshes = clones.map(firstSkinnedMesh)
  const uniqueSkeletons = new Set(cloneMeshes.map((mesh) => mesh.skeleton)).size
  const allGeometryShared = cloneMeshes.every((mesh) => mesh.geometry === sourceMesh.geometry)
  const allMaterialsShared = cloneMeshes.every((mesh) => sameMaterials(mesh.material, sourceMesh.material))
  const allBonesIndependent = cloneMeshes.every((mesh, index) => (
    cloneMeshes.every((other, otherIndex) => index === otherIndex || !mesh.skeleton.bones.some((bone) => other.skeleton.bones.includes(bone)))
  ))

  const idleClone = clones[1]
  const walkingClone = clones[0]
  const idleMesh = cloneMeshes[1]
  const walkMesh = cloneMeshes[0]
  const idleMixer = new THREE.AnimationMixer(idleClone)
  const walkMixer = new THREE.AnimationMixer(walkingClone)
  idleMixer.clipAction(clips.get('Sit')).play()
  walkMixer.clipAction(clips.get('StandUp')).play()
  idleMixer.setTime(clips.get('Sit').duration * 0.5)
  idleClone.updateMatrixWorld(true)
  idleMesh.skeleton.update()
  const idleBefore = bonePoseSignature(idleMesh.skeleton)
  walkMixer.setTime(clips.get('StandUp').duration * 0.5)
  walkingClone.updateMatrixWorld(true)
  walkMesh.skeleton.update()
  const idleAfter = bonePoseSignature(idleMesh.skeleton)
  const independentUpdateDelta = signatureDelta(idleBefore, idleAfter)
  const distinctPoseDelta = signatureDelta(idleBefore, bonePoseSignature(walkMesh.skeleton))
  check(
    'runtime.24_skeleton_safe_clones',
    uniqueSkeletons === 24 && allGeometryShared && allMaterialsShared && allBonesIndependent
      && independentUpdateDelta <= 1e-9 && distinctPoseDelta > 1e-3,
    {
      clones: 24,
      uniqueSkeletons,
      allGeometryShared,
      allMaterialsShared,
      allBonesIndependent,
      independentUpdateDelta,
      distinctPoseDelta,
    },
  )
  runtimeSummary = {
    groundSamples,
    rootMotion,
    loopPoseDeltas,
    transitionDeltas,
  }
}

const report = {
  schemaVersion: 1,
  audit: 'agent-base-v51-independent-three-runtime-gate',
  ok: failures.length === 0,
  input: toPosixPath(path.relative(projectRoot, inputPath)),
  summary: {
    bytes: contents.length,
    clips: clipNames,
    weightSummary,
    inverseBindSummary,
    geometrySummary,
    runtimeSummary,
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

function isDescendant(root, candidate) {
  let current = candidate
  while (current) {
    if (current === root) return true
    current = current.parent
  }
  return false
}

function firstSkinnedMesh(root) {
  let result = null
  root.traverse((node) => {
    if (!result && node.isSkinnedMesh) result = node
  })
  if (!result) throw new Error(`No SkinnedMesh below ${root.name}`)
  return result
}

function resetTransform(object) {
  object.position.set(0, 0, 0)
  object.quaternion.identity()
  object.scale.set(1, 1, 1)
  object.updateMatrix()
  object.updateMatrixWorld(true)
}

function skinnedBounds(mesh) {
  const position = mesh.geometry.getAttribute('position')
  const point = new THREE.Vector3()
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (let index = 0; index < position.count; index += 1) {
    mesh.getVertexPosition(index, point)
    mesh.localToWorld(point)
    minY = Math.min(minY, point.y)
    maxY = Math.max(maxY, point.y)
  }
  return { minY, maxY }
}

function bonePoseSignature(skeleton) {
  const values = []
  for (const bone of skeleton.bones) {
    bone.updateMatrixWorld(true)
    values.push(...bone.matrixWorld.elements)
  }
  return values
}

function signatureDelta(left, right) {
  if (!left || !right || left.length !== right.length) return Number.POSITIVE_INFINITY
  let maximum = 0
  for (let index = 0; index < left.length; index += 1) maximum = Math.max(maximum, Math.abs(left[index] - right[index]))
  return maximum
}

function sameMaterials(left, right) {
  const leftItems = Array.isArray(left) ? left : [left]
  const rightItems = Array.isArray(right) ? right : [right]
  return leftItems.length === rightItems.length && leftItems.every((item, index) => item === rightItems[index])
}

function round(value) {
  return Number(value.toFixed(6))
}
