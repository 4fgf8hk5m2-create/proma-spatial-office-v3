import { readFile } from 'node:fs/promises'

const COMPONENT_READERS = new Map([
  [5120, { bytes: 1, read: (view, offset) => view.getInt8(offset) }],
  [5121, { bytes: 1, read: (view, offset) => view.getUint8(offset) }],
  [5122, { bytes: 2, read: (view, offset) => view.getInt16(offset, true) }],
  [5123, { bytes: 2, read: (view, offset) => view.getUint16(offset, true) }],
  [5125, { bytes: 4, read: (view, offset) => view.getUint32(offset, true) }],
  [5126, { bytes: 4, read: (view, offset) => view.getFloat32(offset, true) }],
])

const TYPE_COMPONENTS = new Map([
  ['SCALAR', 1],
  ['VEC2', 2],
  ['VEC3', 3],
  ['VEC4', 4],
  ['MAT2', 4],
  ['MAT3', 9],
  ['MAT4', 16],
])

export function parseGlb(contents, label = 'agent GLB') {
  const bytes = Buffer.isBuffer(contents) ? contents : Buffer.from(contents)
  if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error(`${label}: invalid GLB magic`)
  }
  const version = bytes.readUInt32LE(4)
  const declaredLength = bytes.readUInt32LE(8)
  if (version !== 2) throw new Error(`${label}: expected glTF 2, found ${version}`)
  if (declaredLength !== bytes.length) {
    throw new Error(`${label}: declared ${declaredLength} bytes, found ${bytes.length}`)
  }

  let offset = 12
  let document = null
  let binary = null
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32LE(offset)
    const type = bytes.readUInt32LE(offset + 4)
    const start = offset + 8
    const end = start + length
    if (end > bytes.length) throw new Error(`${label}: chunk exceeds declared GLB length`)
    if (type === 0x4e4f534a) {
      document = JSON.parse(bytes.toString('utf8', start, end).replace(/[\u0000 ]+$/u, ''))
    } else if (type === 0x004e4942) {
      binary = bytes.subarray(start, end)
    }
    offset = end
  }
  if (!document) throw new Error(`${label}: missing JSON chunk`)
  return { document, binary, bytes: bytes.length }
}

export async function loadContract(contractPath) {
  return JSON.parse(await readFile(contractPath, 'utf8'))
}

export function auditAgentGlb({ document, binary, bytes }, contract, profile = 'source') {
  if (profile !== 'source' && profile !== 'optimized') {
    throw new Error(`Unknown profile: ${profile}`)
  }

  const failures = []
  const warnings = []
  const checks = []
  const nodes = document.nodes ?? []
  const meshes = document.meshes ?? []
  const accessors = document.accessors ?? []
  const extensionsUsed = new Set(document.extensionsUsed ?? [])
  const extensionsRequired = new Set(document.extensionsRequired ?? [])
  const semantic = contract.semanticNodes
  const budgets = contract.budgets

  const check = (id, ok, detail, severity = 'failure') => {
    checks.push({ id, ok: Boolean(ok), detail })
    if (ok) return
    const message = `${id}: ${detail}`
    if (severity === 'warning') warnings.push(message)
    else failures.push(message)
  }

  const namedNodeIndexes = new Map()
  nodes.forEach((node, index) => {
    if (!node.name) return
    const indexes = namedNodeIndexes.get(node.name) ?? []
    indexes.push(index)
    namedNodeIndexes.set(node.name, indexes)
  })
  const uniqueNodeIndex = (name) => {
    const indexes = namedNodeIndexes.get(name) ?? []
    return indexes.length === 1 ? indexes[0] : null
  }

  const avatarRootIndex = uniqueNodeIndex(semantic.avatarRoot)
  const rigIndex = uniqueNodeIndex(semantic.rig)
  check('semantic.avatar_root', avatarRootIndex !== null, `expected one ${semantic.avatarRoot}`)
  check('semantic.rig', rigIndex !== null, `expected one ${semantic.rig}`)
  for (const anchor of semantic.anchors) {
    check(`semantic.anchor.${anchor}`, uniqueNodeIndex(anchor) !== null, `expected one ${anchor}`)
  }

  const sceneRoots = new Set((document.scenes ?? []).flatMap((scene) => scene.nodes ?? []))
  check(
    'semantic.avatar_root_is_scene_root',
    avatarRootIndex !== null && sceneRoots.has(avatarRootIndex),
    `${semantic.avatarRoot} must be a scene root owned by R3F CharacterVisual`,
  )

  const descendants = avatarRootIndex === null ? new Set() : descendantIndexes(nodes, avatarRootIndex)
  if (avatarRootIndex !== null) descendants.add(avatarRootIndex)
  check(
    'semantic.rig_under_avatar_root',
    rigIndex !== null && descendants.has(rigIndex),
    `${semantic.rig} must be below ${semantic.avatarRoot}`,
  )

  const skins = document.skins ?? []
  check('skeleton.single_skin', skins.length === 1, `expected one skin, found ${skins.length}`)
  const skin = skins[0]
  const jointIndexes = skin?.joints ?? []
  const jointNames = jointIndexes.map((index) => nodes[index]?.name ?? `#${index}`)
  const missingBones = contract.requiredBones.filter((name) => !jointNames.includes(name))
  check('skeleton.required_bones', missingBones.length === 0, `missing ${missingBones.join(', ') || 'none'}`)
  check('skeleton.bone_budget', jointIndexes.length <= budgets.maxBones, `${jointIndexes.length}/${budgets.maxBones} bones`)
  check(
    'skeleton.unique_joint_names',
    new Set(jointNames).size === jointNames.length,
    `joint names must be unique (${jointNames.length} joints)`,
  )

  const meshNodeIndexes = [...descendants].filter((index) => nodes[index]?.mesh !== undefined)
  const skinnedNodeIndexes = meshNodeIndexes.filter((index) => nodes[index]?.skin !== undefined)
  const rigidMeshNodeIndexes = meshNodeIndexes.filter((index) => nodes[index]?.skin === undefined)
  check(
    'geometry.single_main_skinned_mesh',
    skinnedNodeIndexes.length === budgets.requiredMainSkinnedMeshes,
    `expected ${budgets.requiredMainSkinnedMeshes}, found ${skinnedNodeIndexes.length}`,
  )
  check(
    'geometry.no_rigid_character_parts',
    rigidMeshNodeIndexes.length === 0,
    `rigid mesh nodes: ${rigidMeshNodeIndexes.map((index) => nodes[index]?.name ?? `#${index}`).join(', ') || 'none'}`,
  )

  let drawCalls = 0
  let triangles = 0
  const materialIndexes = new Set()
  let missingSkinAttributes = 0
  for (const nodeIndex of meshNodeIndexes) {
    const mesh = meshes[nodes[nodeIndex].mesh]
    for (const primitive of mesh?.primitives ?? []) {
      drawCalls += 1
      if (primitive.material !== undefined) materialIndexes.add(primitive.material)
      const attributes = primitive.attributes ?? {}
      if (
        nodes[nodeIndex]?.skin !== undefined
        && (attributes.JOINTS_0 === undefined || attributes.WEIGHTS_0 === undefined)
      ) missingSkinAttributes += 1
      if ((primitive.mode ?? 4) === 4) {
        const count = primitive.indices === undefined
          ? accessors[attributes.POSITION]?.count ?? 0
          : accessors[primitive.indices]?.count ?? 0
        triangles += Math.floor(count / 3)
      }
    }
  }
  check('geometry.skin_attributes', missingSkinAttributes === 0, `${missingSkinAttributes} primitives lack JOINTS_0/WEIGHTS_0`)
  check('budget.materials', materialIndexes.size <= budgets.maxMaterials, `${materialIndexes.size}/${budgets.maxMaterials} materials`)
  const referencedMaterialNames = [...materialIndexes].map((index) => document.materials?.[index]?.name ?? `#${index}`)
  check(
    'runtime.department_accent_material',
    referencedMaterialNames.includes(contract.semanticMaterials.departmentAccent),
    `expected referenced material ${contract.semanticMaterials.departmentAccent}; found ${referencedMaterialNames.join(', ') || 'none'}`,
  )
  check('budget.draw_calls', drawCalls <= budgets.maxDrawCallsPerAvatar, `${drawCalls}/${budgets.maxDrawCallsPerAvatar} per avatar`)
  check('budget.triangles_hard_max', triangles <= budgets.triangleHardMax, `${triangles}/${budgets.triangleHardMax} triangles`)
  check(
    'budget.triangles_target_min',
    triangles >= budgets.triangleTargetMin,
    `${triangles}/${budgets.triangleTargetMin} target minimum`,
    'warning',
  )
  check('budget.file_bytes', bytes <= budgets.maxAgentBytes, `${bytes}/${budgets.maxAgentBytes} bytes`)

  const animations = document.animations ?? []
  const animationNames = animations.map((animation) => animation.name ?? '')
  const expectedClipNames = Object.keys(contract.clips)
  const duplicateClipNames = animationNames.filter((name, index) => animationNames.indexOf(name) !== index)
  const missingClips = expectedClipNames.filter((name) => !animationNames.includes(name))
  const extraClips = animationNames.filter((name) => !expectedClipNames.includes(name))
  check('animation.unique_clip_names', duplicateClipNames.length === 0, `duplicates: ${duplicateClipNames.join(', ') || 'none'}`)
  check('animation.exact_clip_set', missingClips.length === 0 && extraClips.length === 0, `missing [${missingClips}], extra [${extraClips}]`)

  const avatarTrackViolations = []
  const rootTranslationDrift = []
  const loopEndpointDeltas = {}
  const clipDurations = {}
  const rootBoneIndex = uniqueNodeIndex('root')
  for (const animation of animations) {
    const clipName = animation.name ?? ''
    const samplers = animation.samplers ?? []
    let duration = 0
    let largestLoopDelta = 0
    let loopWasMeasured = false
    for (const channel of animation.channels ?? []) {
      const sampler = samplers[channel.sampler]
      const targetNode = channel.target?.node
      const targetPath = channel.target?.path
      if (!sampler || targetNode === undefined || !targetPath) continue
      if (targetNode === avatarRootIndex || targetNode === rigIndex) {
        avatarTrackViolations.push({ clip: clipName, node: nodes[targetNode]?.name, path: targetPath })
      }

      const input = readAccessor(document, binary, sampler.input)
      const output = readAccessor(document, binary, sampler.output)
      if (input?.values.length) {
        duration = Math.max(duration, input.values.at(-1)?.[0] ?? 0)
      } else {
        // Meshopt-compressed accessors cannot be decoded by this lightweight
        // structural parser. glTF animation input accessors carry authoritative
        // min/max metadata, while the later Three.js gate decodes and exercises
        // the actual samples.
        const accessorDuration = accessors[sampler.input]?.max?.[0]
        if (Number.isFinite(accessorDuration)) duration = Math.max(duration, accessorDuration)
      }

      if (targetNode === rootBoneIndex && targetPath === 'translation' && output?.values.length) {
        const values = sampler.interpolation === 'CUBICSPLINE'
          ? output.values.filter((_, index) => index % 3 === 1)
          : output.values
        const origin = values[0]
        const drift = Math.max(...values.map((value) => vectorDistance(origin, value)))
        if (drift > budgets.maxRootTranslationDriftMetres) {
          rootTranslationDrift.push({ clip: clipName, driftMetres: drift })
        }
      }

      if (contract.clips[clipName] === 'repeat' && output?.values.length) {
        const values = sampler.interpolation === 'CUBICSPLINE'
          ? output.values.filter((_, index) => index % 3 === 1)
          : output.values
        const first = values[0]
        const last = values.at(-1)
        if (first && last) {
          const delta = targetPath === 'rotation'
            ? quaternionEndpointDelta(first, last)
            : vectorDistance(first, last)
          largestLoopDelta = Math.max(largestLoopDelta, delta)
          loopWasMeasured = true
        }
      }
    }
    clipDurations[clipName] = Number(duration.toFixed(6))
    if (contract.clips[clipName] === 'repeat') {
      loopEndpointDeltas[clipName] = loopWasMeasured ? Number(largestLoopDelta.toFixed(9)) : null
    }
  }
  check(
    'animation.avatar_root_has_no_tracks',
    avatarTrackViolations.length === 0,
    avatarTrackViolations.length ? JSON.stringify(avatarTrackViolations) : 'none',
  )
  check(
    'animation.no_root_motion',
    rootTranslationDrift.length === 0,
    rootTranslationDrift.length ? JSON.stringify(rootTranslationDrift) : 'root translation drift within 1 cm',
  )
  if (profile === 'source') {
    const unmeasured = Object.entries(loopEndpointDeltas).filter(([, value]) => value === null).map(([name]) => name)
    const badLoops = Object.entries(loopEndpointDeltas)
      .filter(([, value]) => value !== null && value > budgets.maxLoopEndpointDelta)
      .map(([name, value]) => `${name}:${value}`)
    check('animation.loop_endpoints_measured', unmeasured.length === 0, `unmeasured: ${unmeasured.join(', ') || 'none'}`)
    check('animation.loop_endpoints_close', badLoops.length === 0, `over tolerance: ${badLoops.join(', ') || 'none'}`)
  }
  for (const clipName of expectedClipNames) {
    check(`animation.duration.${clipName}`, (clipDurations[clipName] ?? 0) > 0, `${clipDurations[clipName] ?? 0} seconds`)
  }

  if (profile === 'source') {
    const compression = ['EXT_meshopt_compression', 'KHR_draco_mesh_compression'].filter((name) => extensionsUsed.has(name))
    check('delivery.source_uncompressed', compression.length === 0, `compression extensions: ${compression.join(', ') || 'none'}`)
  } else {
    check(
      'delivery.meshopt_required',
      extensionsUsed.has('EXT_meshopt_compression') && extensionsRequired.has('EXT_meshopt_compression'),
      'optimized GLB must require EXT_meshopt_compression',
    )
    const textures = document.textures ?? []
    const nonBasisTextures = textures.filter((texture) => texture.extensions?.KHR_texture_basisu?.source === undefined)
    check(
      'delivery.ktx2_if_textured',
      nonBasisTextures.length === 0,
      nonBasisTextures.length ? `${nonBasisTextures.length} textures are not KTX2/BasisU` : `${textures.length} textures; all KTX2 or no textures`,
    )
  }

  check(
    'runtime.24_avatar_draw_call_budget',
    drawCalls * budgets.maxFullyAnimatedAgents <= budgets.maxDrawCallsPerAvatar * budgets.maxFullyAnimatedAgents,
    `${drawCalls * budgets.maxFullyAnimatedAgents} avatar draw calls at ${budgets.maxFullyAnimatedAgents} agents`,
  )

  return {
    schemaVersion: 1,
    ok: failures.length === 0,
    profile,
    assetId: contract.assetId,
    summary: {
      bytes,
      nodes: nodes.length,
      bones: jointIndexes.length,
      skinnedMeshNodes: skinnedNodeIndexes.length,
      rigidMeshNodes: rigidMeshNodeIndexes.length,
      materials: materialIndexes.size,
      materialNames: referencedMaterialNames,
      drawCallsPerAvatar: drawCalls,
      drawCallsAt24Agents: drawCalls * budgets.maxFullyAnimatedAgents,
      triangles,
      clips: animationNames,
      clipPolicies: contract.clips,
      clipDurations,
      loopEndpointDeltas,
      extensionsUsed: [...extensionsUsed].sort(),
      extensionsRequired: [...extensionsRequired].sort(),
    },
    checks,
    failures,
    warnings,
  }
}

function descendantIndexes(nodes, rootIndex) {
  const found = new Set()
  const stack = [...(nodes[rootIndex]?.children ?? [])]
  while (stack.length) {
    const index = stack.pop()
    if (index === undefined || found.has(index)) continue
    found.add(index)
    stack.push(...(nodes[index]?.children ?? []))
  }
  return found
}

function readAccessor(document, binary, accessorIndex) {
  const accessor = document.accessors?.[accessorIndex]
  if (!accessor || !binary || accessor.bufferView === undefined || accessor.sparse) return null
  const bufferView = document.bufferViews?.[accessor.bufferView]
  if (!bufferView || bufferView.buffer !== 0 || bufferView.extensions?.EXT_meshopt_compression) return null
  const reader = COMPONENT_READERS.get(accessor.componentType)
  const components = TYPE_COMPONENTS.get(accessor.type)
  if (!reader || !components) return null
  const elementBytes = reader.bytes * components
  const stride = bufferView.byteStride ?? elementBytes
  const baseOffset = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength)
  const values = []
  for (let index = 0; index < accessor.count; index += 1) {
    const elementOffset = baseOffset + index * stride
    const value = []
    for (let component = 0; component < components; component += 1) {
      value.push(reader.read(view, elementOffset + component * reader.bytes))
    }
    values.push(value)
  }
  return { values }
}

function vectorDistance(left, right) {
  return Math.hypot(...left.map((value, index) => value - (right[index] ?? 0)))
}

function quaternionEndpointDelta(left, right) {
  const direct = vectorDistance(left, right)
  const antipodal = Math.hypot(...left.map((value, index) => value + (right[index] ?? 0)))
  return Math.min(direct, antipodal)
}
