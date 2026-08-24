#!/usr/bin/env node

import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isInside, parseArgs, toPosixPath } from '../../qa/lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../../..')
const args = parseArgs(process.argv.slice(2))
const runRoot = path.resolve(projectRoot, String(args.root ?? 'staging/campus-v51/runs/20260819T060000Z'))
const outputPath = path.resolve(runRoot, String(args.output ?? 'manifest.json'))
const reportPath = path.resolve(runRoot, String(args.report ?? 'reports/asset-contract.json'))

for (const candidate of [runRoot, outputPath, reportPath]) {
  if (!isInside(projectRoot, candidate)) throw new Error(`Path leaves project root: ${candidate}`)
}

const sourceBlend = 'blender/proma_campus_reference_v51_agent_base_candidate.blend'
const expectedBlendSha256 = '94f3bef5aeb2af6f4ea1e4f77991f4abfaf8329c941b633bfad8fb7c4579a2c0'
const assetSpecs = [
  {
    id: 'campus_environment',
    category: 'environment',
    file: 'campus_environment.glb',
    root: 'ROOT_CAMPUS_ENVIRONMENT',
    requiredNodes: [
      'ROOT_INSTANCE_CAMPUS_SHELL',
      'ROOT_STATIC_INTERIOR_LOD0',
      'ROOT_ROAD_LOOP_V1',
      'ROOT_OUTER_GREEN_V1',
      'ROOT_TREE_REFINEMENT_V5',
      'ROOT_OFFICE_DISTRICT_V3',
      'ROOT_BUILDING_ACCESS_PATHS_V4',
    ],
  },
  {
    id: 'workstation_furniture_kit',
    category: 'furniture',
    file: 'workstation_furniture_kit.glb',
    root: 'ROOT_WORKSTATION_FURNITURE_KIT',
    requiredNodes: [
      'ROOT_WORKSTATION_STANDARD',
      'ROOT_WORKSTATION_STANDARD_LOD1',
      'ROOT_WORKSTATION_STANDARD_LOD2',
      'ROOT_WORKSTATION_PORTRAIT_SAMPLE_V6',
      'ROOT_WORKSTATION_STANDARD_STANDBY_V8',
      'ROOT_WORKSTATION_CEO',
      'ANCHOR_SEAT_ROOT',
      'ANCHOR_SCREEN_LOOK',
      'ANCHOR_KEYBOARD_L',
      'ANCHOR_KEYBOARD_R',
      'ANCHOR_STAND_L',
      'ANCHOR_STAND_R',
      'ANCHOR_APPROACH',
      'ANCHOR_CAMERA_FOCUS',
    ],
  },
  {
    id: 'department_hero_props',
    category: 'screens',
    file: 'department_hero_props.glb',
    root: 'ROOT_DEPARTMENT_HERO_PROPS',
    requiredNodes: [
      'ROOT_FURNITURE_SITUATION',
      'ROOT_FURNITURE_PORTRAIT',
      'ROOT_FURNITURE_INSTITUTION',
      'ROOT_FURNITURE_KREPORT',
      'ROOT_FURNITURE_QA',
      'ROOT_FURNITURE_OPERATIONS',
      'ROOT_UI_RUN_CONTROL_V45',
      'ROOT_UI_CEO_DECISION_V46',
      'ROOT_PROMA_DISPATCH_HUB_V47',
      'ROOT_EVIDENCE_CABINET',
      'SITUATION_V9_WORLD_MONITOR_SCREEN_BODY',
      'PORTRAIT_RELATION_NETWORK_SCREEN_BODY',
      'IR40_RESEARCH_TABLE_TOP',
      'KREPORT_EVIDENCE_TABLE_DESK_TOP',
      'IR40_SCREEN_BODY',
      'KRP41_SCREEN_BODY',
      'EQA42_SCREEN_BODY',
      'OP43_SCREEN_BODY',
      'RC45_SCREEN_BODY',
      'CD46_SCREEN_BODY',
      'SITUATION_V9_WORLD_MONITOR_SCREEN_FACE',
      'PORTRAIT_RELATION_NETWORK_SCREEN_FACE',
      'IR40_SCREEN_FACE',
      'KRP41_SCREEN_FACE',
      'EQA42_SCREEN_FACE',
      'OP43_SCREEN_FACE',
      'RC45_SCREEN_FACE',
      'CD46_SCREEN_FACE',
      'QA_DUAL_SCREEN_VERIFY_MONITOR_01_SCREEN_FACE',
      'QA_DUAL_SCREEN_VERIFY_MONITOR_02_SCREEN_FACE',
    ],
  },
]

const bannedExact = new Set([
  'ROOT_UI_PORTRAIT_NETWORK_V39',
  'ROOT_UI_WORLDMONITOR_LIVE_V38',
  'CD46_DESK_SCREEN_OVERLAY',
  'HIT_PD47_HUB',
  'HIT_PD47_SECTOR_QUEUE',
  'HIT_PD47_SECTOR_ROUTING',
  'HIT_PD47_SECTOR_AGENTS',
  'LOD0_GEO_LANDSCAPE_V3_TRUNKS',
  'LOD0_GEO_LANDSCAPE_V3_CANOPIES_SHRUBS',
])

const physicalPrefixAllowlist = new Map([
  ['IR40_', /^(IR40_REFERENCE_|IR40_RESEARCH_|IR40_SCREEN_(BODY|FACE)$)/],
  ['KRP41_', /^KRP41_SCREEN_(BODY|FACE)$/],
  ['EQA42_', /^EQA42_SCREEN_(BODY|FACE|SUPPORT_L|SUPPORT_R)$/],
  ['OP43_', /^OP43_SCREEN_(BODY|FACE)$/],
  ['RC45_', /^RC45_SCREEN_(BODY|FACE)$/],
  ['CD46_', /^(CD46_DECISION_SCULPTURE|CD46_PLANT_|CD46_SCREEN_(BODY|FACE|MOUNT_)|CD46_SIDEBOARD_)/],
])

const sourceBlendBuffer = await readFile(path.join(projectRoot, sourceBlend))
const sourceBlendSha256 = sha256(sourceBlendBuffer)
const failures = []
const warnings = []
if (sourceBlendSha256 !== expectedBlendSha256) {
  failures.push(`source Blend hash mismatch: ${sourceBlendSha256}`)
}

const assets = []
for (const spec of assetSpecs) {
  const profiles = {}
  for (const profile of ['source', 'optimized']) {
    const relativePath = `${profile}/${spec.file}`
    const absolutePath = path.join(runRoot, relativePath)
    const buffer = await readFile(absolutePath)
    const document = parseGlb(buffer, relativePath)
    const metrics = inspectDocument(document, buffer)
    profiles[profile] = {
      path: relativePath,
      sha256: sha256(buffer),
      bytes: buffer.byteLength,
      ...metrics,
    }

    const names = new Set(document.nodes?.map((node) => node.name ?? '') ?? [])
    const sceneRootIndices = document.scenes?.[document.scene ?? 0]?.nodes ?? []
    const sceneRoots = sceneRootIndices.map((index) => document.nodes?.[index]?.name ?? '')
    const semanticRootIndices = sceneRootIndices.filter((index) => document.nodes?.[index]?.name === spec.root)
    if (semanticRootIndices.length !== 1) {
      failures.push(`${spec.id}/${profile}: expected one scene root named ${spec.root}, got ${sceneRoots.join(', ')}`)
    }
    const unexpectedRoots = sceneRootIndices.filter((index) => {
      const node = document.nodes?.[index]
      if (node?.name === spec.root) return false
      return !node?.extensions?.EXT_mesh_gpu_instancing
    })
    if (unexpectedRoots.length > 0) {
      failures.push(`${spec.id}/${profile}: unexpected extra scene roots ${unexpectedRoots.map((index) => document.nodes?.[index]?.name ?? `<node:${index}>`).join(', ')}`)
    }
    if (spec.id === 'workstation_furniture_kit') {
      const hoistedPrototypeMeshes = sceneRootIndices.filter((index) => (
        document.nodes?.[index]?.name !== spec.root
        && document.nodes?.[index]?.mesh !== undefined
      ))
      if (hoistedPrototypeMeshes.length > 0) {
        failures.push(`${spec.id}/${profile}: prototype meshes were hoisted outside ${spec.root}: ${hoistedPrototypeMeshes.map((index) => document.nodes?.[index]?.name ?? `<node:${index}>`).join(', ')}`)
      }
    }
    for (const required of spec.requiredNodes) {
      if (!names.has(required)) failures.push(`${spec.id}/${profile}: missing ${required}`)
    }
    if ((document.animations?.length ?? 0) !== 0) failures.push(`${spec.id}/${profile}: animations were exported`)
    if ((document.skins?.length ?? 0) !== 0) failures.push(`${spec.id}/${profile}: skins were exported`)
    if ((document.cameras?.length ?? 0) !== 0) failures.push(`${spec.id}/${profile}: cameras were exported`)
    if ((document.extensions?.KHR_lights_punctual?.lights?.length ?? 0) !== 0) {
      failures.push(`${spec.id}/${profile}: lights were exported`)
    }

    for (const name of names) {
      if (
        name.startsWith('AGENT_') ||
        name.startsWith('RIG_AGENT') ||
        name.startsWith('GEO_AGENT_BASE') ||
        name.startsWith('CHARACTER_VISUAL') ||
        name.startsWith('ROOT_AGENT')
      ) {
        failures.push(`${spec.id}/${profile}: agent node leaked into static asset: ${name}`)
      }
      if (name.includes('AUTHORING_UI_ROOT') || name.startsWith('PN39_') || name.startsWith('WM38_')) {
        failures.push(`${spec.id}/${profile}: dynamic screen authoring leaked: ${name}`)
      }
      if (bannedExact.has(name)) failures.push(`${spec.id}/${profile}: excluded node leaked: ${name}`)
      if (spec.id === 'department_hero_props') {
        for (const [prefix, allowlist] of physicalPrefixAllowlist) {
          if (name.startsWith(prefix) && !allowlist.test(name)) {
            failures.push(`${spec.id}/${profile}: non-physical ${prefix} authoring node leaked: ${name}`)
          }
        }
      }
    }

    const rootNode = document.nodes?.find((node) => node.name === spec.root)
    if (rootNode?.extras?.static !== true) failures.push(`${spec.id}/${profile}: static root contract missing`)
    if (rootNode?.extras?.dynamic_screen_authoring_excluded !== true) {
      failures.push(`${spec.id}/${profile}: screen-authoring exclusion contract missing`)
    }
    if (spec.id === 'department_hero_props') {
      if (rootNode?.extras?.evidence_cabinet_instances !== 1) {
        failures.push(`${spec.id}/${profile}: expected one realized evidence cabinet`)
      }
      if (rootNode?.extras?.realized_evidence_cabinet_meshes !== 9) {
        failures.push(`${spec.id}/${profile}: expected nine realized evidence cabinet meshes`)
      }
      const cabinetNode = document.nodes?.find((node) => node.name === 'ROOT_EVIDENCE_CABINET')
      const translation = cabinetNode?.translation ?? [0, 0, 0]
      const expectedTranslation = [6.3, 0, 6]
      if (translation.length !== 3 || translation.some((value, index) => Math.abs(value - expectedTranslation[index]) > 0.001)) {
        failures.push(`${spec.id}/${profile}: evidence cabinet translation expected ${expectedTranslation}, got ${translation}`)
      }
      if (cabinetNode?.extras?.realized_collection_instance !== 'ROOT_INSTANCE_HERO_PROPS_CURRENT') {
        failures.push(`${spec.id}/${profile}: evidence cabinet collection-instance provenance missing`)
      }
    }
    if (spec.id === 'campus_environment') {
      for (const [key, minimum] of [
        ['tree_instances', 18],
        ['streetlight_instances', 10],
        ['realized_tree_meshes', 18],
        ['realized_streetlight_meshes', 10],
      ]) {
        if (Number(rootNode?.extras?.[key] ?? 0) < minimum) {
          failures.push(`${spec.id}/${profile}: root extras ${key} expected >=${minimum}, got ${rootNode?.extras?.[key]}`)
        }
      }
    }
    if (spec.id === 'workstation_furniture_kit') {
      for (const [key, expected] of [
        ['layout_slot_count', 60],
        ['runtime_visible_instance_count', 55],
        ['ceo_visible_instance_count', 1],
        ['ceo_reserved_empty_slots', 5],
      ]) {
        if (rootNode?.extras?.[key] !== expected) {
          failures.push(`${spec.id}/${profile}: root extras ${key} expected ${expected}, got ${rootNode?.extras?.[key]}`)
        }
      }
    }
  }

  if (profiles.optimized.bytes >= profiles.source.bytes) {
    warnings.push(`${spec.id}: optimized asset is not smaller than source`)
  }
  if (
    spec.id === 'campus_environment' &&
    profiles.optimized.gpuInstanceGroups === 0 &&
    profiles.optimized.reusedMeshReferences === 0
  ) {
    failures.push('campus_environment/optimized: repeated environment meshes lost all instancing semantics')
  }

  assets.push({
    id: spec.id,
    category: spec.category,
    semanticRoot: spec.root,
    static: true,
    prototypeOnly: spec.id === 'workstation_furniture_kit',
    uri: `/preview-staging/${toPosixPath(path.relative(path.join(projectRoot, 'staging'), path.join(runRoot, 'optimized', spec.file)))}`,
    source_file: toPosixPath(path.relative(projectRoot, path.join(runRoot, 'source', spec.file))),
    sha256: profiles.source.sha256,
    bytes: profiles.source.bytes,
    runtime: {
      profile: 'optimized',
      file: toPosixPath(path.relative(projectRoot, path.join(runRoot, 'optimized', spec.file))),
      uri: `/preview-staging/${toPosixPath(path.relative(path.join(projectRoot, 'staging'), path.join(runRoot, 'optimized', spec.file)))}`,
      sha256: profiles.optimized.sha256,
      bytes: profiles.optimized.bytes,
    },
    source: profiles.source,
    optimized: profiles.optimized,
  })
}

const totalSourceBytes = assets.reduce((sum, asset) => sum + asset.source.bytes, 0)
const totalOptimizedBytes = assets.reduce((sum, asset) => sum + asset.optimized.bytes, 0)
const report = {
  ok: failures.length === 0,
  assetVersion: 'campus-static-v51',
  sourceBlend: {
    path: sourceBlend,
    bytes: sourceBlendBuffer.byteLength,
    sha256: sourceBlendSha256,
  },
  coordinateSystem: {
    source: 'metres, Blender Z-up, authored forward -Y',
    gltf: 'metres, Y-up',
  },
  productionPublicModified: false,
  assets,
  totals: {
    sourceBytes: totalSourceBytes,
    optimizedBytes: totalOptimizedBytes,
    optimizedRenderedTriangles: assets.reduce((sum, asset) => sum + asset.optimized.renderedTriangles, 0),
    optimizedUniqueTriangles: assets.reduce((sum, asset) => sum + asset.optimized.uniqueTriangles, 0),
    optimizedDrawCalls: assets.reduce((sum, asset) => sum + asset.optimized.drawCalls, 0),
  },
  failures,
  warnings,
}

const manifest = {
  schemaVersion: 1,
  assetVersion: 'campus-static-v51',
  algorithm: 'sha256',
  sourceBlend: report.sourceBlend,
  coordinateSystem: report.coordinateSystem,
  layoutSlots: 60,
  visibleWorkstationInstances: 55,
  ceoVisibleWorkstations: 1,
  reservedWorkstationInstanceIds: [1, 2, 3, 4, 5],
  productionPromotionRequired: true,
  runtime_policy: {
    prototype_only: false,
    staging_preview: true,
    production_promotion_required: true,
    workstation_layout_slots: 60,
    workstation_visible_instances_created_in_r3f: 55,
    ceo_visible_instances: 1,
    ceo_reserved_empty_slots: 5,
    reserved_workstation_instance_ids: [1, 2, 3, 4, 5],
    dynamic_screen_authoring_excluded: true,
  },
  runtimePolicy: {
    publicAssetsModified: false,
    productionPromotionRequired: true,
    staticAssetsHaveNoAnimation: true,
    workstationLayoutSlots: 60,
    workstationVisibleInstancesCreatedInR3F: 55,
    ceoVisibleInstances: 1,
    ceoReservedEmptySlots: 5,
    reservedWorkstationInstanceIds: [1, 2, 3, 4, 5],
    dynamicScreenContents: 'runtime textures/DOM; Blender authoring geometry excluded',
    agentAsset: '../../../agent-v51/runs/20260819T050000Z/optimized/agent_base.glb',
  },
  assets,
  totals: report.totals,
  validation: {
    contract: 'reports/asset-contract.json',
    blenderExport: 'reports/blender-export.json',
    reproducibility: 'reports/reproducibility.json',
    khronos: assetSpecs.flatMap((spec) => [
      `reports/source-${spec.id}-validator.md`,
      `reports/optimized-${spec.id}-validator.md`,
    ]),
  },
  knownBlockers: [
    'Approved buildings and static interior currently provide LOD0 geometry only; lower environment LOD meshes remain to be authored.',
    'Dynamic department screen textures are runtime work and are intentionally absent from this static bundle.',
    'The static package is at 131 draw-call references, but production still requires the 55 workstation placements to use R3F instancing/batching rather than ordinary cloned meshes.',
    'Promotion into public/assets/3d requires visual approval of the staging R3F preview.',
  ],
}

await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(JSON.stringify(report, null, 2))
if (!report.ok) process.exitCode = 1

function parseGlb(buffer, label) {
  if (buffer.length < 20 || buffer.toString('utf8', 0, 4) !== 'glTF') {
    throw new Error(`${label}: invalid GLB header`)
  }
  if (buffer.readUInt32LE(4) !== 2) throw new Error(`${label}: expected GLB 2`)
  if (buffer.readUInt32LE(8) !== buffer.length) throw new Error(`${label}: declared size mismatch`)
  const jsonLength = buffer.readUInt32LE(12)
  if (buffer.readUInt32LE(16) !== 0x4e4f534a) throw new Error(`${label}: first chunk is not JSON`)
  return JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8').replace(/[\u0000 ]+$/u, ''))
}

function inspectDocument(document, buffer) {
  const meshTriangles = (document.meshes ?? []).map((mesh) =>
    (mesh.primitives ?? []).reduce((sum, primitive) => sum + primitiveTriangles(document, primitive), 0),
  )
  const meshPrimitiveCounts = (document.meshes ?? []).map((mesh) => mesh.primitives?.length ?? 0)
  const meshReferences = new Map()
  let renderedTriangles = 0
  let drawCalls = 0
  let gpuInstanceGroups = 0
  let gpuInstances = 0

  for (const node of document.nodes ?? []) {
    if (node.mesh === undefined) continue
    const instanceCount = gpuInstanceCount(document, node)
    if (instanceCount > 1) {
      gpuInstanceGroups += 1
      gpuInstances += instanceCount
    }
    renderedTriangles += (meshTriangles[node.mesh] ?? 0) * instanceCount
    drawCalls += meshPrimitiveCounts[node.mesh] ?? 0
    meshReferences.set(node.mesh, (meshReferences.get(node.mesh) ?? 0) + instanceCount)
  }

  return {
    nodes: document.nodes?.length ?? 0,
    meshes: document.meshes?.length ?? 0,
    materials: document.materials?.length ?? 0,
    animations: document.animations?.length ?? 0,
    skins: document.skins?.length ?? 0,
    uniqueTriangles: meshTriangles.reduce((sum, value) => sum + value, 0),
    renderedTriangles,
    drawCalls,
    meshNodes: [...meshReferences.values()].reduce((sum, value) => sum + value, 0),
    reusedMeshReferences: [...meshReferences.values()].filter((value) => value > 1).reduce((sum, value) => sum + value, 0),
    gpuInstanceGroups,
    gpuInstances,
    extensionsUsed: document.extensionsUsed ?? [],
    binaryBytes: buffer.length,
  }
}

function primitiveTriangles(document, primitive) {
  if ((primitive.mode ?? 4) !== 4) return 0
  const accessorIndex = primitive.indices ?? primitive.attributes?.POSITION
  const count = accessorIndex === undefined ? 0 : (document.accessors?.[accessorIndex]?.count ?? 0)
  return Math.floor(count / 3)
}

function gpuInstanceCount(document, node) {
  const attributes = node.extensions?.EXT_mesh_gpu_instancing?.attributes
  if (!attributes) return 1
  const firstAccessor = Object.values(attributes)[0]
  return firstAccessor === undefined ? 1 : (document.accessors?.[firstAccessor]?.count ?? 1)
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}
