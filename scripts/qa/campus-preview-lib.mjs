import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { validateBytes } from 'gltf-validator'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { isInside, readJson, sha256File, walkFiles } from './lib.mjs'

const GLB_MAGIC = 0x46546c67
const JSON_CHUNK = 0x4e4f534a
const EXPECTED_CATEGORIES = ['environment', 'furniture', 'screens', 'people']

export function parseGlbDocument(contents, label = 'GLB') {
  const bytes = Buffer.isBuffer(contents) ? contents : Buffer.from(contents)
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== GLB_MAGIC) {
    throw new Error(`${label}: invalid GLB magic/header`)
  }
  if (bytes.readUInt32LE(4) !== 2) throw new Error(`${label}: expected glTF 2.0`)
  if (bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error(`${label}: declared length does not match file length`)
  }

  let offset = 12
  while (offset + 8 <= bytes.length) {
    const chunkLength = bytes.readUInt32LE(offset)
    const chunkType = bytes.readUInt32LE(offset + 4)
    const start = offset + 8
    const end = start + chunkLength
    if (end > bytes.length) throw new Error(`${label}: truncated GLB chunk`)
    if (chunkType === JSON_CHUNK) {
      return JSON.parse(bytes.subarray(start, end).toString('utf8').replace(/[\u0000\s]+$/u, ''))
    }
    offset = end
  }
  throw new Error(`${label}: JSON chunk not found`)
}

export function glbStaticStats(document, bytes = 0) {
  const accessors = document.accessors ?? []
  const meshes = document.meshes ?? []
  const nodes = document.nodes ?? []
  const primitiveTriangles = new Map()
  let meshPrimitiveCount = 0
  let triangles = 0

  meshes.forEach((mesh, meshIndex) => {
    let meshTriangles = 0
    for (const primitive of mesh.primitives ?? []) {
      meshPrimitiveCount += 1
      if ((primitive.mode ?? 4) !== 4) continue
      const accessorIndex = primitive.indices ?? primitive.attributes?.POSITION
      const count = Number(accessors[accessorIndex]?.count ?? 0)
      meshTriangles += Math.floor(count / 3)
    }
    primitiveTriangles.set(meshIndex, meshTriangles)
  })

  let drawCallRefs = 0
  let sceneTriangles = 0
  for (const node of nodes) {
    if (!Number.isInteger(node.mesh)) continue
    const mesh = meshes[node.mesh]
    drawCallRefs += mesh?.primitives?.length ?? 0
    sceneTriangles += primitiveTriangles.get(node.mesh) ?? 0
  }
  if (drawCallRefs === 0) {
    drawCallRefs = meshPrimitiveCount
    sceneTriangles = [...primitiveTriangles.values()].reduce((sum, value) => sum + value, 0)
  }
  triangles = sceneTriangles

  const materialIndexes = new Set()
  for (const mesh of meshes) {
    for (const primitive of mesh.primitives ?? []) {
      if (Number.isInteger(primitive.material)) materialIndexes.add(primitive.material)
    }
  }
  const nodeNames = nodes.map((node) => String(node.name ?? '')).filter(Boolean)
  const animationNames = (document.animations ?? []).map((animation) => String(animation.name ?? '')).filter(Boolean)
  const skinJointCounts = (document.skins ?? []).map((skin) => skin.joints?.length ?? 0)
  const embeddedImageBytes = (document.images ?? []).reduce((sum, image) => {
    const view = document.bufferViews?.[image.bufferView]
    return sum + Number(view?.byteLength ?? 0)
  }, 0)

  return {
    bytes,
    nodes: nodes.length,
    meshes: meshes.length,
    meshPrimitiveCount,
    drawCallRefs,
    triangles,
    materials: materialIndexes.size,
    textures: document.textures?.length ?? 0,
    embeddedImageBytes,
    skins: document.skins?.length ?? 0,
    maxBones: skinJointCounts.length > 0 ? Math.max(...skinJointCounts) : 0,
    skinnedNodeRefs: nodes.filter((node) => Number.isInteger(node.skin)).length,
    nodeNames,
    animationNames,
    extensionsUsed: document.extensionsUsed ?? [],
  }
}

export async function inspectGlb(filePath) {
  const contents = await readFile(filePath)
  const document = parseGlbDocument(contents, filePath)
  const validation = await validateBytes(new Uint8Array(contents), {
    uri: path.basename(filePath),
    maxIssues: 500,
  })
  return {
    path: filePath,
    sha256: createHash('sha256').update(contents).digest('hex'),
    ...glbStaticStats(document, contents.length),
    validator: {
      errors: validation.issues?.numErrors ?? 0,
      warnings: validation.issues?.numWarnings ?? 0,
      infos: validation.issues?.numInfos ?? 0,
      hints: validation.issues?.numHints ?? 0,
      messages: (validation.issues?.messages ?? []).slice(0, 100),
    },
  }
}

async function verifyInventory(projectRoot, assetRoot, manifestPath, failures) {
  let manifest
  try {
    manifest = await readJson(manifestPath)
  } catch (error) {
    failures.push(`inventory manifest unreadable: ${error.message}`)
    return { manifest: null, entries: new Map(), root: assetRoot }
  }
  if (manifest.schemaVersion !== 1 || manifest.algorithm !== 'sha256' || !Array.isArray(manifest.assets)) {
    failures.push('inventory manifest schemaVersion/algorithm/assets is invalid')
    return { manifest, entries: new Map(), root: assetRoot }
  }
  const inventoryRoot = path.resolve(path.dirname(manifestPath), String(manifest.assetRoot ?? '.'))
  if (!isInside(projectRoot, inventoryRoot)) failures.push('inventory assetRoot leaves project root')
  const entries = new Map()
  for (const entry of manifest.assets) {
    if (!entry || typeof entry.path !== 'string') {
      failures.push('inventory contains an invalid asset entry')
      continue
    }
    const absolutePath = path.resolve(inventoryRoot, entry.path)
    if (!isInside(inventoryRoot, absolutePath)) {
      failures.push(`inventory path leaves assetRoot: ${entry.path}`)
      continue
    }
    if (entries.has(absolutePath)) {
      failures.push(`inventory repeats path: ${entry.path}`)
      continue
    }
    try {
      const metadata = await stat(absolutePath)
      const actualSha = await sha256File(absolutePath)
      if (!metadata.isFile()) failures.push(`inventory entry is not a file: ${entry.path}`)
      if (metadata.size !== entry.bytes) failures.push(`inventory byte mismatch: ${entry.path}`)
      if (actualSha !== String(entry.sha256 ?? '').toLowerCase()) failures.push(`inventory SHA-256 mismatch: ${entry.path}`)
      entries.set(absolutePath, { ...entry, absolutePath, actualSha, actualBytes: metadata.size })
    } catch (error) {
      failures.push(`inventory asset missing/unreadable: ${entry.path} (${error.message})`)
    }
  }

  const glbs = (await walkFiles(assetRoot, { allowMissing: true })).filter((file) => path.extname(file).toLowerCase() === '.glb')
  for (const glb of glbs) {
    if (!entries.has(path.resolve(glb))) failures.push(`inventory does not cover GLB: ${path.relative(assetRoot, glb)}`)
  }
  return { manifest, entries, root: inventoryRoot }
}

function resolveSemanticSource(projectRoot, assetRoot, entry) {
  if (entry.source_file) return path.resolve(projectRoot, entry.source_file)
  if (entry.sourceFile) return path.resolve(projectRoot, entry.sourceFile)
  if (entry.uri) return path.resolve(assetRoot, String(entry.uri).replace(/^\/assets\/3d\//, ''))
  return null
}

function runtimeAssetPath(assetRoot, id, overridePaths) {
  const override = overridePaths?.[id]
  return override ? path.resolve(override) : path.join(assetRoot, 'optimized', `${id}.glb`)
}

function pushCheck(report, id, ok, details) {
  report.checks.push({ id, ok: Boolean(ok), details })
  if (!ok) report.failures.push(`${id}: ${typeof details === 'string' ? details : JSON.stringify(details)}`)
}

export async function auditCampusPreview({
  projectRoot,
  assetRoot,
  semanticManifestPath,
  inventoryManifestPath,
  configPath,
  overridePaths = {},
  release = false,
}) {
  const config = await readJson(configPath)
  const report = {
    schemaVersion: 1,
    ok: false,
    mode: release ? 'release' : 'preview',
    projectRoot,
    assetRoot,
    semanticManifestPath,
    inventoryManifestPath,
    checks: [],
    failures: [],
    warnings: [],
    assets: {},
    sourceAssets: {},
    categories: {},
    totals: {},
    clone24: null,
  }

  if (!isInside(projectRoot, assetRoot)) report.failures.push('asset root leaves project root')
  const inventory = await verifyInventory(projectRoot, assetRoot, inventoryManifestPath, report.failures)

  let semanticManifest
  try {
    semanticManifest = await readJson(semanticManifestPath)
  } catch (error) {
    report.failures.push(`semantic manifest unreadable: ${error.message}`)
    semanticManifest = { assets: [] }
  }
  const semanticEntries = new Map((semanticManifest.assets ?? []).map((entry) => [entry.id, entry]))
  const expectedIds = Object.keys(config.expectedAssets)
  pushCheck(report, 'manifest.semantic_asset_ids', expectedIds.every((id) => semanticEntries.has(id)), {
    expected: expectedIds,
    actual: [...semanticEntries.keys()],
  })
  const prototypeOnly = semanticManifest.runtime_policy?.prototype_only === true
  if (prototypeOnly) {
    const message = 'semantic manifest still declares runtime_policy.prototype_only=true'
    if (release) report.failures.push(`manifest.production: ${message}`)
    else report.warnings.push(message)
  }

  for (const id of expectedIds) {
    const expected = config.expectedAssets[id]
    report.categories[id] = expected.category
    const semanticEntry = semanticEntries.get(id)
    if (semanticEntry) {
      const sourcePath = resolveSemanticSource(projectRoot, assetRoot, semanticEntry)
      if (!sourcePath || !isInside(projectRoot, sourcePath)) {
        report.failures.push(`source path invalid for ${id}`)
      } else {
        try {
          const source = await inspectGlb(sourcePath)
          report.sourceAssets[id] = source
          if (semanticEntry.sha256 && source.sha256 !== semanticEntry.sha256) {
            report.failures.push(`semantic source SHA-256 mismatch: ${id}`)
          }
          if (semanticEntry.bytes !== undefined && source.bytes !== semanticEntry.bytes) {
            report.failures.push(`semantic source byte mismatch: ${id}`)
          }
          if (source.validator.errors > 0) report.failures.push(`source GLB validator errors: ${id} (${source.validator.errors})`)
          if (source.validator.warnings > 0) report.warnings.push(`source GLB validator warnings: ${id} (${source.validator.warnings})`)
        } catch (error) {
          report.failures.push(`source GLB audit failed: ${id} (${error.message})`)
        }
      }
    }

    const runtimePath = runtimeAssetPath(assetRoot, id, overridePaths)
    if (!isInside(projectRoot, runtimePath)) {
      report.failures.push(`runtime path leaves project root: ${id}`)
      continue
    }
    try {
      const runtime = await inspectGlb(runtimePath)
      report.assets[id] = runtime
      if (runtime.validator.errors > 0) report.failures.push(`optimized GLB validator errors: ${id} (${runtime.validator.errors})`)
      if (runtime.validator.warnings > 0) report.warnings.push(`optimized GLB validator warnings: ${id} (${runtime.validator.warnings})`)
      for (const requiredNode of expected.requiredNodes ?? []) {
        if (!runtime.nodeNames.includes(requiredNode)) report.failures.push(`runtime node missing: ${id}/${requiredNode}`)
      }
      if (expected.requiredPrefix) {
        const count = runtime.nodeNames.filter((name) => name.startsWith(expected.requiredPrefix)).length
        if (count !== expected.requiredPrefixCount) {
          report.failures.push(`runtime prefix count mismatch: ${id}/${expected.requiredPrefix} expected ${expected.requiredPrefixCount}, found ${count}`)
        }
      }
      if (expected.requiredAnimations) {
        const names = new Set(runtime.animationNames)
        if (names.size !== expected.requiredAnimations.length || expected.requiredAnimations.some((name) => !names.has(name))) {
          report.failures.push(`runtime animation set mismatch: ${id}`)
        }
      }
      for (const [field, limit] of [
        ['bytes', expected.maxBytes],
        ['triangles', expected.maxTriangles],
        ['drawCallRefs', expected.maxDrawCalls],
        ['materials', expected.maxMaterials],
        ['maxBones', expected.maxBones],
      ]) {
        if (limit !== undefined && runtime[field] > limit) report.failures.push(`runtime budget exceeded: ${id}/${field} ${runtime[field]} > ${limit}`)
      }
      if (expected.minTriangles !== undefined && runtime.triangles < expected.minTriangles) {
        report.failures.push(`runtime budget below sample floor: ${id}/triangles ${runtime.triangles} < ${expected.minTriangles}`)
      }

      const inventoryEntry = inventory.entries.get(path.resolve(runtimePath))
      if (!overridePaths[id] && !inventoryEntry) report.failures.push(`runtime GLB is absent from SHA inventory: ${id}`)
      runtime.firstLoad = inventoryEntry?.firstLoad ?? (id === 'agent_base' && Boolean(overridePaths[id]) ? true : null)
    } catch (error) {
      report.failures.push(`runtime GLB audit failed: ${id} (${error.message})`)
    }
  }

  const categorySet = new Set(Object.values(report.categories))
  pushCheck(report, 'manifest.category_coverage', EXPECTED_CATEGORIES.every((category) => categorySet.has(category)), {
    expected: EXPECTED_CATEGORIES,
    actual: [...categorySet],
  })
  const screenPattern = new RegExp(config.screenNodePattern, 'i')
  const screenNodes = Object.entries(report.assets).flatMap(([id, asset]) => (
    asset.nodeNames.filter((name) => screenPattern.test(name)).map((name) => `${id}/${name}`)
  ))
  pushCheck(report, 'assets.screen_semantics', screenNodes.length >= config.minimumScreenNodes, {
    minimum: config.minimumScreenNodes,
    count: screenNodes.length,
    sample: screenNodes.slice(0, 30),
  })

  const runtimeAssets = Object.values(report.assets)
  const allRuntimeBytes = runtimeAssets.reduce((sum, asset) => sum + asset.bytes, 0)
  const firstLoadBytes = runtimeAssets.filter((asset) => asset.firstLoad === true).reduce((sum, asset) => sum + asset.bytes, 0)
  const staticTriangles = runtimeAssets.reduce((sum, asset) => sum + asset.triangles, 0)
  const staticDrawCalls = runtimeAssets.reduce((sum, asset) => sum + asset.drawCallRefs, 0)
  report.totals = { allRuntimeBytes, firstLoadBytes, staticTriangles, staticDrawCalls }
  pushCheck(report, 'budget.first_load_bytes', firstLoadBytes <= config.budgets.firstLoadBytes, { firstLoadBytes, hard: config.budgets.firstLoadBytes })
  pushCheck(report, 'budget.all_runtime_bytes', allRuntimeBytes <= config.budgets.allRuntimeBytes, { allRuntimeBytes, hard: config.budgets.allRuntimeBytes })
  pushCheck(report, 'budget.static_triangles', staticTriangles <= config.budgets.staticAssetTrianglesHard, { staticTriangles, hard: config.budgets.staticAssetTrianglesHard })
  pushCheck(report, 'budget.static_draw_calls', staticDrawCalls <= config.budgets.staticAssetDrawCallsHard, { staticDrawCalls, hard: config.budgets.staticAssetDrawCallsHard })

  const agentPath = runtimeAssetPath(assetRoot, 'agent_base', overridePaths)
  try {
    report.clone24 = await auditAgentClones(agentPath, config)
    for (const failure of report.clone24.failures) report.failures.push(`clone24.${failure}`)
  } catch (error) {
    report.failures.push(`clone24 audit failed: ${error.message}`)
  }

  report.ok = report.failures.length === 0
  return report
}

function manifestPolicy(manifest) {
  return manifest.runtimePolicy ?? manifest.runtime_policy ?? manifest.previewPolicy ?? manifest
}

function firstDefined(object, keys) {
  for (const key of keys) {
    if (object?.[key] !== undefined) return object[key]
  }
  return undefined
}

export async function auditFullCampusCandidate({
  projectRoot,
  campusRunRoot,
  agentRunRoot,
  configPath,
  release = false,
}) {
  const config = await readJson(configPath)
  const report = {
    schemaVersion: 1,
    ok: false,
    mode: release ? 'release' : 'full-campus-preview',
    campusRunRoot,
    agentRunRoot,
    checks: [],
    failures: [],
    warnings: [],
    assets: {},
    categories: {},
    totals: {},
    clone24: null,
    layout: null,
  }
  const campusManifestPath = path.join(campusRunRoot, 'manifest.json')
  const campusInventoryPath = path.join(campusRunRoot, '3d-asset-manifest.json')
  const agentManifestPath = path.join(agentRunRoot, 'manifest.json')
  let campusSemanticManifest = { assets: [] }
  try {
    campusSemanticManifest = await readJson(campusManifestPath)
  } catch (error) {
    report.failures.push(`campus semantic manifest unreadable: ${error.message}`)
  }
  const campusSemanticEntries = new Map((campusSemanticManifest.assets ?? []).map((entry) => [entry.id, entry]))
  const campusInventory = await verifyInventory(projectRoot, campusRunRoot, campusInventoryPath, report.failures)
  const agentInventory = await verifyInventory(projectRoot, agentRunRoot, agentManifestPath, report.failures)
  const expected = config.candidateAssets
  const runtimePaths = {
    campus_environment: path.join(campusRunRoot, 'optimized/campus_environment.glb'),
    workstation_furniture_kit: path.join(campusRunRoot, 'optimized/workstation_furniture_kit.glb'),
    department_hero_props: path.join(campusRunRoot, 'optimized/department_hero_props.glb'),
    agent_base: path.join(agentRunRoot, 'optimized/agent_base.glb'),
  }

  for (const [id, assetConfig] of Object.entries(expected)) {
    const filePath = runtimePaths[id]
    report.categories[id] = assetConfig.category
    const inventory = id === 'agent_base' ? agentInventory : campusInventory
    const entry = inventory.entries.get(path.resolve(filePath))
    const semanticEntry = id === 'agent_base' ? null : campusSemanticEntries.get(id)
    if (!entry) {
      report.failures.push(`candidate manifest does not cover optimized asset: ${id}`)
      continue
    }
    if (id !== 'agent_base') {
      const declaredCategory = semanticEntry?.category ?? entry.category ?? entry.metadata?.category
      if (declaredCategory !== assetConfig.category) {
        report.failures.push(`candidate manifest category mismatch: ${id} expected ${assetConfig.category}, found ${declaredCategory ?? 'missing'}`)
      }
      if (!semanticEntry?.runtime || semanticEntry.runtime.sha256 !== entry.actualSha || semanticEntry.runtime.bytes !== entry.actualBytes) {
        report.failures.push(`candidate semantic runtime SHA/bytes mismatch: ${id}`)
      }
    }
    try {
      const runtime = await inspectGlb(filePath)
      runtime.firstLoad = true
      runtime.renderedTriangles = semanticEntry?.optimized?.renderedTriangles ?? runtime.triangles
      runtime.packageDrawCalls = semanticEntry?.optimized?.drawCalls ?? runtime.drawCallRefs
      report.assets[id] = runtime
      if (runtime.validator.errors > 0) report.failures.push(`candidate GLB validator errors: ${id} (${runtime.validator.errors})`)
      if (runtime.validator.warnings > 0) report.warnings.push(`candidate GLB validator warnings: ${id} (${runtime.validator.warnings})`)
      for (const requiredNode of assetConfig.requiredNodes ?? []) {
        if (!runtime.nodeNames.includes(requiredNode)) report.failures.push(`candidate node missing: ${id}/${requiredNode}`)
      }
      for (const alternatives of assetConfig.requiredNodeAlternatives ?? []) {
        if (!alternatives.some((name) => runtime.nodeNames.includes(name))) {
          report.failures.push(`candidate node alternatives missing: ${id}/${alternatives.join('|')}`)
        }
      }
      if (assetConfig.requiredAnimations) {
        const names = new Set(runtime.animationNames)
        if (names.size !== assetConfig.requiredAnimations.length || assetConfig.requiredAnimations.some((name) => !names.has(name))) {
          report.failures.push(`candidate animation set mismatch: ${id}`)
        }
      }
      for (const [field, limit] of [
        ['bytes', assetConfig.maxBytes],
        ['triangles', assetConfig.maxTriangles],
        ['drawCallRefs', assetConfig.maxDrawCalls],
        ['materials', assetConfig.maxMaterials],
        ['maxBones', assetConfig.maxBones],
      ]) {
        if (limit !== undefined && runtime[field] > limit) report.failures.push(`candidate budget exceeded: ${id}/${field} ${runtime[field]} > ${limit}`)
      }
      if (assetConfig.minTriangles !== undefined && runtime.triangles < assetConfig.minTriangles) {
        report.failures.push(`candidate budget below floor: ${id}/triangles ${runtime.triangles} < ${assetConfig.minTriangles}`)
      }
    } catch (error) {
      report.failures.push(`candidate GLB audit failed: ${id} (${error.message})`)
    }
  }

  const categorySet = new Set(Object.values(report.categories))
  pushCheck(report, 'candidate.category_coverage', EXPECTED_CATEGORIES.every((category) => categorySet.has(category)), {
    expected: EXPECTED_CATEGORIES,
    actual: [...categorySet],
  })
  const screenPattern = new RegExp(config.screenNodePattern, 'i')
  const screenNodes = Object.entries(report.assets).flatMap(([id, asset]) => (
    asset.nodeNames.filter((name) => screenPattern.test(name)).map((name) => `${id}/${name}`)
  ))
  pushCheck(report, 'candidate.screen_semantics', screenNodes.length >= config.minimumScreenNodes, {
    minimum: config.minimumScreenNodes,
    count: screenNodes.length,
    sample: screenNodes.slice(0, 30),
  })

  const policy = manifestPolicy(campusSemanticManifest)
  const snakePolicy = campusSemanticManifest.runtime_policy ?? {}
  const prototypeOnlyAssets = (campusSemanticManifest.assets ?? [])
    .filter((entry) => entry.prototypeOnly === true)
    .map((entry) => entry.id)
  const layout = {
    layoutSlots: firstDefined(policy, ['layoutSlots', 'workstationLayoutSlots'])
      ?? firstDefined(snakePolicy, ['workstation_layout_slots']),
    visibleWorkstationInstances: firstDefined(policy, [
      'visibleWorkstationInstances',
      'visibleWorkstations',
      'workstationVisibleInstancesCreatedInR3F',
    ]) ?? firstDefined(snakePolicy, ['workstation_visible_instances_created_in_r3f']),
    ceoVisibleWorkstations: firstDefined(policy, ['ceoVisibleWorkstations', 'ceoWorkstations', 'ceoVisibleInstances'])
      ?? firstDefined(snakePolicy, ['ceo_visible_instances']),
    reservedWorkstationInstanceIds: firstDefined(policy, ['reservedWorkstationInstanceIds', 'reservedInstanceIds'])
      ?? firstDefined(snakePolicy, ['reserved_workstation_instance_ids']),
    productionPromotionRequired: firstDefined(policy, ['productionPromotionRequired'])
      ?? firstDefined(snakePolicy, ['production_promotion_required']),
    prototypeOnlyAssets,
  }
  report.layout = layout
  pushCheck(report, 'candidate.layout_slots', layout.layoutSlots === 60, layout)
  pushCheck(report, 'candidate.visible_workstations', layout.visibleWorkstationInstances === 55, layout)
  pushCheck(report, 'candidate.ceo_single_desk', layout.ceoVisibleWorkstations === 1, layout)
  pushCheck(
    report,
    'candidate.reserved_ceo_instance_ids',
    JSON.stringify(layout.reservedWorkstationInstanceIds) === JSON.stringify([1, 2, 3, 4, 5]),
    layout,
  )
  if (layout.productionPromotionRequired !== true) {
    report.failures.push('candidate manifest must declare productionPromotionRequired=true while staging is isolated')
  }
  if (release && (layout.productionPromotionRequired === true || layout.prototypeOnlyAssets.length > 0)) {
    report.failures.push('candidate is explicitly staging/prototype and cannot pass release mode')
  } else if (layout.prototypeOnlyAssets.length > 0) {
    report.warnings.push(`staging prototype assets remain: ${layout.prototypeOnlyAssets.join(', ')}; production promotion is blocked`)
  }

  const runtimeAssets = Object.values(report.assets)
  const allRuntimeBytes = runtimeAssets.reduce((sum, asset) => sum + asset.bytes, 0)
  const staticTriangles = runtimeAssets.reduce((sum, asset) => sum + (asset.renderedTriangles ?? asset.triangles), 0)
  const staticDrawCalls = runtimeAssets.reduce((sum, asset) => sum + (asset.packageDrawCalls ?? asset.drawCallRefs), 0)
  report.totals = { allRuntimeBytes, firstLoadBytes: allRuntimeBytes, staticTriangles, staticDrawCalls }
  pushCheck(report, 'candidate.first_load_bytes', allRuntimeBytes <= config.budgets.firstLoadBytes, { allRuntimeBytes, hard: config.budgets.firstLoadBytes })
  pushCheck(report, 'candidate.all_runtime_bytes', allRuntimeBytes <= config.budgets.allRuntimeBytes, { allRuntimeBytes, hard: config.budgets.allRuntimeBytes })
  pushCheck(report, 'candidate.static_triangles', staticTriangles <= config.budgets.staticAssetTrianglesHard, { staticTriangles, hard: config.budgets.staticAssetTrianglesHard })
  pushCheck(report, 'candidate.static_draw_calls', staticDrawCalls <= config.budgets.staticAssetDrawCallsHard, { staticDrawCalls, hard: config.budgets.staticAssetDrawCallsHard })

  try {
    report.clone24 = await auditAgentClones(runtimePaths.agent_base, config)
    for (const failure of report.clone24.failures) report.failures.push(`candidate.clone24.${failure}`)
  } catch (error) {
    report.failures.push(`candidate clone24 audit failed: ${error.message}`)
  }
  report.ok = report.failures.length === 0
  return report
}

export async function auditAgentClones(filePath, config) {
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
  const contents = await readFile(filePath)
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const gltf = await new Promise((resolve, reject) => {
    const arrayBuffer = contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength)
    loader.parse(arrayBuffer, `${path.dirname(filePath)}/`, resolve, reject)
  })
  const sourceRoot = gltf.scene.getObjectByName('ROOT_AGENT_VISUAL')
  const walk = gltf.animations.find((clip) => clip.name === 'Walk')
  const failures = []
  if (!sourceRoot) failures.push('semantic_root_missing')
  if (!walk) failures.push('walk_clip_missing')
  if (!sourceRoot || !walk) return { ok: false, failures }

  let sourceSkinnedMeshes = 0
  sourceRoot.traverse((node) => {
    if (node.isSkinnedMesh) sourceSkinnedMeshes += 1
  })
  if (sourceSkinnedMeshes === 0) {
    return {
      ok: false,
      failures: ['source_has_no_skinned_mesh'],
      clones: 24,
      uniqueSkeletons: 0,
      distinctWalkPoseSignatures: 0,
      drawCallsPerAgent: 0,
      drawCallsAt24: 0,
      trianglesPerAgent: 0,
      trianglesAt24: 0,
      materialsPerAgent: 0,
      maxBones: 0,
    }
  }

  const clones = Array.from({ length: 24 }, () => SkeletonUtils.clone(sourceRoot))
  const skeletons = []
  const signatures = []
  let drawCallsPerAgent = 0
  let trianglesPerAgent = 0
  let materialsPerAgent = 0
  let maxBones = 0
  clones.forEach((clone, index) => {
    const materials = new Set()
    let cloneSkeleton = null
    clone.traverse((node) => {
      if (!node.isSkinnedMesh) return
      cloneSkeleton = node.skeleton
      const groups = node.geometry.groups.length || 1
      if (index === 0) {
        drawCallsPerAgent += groups
        const positionCount = node.geometry.getAttribute('position')?.count ?? 0
        trianglesPerAgent += node.geometry.index ? node.geometry.index.count / 3 : positionCount / 3
        const nodeMaterials = Array.isArray(node.material) ? node.material : [node.material]
        nodeMaterials.filter(Boolean).forEach((material) => materials.add(material))
        maxBones = Math.max(maxBones, node.skeleton.bones.length)
      }
    })
    if (!cloneSkeleton) failures.push(`clone_${index}_has_no_skinned_mesh`)
    else skeletons.push(cloneSkeleton)
    if (index === 0) materialsPerAgent = materials.size
    const mixer = new THREE.AnimationMixer(clone)
    mixer.clipAction(walk).play()
    mixer.setTime(walk.duration * (index / 24))
    clone.updateMatrixWorld(true)
    const signatureBone = [
      'upper_arm.L',
      'upper_armL',
      'upper_arm_L',
      'thigh.L',
      'thighL',
      'thigh_L',
    ].map((name) => clone.getObjectByName(name)).find(Boolean) ?? cloneSkeleton?.bones?.[0]
    signatures.push(signatureBone ? signatureBone.quaternion.toArray().map((value) => value.toFixed(5)).join(',') : 'missing')
    mixer.stopAllAction()
    mixer.uncacheRoot(clone)
  })
  if (new Set(skeletons).size !== 24) failures.push('skeleton_instances_are_shared')
  if (new Set(signatures).size < 2) failures.push('independent_mixers_did_not_sample_distinct_walk_poses')
  if (drawCallsPerAgent > 2) failures.push(`draw_calls_per_agent_${drawCallsPerAgent}_gt_2`)
  if (drawCallsPerAgent * 24 > config.budgets.agentDrawCallsAt24Hard) failures.push('draw_calls_at_24_exceed_hard_limit')
  if (trianglesPerAgent < 8000 || trianglesPerAgent > 12000) failures.push(`triangles_per_agent_${trianglesPerAgent}_outside_8000_12000`)
  if (trianglesPerAgent * 24 > config.budgets.agentTrianglesAt24Hard) failures.push('triangles_at_24_exceed_hard_limit')
  if (materialsPerAgent > 2) failures.push(`materials_per_agent_${materialsPerAgent}_gt_2`)
  if (maxBones > 32) failures.push(`bones_${maxBones}_gt_32`)

  return {
    ok: failures.length === 0,
    failures,
    clones: 24,
    uniqueSkeletons: new Set(skeletons).size,
    distinctWalkPoseSignatures: new Set(signatures).size,
    drawCallsPerAgent,
    drawCallsAt24: drawCallsPerAgent * 24,
    trianglesPerAgent,
    trianglesAt24: trianglesPerAgent * 24,
    materialsPerAgent,
    maxBones,
  }
}
