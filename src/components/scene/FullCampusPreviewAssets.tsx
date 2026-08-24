import { useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import { type ThreeEvent, useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import {
  FULL_CAMPUS_PREVIEW_SCREENS,
  type CampusPreviewScreenConfig,
} from '../../config/campusPreview'
import { workstations } from '../../config/workstations'
import type { WorkstationConfig } from '../../domain'
import { useSceneStore } from '../../state/sceneStore'
import {
  buildWorkstationBatch,
  requirePrototype,
  type WorkstationBatch,
} from './BlenderAssets'

const CAMPUS_ENVIRONMENT_ROOT = 'ROOT_CAMPUS_ENVIRONMENT'
const WORKSTATION_FURNITURE_ROOT = 'ROOT_WORKSTATION_FURNITURE_KIT'
const DEPARTMENT_HERO_PROPS_ROOT = 'ROOT_DEPARTMENT_HERO_PROPS'

type StagingManifest = {
  readonly schemaVersion: number
  readonly algorithm: string
  readonly assets: readonly {
    readonly path?: string
    readonly bytes?: number
    readonly sha256?: string
    readonly scope?: string
    readonly runtime?: {
      readonly path: string
      readonly bytes: number
      readonly sha256: string
      readonly profile?: string
    }
  }[]
}

function optimizedManifestPath(assetUrl: string) {
  const marker = '/optimized/'
  const markerIndex = assetUrl.lastIndexOf(marker)
  if (markerIndex < 0) throw new Error(`Preview asset is not under an optimized/ directory: ${assetUrl}`)
  return `optimized/${assetUrl.slice(markerIndex + marker.length)}`
}

/** Suspends on the SHA inventory before allowing its GLB child to start loading. */
export function FullCampusManifestAssetGate({
  manifestUrl,
  assetUrl,
  children,
}: {
  manifestUrl: string
  assetUrl: string
  children: React.ReactNode
}) {
  const loaded = useLoader(THREE.FileLoader, manifestUrl, (loader) => loader.setResponseType('json')) as unknown
  const manifest = useMemo(() => (
    typeof loaded === 'string' ? JSON.parse(loaded) : loaded
  ) as StagingManifest, [loaded])
  const expectedPath = optimizedManifestPath(assetUrl)
  if (manifest.schemaVersion !== 1 || manifest.algorithm !== 'sha256' || !Array.isArray(manifest.assets)) {
    throw new Error(`Preview manifest is invalid: ${manifestUrl}`)
  }
  const entry = manifest.assets.find((candidate) => (
    candidate.path === expectedPath || candidate.runtime?.path === expectedPath
  ))
  const bytes = entry?.runtime?.path === expectedPath ? entry.runtime.bytes : entry?.bytes
  const sha256 = entry?.runtime?.path === expectedPath ? entry.runtime.sha256 : entry?.sha256
  const authorizedScope = entry?.scope === '3d' || entry?.runtime?.profile === 'optimized'
  if (!entry || !authorizedScope || !bytes || bytes <= 0 || !sha256 || !/^[a-f0-9]{64}$/i.test(sha256)) {
    throw new Error(`Preview manifest does not authorize ${expectedPath}`)
  }
  return children
}

const STANDARD_PROTOTYPE_NAMES = [
  'ROOT_WORKSTATION_STANDARD',
  'ROOT_WORKSTATION_STANDARD_V51',
] as const
const STANDBY_PROTOTYPE_NAMES = [
  'ROOT_WORKSTATION_STANDARD_STANDBY_V8',
  'ROOT_WORKSTATION_STANDBY',
  'ROOT_WORKSTATION_IDLE',
] as const
const CEO_PROTOTYPE_NAMES = [
  'ROOT_WORKSTATION_CEO_REFINED_V7',
  'ROOT_WORKSTATION_CEO',
  'ROOT_CEO_WORKSTATION',
] as const

function cloneStaticObject(
  source: THREE.Object3D,
  options: { night?: boolean; enhanceStreetlights?: boolean } = {},
) {
  const clone = source.clone(true)
  const materialClones = new Map<THREE.Material, THREE.Material>()
  clone.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    // Static campus AO is authored in Blender. Only the four repeated tree
    // batches enter the shadow pass; the rest stays receive-only so the full
    // overview remains below the 150-call and 500k-triangle runtime gates.
    const geometryName = node.geometry?.name ?? ''
    node.castShadow = node.name.includes('TREE') || geometryName.includes('TREE')
    node.receiveShadow = true
    const isStreetlightGlow = options.enhanceStreetlights
      && (node.name.includes('LIGHT_GLOW') || geometryName.includes('LIGHT_GLOW'))
    const removeTransmissionPass = (sourceMaterial: THREE.Material) => {
      if (isStreetlightGlow && sourceMaterial instanceof THREE.MeshStandardMaterial) {
        const material = sourceMaterial.clone()
        material.color.set(options.night ? '#ffe1a0' : '#d7b979')
        material.emissive.set(options.night ? '#ffbf4f' : '#8b682f')
        material.emissiveIntensity = options.night ? 4.2 : 0.28
        material.toneMapped = !options.night
        material.depthTest = !options.night
        material.depthWrite = !options.night
        if (options.night) node.renderOrder = 20
        material.name = `${sourceMaterial.name}_PREVIEW_STREETLIGHT_${options.night ? 'NIGHT' : 'DAY'}`
        materialClones.set(material, material)
        return material
      }
      if (!(sourceMaterial instanceof THREE.MeshPhysicalMaterial) || sourceMaterial.transmission <= 0) {
        return sourceMaterial
      }
      const existing = materialClones.get(sourceMaterial)
      if (existing) return existing
      const material = sourceMaterial.clone()
      material.transmission = 0
      material.transparent = true
      material.opacity = Math.min(sourceMaterial.opacity, 0.32)
      material.depthWrite = false
      material.name = `${sourceMaterial.name}_PREVIEW_NO_TRANSMISSION`
      materialClones.set(sourceMaterial, material)
      return material
    }
    node.material = Array.isArray(node.material)
      ? node.material.map(removeTransmissionPass)
      : removeTransmissionPass(node.material)
  })
  clone.userData.previewOwnedMaterials = [...materialClones.values()]
  return clone
}

/**
 * glTF-Transform's EXT_mesh_gpu_instancing pass can hoist repeated meshes to
 * scene-root siblings of the authored semantic root. Validate the semantic
 * root, then clone the complete optimized scene so trees, streetlights,
 * repeated glass, shrubs and other GPU instance batches remain mounted.
 */
function cloneSemanticScene(
  scene: THREE.Object3D,
  rootName: string,
  options?: { night?: boolean; enhanceStreetlights?: boolean },
) {
  requirePrototype(scene, rootName)
  return cloneStaticObject(scene, options)
}

function disposePreviewOwnedMaterials(object: THREE.Object3D) {
  const materials = object.userData.previewOwnedMaterials as readonly THREE.Material[] | undefined
  materials?.forEach((material) => material.dispose())
}

/**
 * Blender glTF Y-up conversion maps authored `(x, y, z)` to `(x, z, -y)`.
 * Proma's audited runtime coordinates intentionally use `(x, z, y)`, so a
 * direct GLB mount mirrors the campus front/back and moves the CEO glass room
 * into the institution row. Reflect the static Blender world once at its
 * semantic root; workstation prototypes keep their separate yaw adapter.
 */
function alignBlenderWorldToCampus(object: THREE.Object3D) {
  object.scale.z *= -1
  object.updateMatrix()
  object.updateMatrixWorld(true)
  object.userData.coordinateBasis = 'blender-xzy-to-proma-xzy'
  return object
}

function findFirstPrototype(scene: THREE.Object3D, names: readonly string[]) {
  for (const name of names) {
    const prototype = scene.getObjectByName(name)
    if (prototype) return prototype
  }
  return null
}

export function FullCampusEnvironmentAsset({ assetUrl, night }: { assetUrl: string; night: boolean }) {
  const gltf = useGLTF(assetUrl)
  const environment = useMemo(
    () => alignBlenderWorldToCampus(cloneSemanticScene(
      gltf.scene,
      CAMPUS_ENVIRONMENT_ROOT,
      { night, enhanceStreetlights: true },
    )),
    [gltf.scene, night],
  )
  useEffect(() => () => disposePreviewOwnedMaterials(environment), [environment])
  return <primitive object={environment} name="FULL_CAMPUS_ENVIRONMENT" />
}

export function FullCampusDepartmentPropsAsset({ assetUrl }: { assetUrl: string }) {
  const gltf = useGLTF(assetUrl)
  const props = useMemo(
    () => {
      const object = cloneSemanticScene(gltf.scene, DEPARTMENT_HERO_PROPS_ROOT)
      for (const screenFaceName of [
        'CD46_SCREEN_FACE',
        'SITUATION_V9_WORLD_MONITOR_SCREEN_FACE',
        'PORTRAIT_RELATION_NETWORK_SCREEN_FACE',
        'RC45_SCREEN_FACE',
        'OP43_SCREEN_FACE',
        'IR40_SCREEN_FACE',
        'KRP41_SCREEN_FACE',
        'EQA42_SCREEN_FACE',
      ]) {
        const staticFace = object.getObjectByName(screenFaceName)
        if (staticFace) staticFace.visible = false
      }
      for (const hiddenLodName of ['ROOT_PD47_LOD1', 'ROOT_PD47_LOD2']) {
        const hiddenLod = object.getObjectByName(hiddenLodName)
        if (hiddenLod) hiddenLod.visible = false
      }
      return alignBlenderWorldToCampus(object)
    },
    [gltf.scene],
  )
  useEffect(() => () => disposePreviewOwnedMaterials(props), [props])
  return <primitive object={props} name="FULL_CAMPUS_DEPARTMENT_HERO_PROPS" />
}

function workstationGroups() {
  const ceo: WorkstationConfig[] = []
  const standby: WorkstationConfig[] = []
  const standard: WorkstationConfig[] = []
  for (const workstation of workstations) {
    if (workstation.id === 'ceo-ws-01') ceo.push(workstation)
    else if (workstation.occupancy.state === 'idle') standby.push(workstation)
    else standard.push(workstation)
  }
  return { ceo, standby, standard }
}

const groupedWorkstations = workstationGroups()

function disposeOwnedMaterials(batch: WorkstationBatch) {
  batch.ownedMaterials.forEach((material) => material.dispose())
}

export function FullCampusWorkstationsAsset({ assetUrl, night }: { assetUrl: string; night: boolean }) {
  const gltf = useGLTF(assetUrl)
  const activateWorkstation = useSceneStore((state) => state.activateWorkstation)
  const kitRoot = useMemo(
    () => requirePrototype(gltf.scene, WORKSTATION_FURNITURE_ROOT),
    [gltf.scene],
  )
  const standardPrototype = useMemo(() => {
    const found = findFirstPrototype(kitRoot, STANDARD_PROTOTYPE_NAMES)
    if (!found) throw new Error(`Preview furniture kit is missing ${STANDARD_PROTOTYPE_NAMES.join(' or ')}`)
    return found
  }, [kitRoot])
  const standbyPrototype = useMemo(
    () => findFirstPrototype(kitRoot, STANDBY_PROTOTYPE_NAMES) ?? standardPrototype,
    [kitRoot, standardPrototype],
  )
  const ceoPrototype = useMemo(() => {
    const found = findFirstPrototype(kitRoot, CEO_PROTOTYPE_NAMES)
    if (!found) throw new Error(`Preview furniture kit is missing ${CEO_PROTOTYPE_NAMES.join(' or ')}`)
    return found
  }, [kitRoot])
  const standardBatch = useMemo(
    () => buildWorkstationBatch(standardPrototype, groupedWorkstations.standard, night, false),
    [night, standardPrototype],
  )
  const standbyBatch = useMemo(
    () => buildWorkstationBatch(standbyPrototype, groupedWorkstations.standby, night, false),
    [night, standbyPrototype],
  )
  const ceoBatch = useMemo(
    () => buildWorkstationBatch(ceoPrototype, groupedWorkstations.ceo, night, false),
    [ceoPrototype, night],
  )

  useEffect(() => () => {
    disposeOwnedMaterials(standardBatch)
    disposeOwnedMaterials(standbyBatch)
    disposeOwnedMaterials(ceoBatch)
  }, [ceoBatch, standardBatch, standbyBatch])

  const handleOpen = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    const workstationIds = event.object.userData.workstationIds as readonly string[] | undefined
    const workstationId = event.instanceId === undefined ? undefined : workstationIds?.[event.instanceId]
    const workstation = workstations.find((candidate) => candidate.id === workstationId)
    if (!workstation) return
    activateWorkstation(workstation.id)
  }

  const pointerProps = {
    onClick: handleOpen,
    onPointerEnter: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation()
      document.body.style.cursor = 'pointer'
    },
    onPointerLeave: () => { document.body.style.cursor = '' },
  }

  return (
    <group name="FULL_CAMPUS_WORKSTATIONS_55">
      <primitive object={standardBatch.object} {...pointerProps} />
      <primitive object={standbyBatch.object} {...pointerProps} />
      <primitive object={ceoBatch.object} {...pointerProps} />
    </group>
  )
}

function createScreenTexture(spec: CampusPreviewScreenConfig, night: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 320
  const context = canvas.getContext('2d')
  if (!context) throw new Error('CanvasTexture is unavailable for preview screens')
  context.fillStyle = night ? '#07141f' : '#102a38'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.strokeStyle = spec.accent
  context.lineWidth = 6
  context.strokeRect(12, 12, canvas.width - 24, canvas.height - 24)
  context.fillStyle = spec.accent
  context.fillRect(42, 58, 10, 160)
  context.fillStyle = '#eefaff'
  context.font = '700 38px system-ui, sans-serif'
  context.fillText(spec.title, 80, 98)
  context.fillStyle = '#9ab4c2'
  context.font = '500 22px system-ui, sans-serif'
  context.fillText(spec.subtitle, 80, 136)
  for (let index = 0; index < 5; index += 1) {
    const width = 225 + ((index * 83) % 260)
    context.fillStyle = index === 4 ? spec.accent : '#486270'
    context.fillRect(80, 174 + index * 23, width, 9)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

function PreviewScreen({ spec, night }: { spec: CampusPreviewScreenConfig; night: boolean }) {
  const texture = useMemo(() => createScreenTexture(spec, night), [night, spec])
  const focusWorkspace = useSceneStore((state) => state.focusWorkspace)
  const openModal = useSceneStore((state) => state.openModal)
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <mesh
      name={`DYNAMIC_SCREEN_${spec.id.toUpperCase()}`}
      position={spec.position as [number, number, number]}
      rotation={[0, spec.rotationY, 0]}
      userData={{ semanticId: spec.id, semanticType: 'dynamic-screen' }}
      onClick={(event) => {
        event.stopPropagation()
        focusWorkspace(spec.workspaceId)
        openModal(spec.modal, { source: 'screen', workspaceId: spec.workspaceId })
      }}
      onPointerEnter={(event) => {
        event.stopPropagation()
        document.body.style.cursor = 'pointer'
      }}
      onPointerLeave={() => { document.body.style.cursor = '' }}
    >
      <planeGeometry args={[spec.size[0], spec.size[1]]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  )
}

/** Blender supplies screen hardware; live content remains an R3F CanvasTexture. */
export function FullCampusDynamicScreens({ night }: { night: boolean }) {
  return (
    <group name="DYNAMIC_SCREEN_CONTENT_8">
      {FULL_CAMPUS_PREVIEW_SCREENS.map((spec) => (
        <PreviewScreen key={spec.id} spec={spec} night={night} />
      ))}
    </group>
  )
}
