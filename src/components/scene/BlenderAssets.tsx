import {
  Component,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react'
import { useGLTF } from '@react-three/drei'
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { resolveAgentPlacement, type ResolvedAgentPlacement } from '../../config/agentPlacements'
import { agentAssignments } from '../../config/agents'
import {
  ACTIVE_WORKSTATION_SCREEN_COLOR,
  IDLE_WORKSTATION_SCREEN_COLOR,
} from '../../config/workstationScreens'
import { workstationsByWorkspaceId } from '../../config/workstations'
import type {
  FocusId,
  SceneQuality,
  Vec3,
  WorkstationConfig,
  WorkspaceId,
} from '../../domain'
import { dampAngle, measureRoute, samplePingPongRoute, type RouteMetrics } from '../../lib/agentMovement'
import {
  AVERY_LIFECYCLE_EVENT_DURATION_SECONDS,
} from '../../config/agentActivities'
import {
  clipForPose,
  sampleAgentActivity,
  type AgentClipSelection,
} from '../../lib/agentActivity'
import { createAgentAccentMaterial } from '../../lib/agentAccentMaterial'
import { useSceneStore } from '../../state/sceneStore'

export const PRODUCTION_AGENT_ASSET_URL = '/assets/3d/optimized/agent_base.glb'
const WORKSTATION_ASSET_URL = '/assets/3d/optimized/workstation_kit.glb'
const AGENT_PROTOTYPE = 'ROOT_AGENT_VISUAL'
const AGENT_RIG = 'RIG_AGENT_BASE'
const STANDARD_WORKSTATION_PROTOTYPE = 'ROOT_WORKSTATION_STANDARD'
const CEO_WORKSTATION_PROTOTYPE = 'ROOT_WORKSTATION_CEO'
const CHARACTER_FORWARD_OFFSET = Math.PI
const WORKSTATION_FORWARD_OFFSET = Math.PI
const CROSS_FADE_SECONDS = 0.24

type MovementSample = {
  readonly position: Vec3
  readonly targetYaw: number
  readonly speedFactor: number
  readonly animation: AgentClipSelection
  readonly authoredYaw: boolean
}

const resolvedPlacements = agentAssignments.map((assignment) => resolveAgentPlacement(assignment))

const routesByAgentId: ReadonlyMap<string, RouteMetrics> = new Map(
  resolvedPlacements.map((placement) => [
    placement.assignment.id,
    measureRoute(placement.route.found ? placement.route.points : [], placement.position),
  ]),
)

function sampleMovement(
  placement: ResolvedAgentPlacement,
  elapsed: number,
  animated: boolean,
  activityElapsedSeconds: number | null,
): MovementSample {
  const activity = sampleAgentActivity(placement.assignment.id, activityElapsedSeconds, !animated)
  if (activity) {
    return {
      position: activity.position,
      targetYaw: activity.targetYaw,
      speedFactor: activity.speedFactor,
      animation: activity.clip,
      authoredYaw: activity.authoredYaw,
    }
  }

  const route = routesByAgentId.get(placement.assignment.id)
  if (!animated || placement.assignment.pose !== 'walk' || !route || route.total <= 0 || route.points.length < 2) {
    return {
      position: placement.position,
      targetYaw: placement.yaw,
      speedFactor: 0,
      animation: clipForPose(placement.assignment.pose),
      authoredYaw: false,
    }
  }
  const movement = samplePingPongRoute(route, elapsed, placement.yaw, true)
  return {
    ...movement,
    animation: clipForPose(placement.assignment.pose),
    authoredYaw: false,
  }
}

function resetPrototypeTransform(object: THREE.Object3D) {
  object.position.set(0, 0, 0)
  object.quaternion.identity()
  object.scale.set(1, 1, 1)
  object.updateMatrix()
  object.updateMatrixWorld(true)
}

export function requirePrototype(scene: THREE.Object3D, name: string) {
  const prototype = scene.getObjectByName(name)
  if (!prototype) throw new Error(`Blender asset is missing semantic root: ${name}`)
  return prototype
}

function configureMeshShadows(object: THREE.Object3D, castShadow: boolean) {
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    node.castShadow = castShadow
    node.receiveShadow = true
  })
}

function cloneAgent(prototype: THREE.Object3D, color: string) {
  const object = SkeletonUtils.clone(prototype)
  resetPrototypeTransform(object)
  if (!object.getObjectByName(AGENT_RIG)) {
    throw new Error(`Blender agent clone is missing its rig: ${AGENT_RIG}`)
  }

  const ownedMaterials = new Set<THREE.Material>()
  const materialClones = new Map<string, THREE.Material>()
  const cloneAccent = (source: THREE.Material, geometry: THREE.BufferGeometry) => {
    const materialKey = `${source.uuid}:${geometry.uuid}`
    const existing = materialClones.get(materialKey)
    if (existing) return existing

    const material = source instanceof THREE.MeshStandardMaterial
      ? createAgentAccentMaterial(source, geometry, color)
      : source.clone()
    materialClones.set(materialKey, material)
    ownedMaterials.add(material)
    return material
  }

  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    node.material = Array.isArray(node.material)
      ? node.material.map((material) => cloneAccent(material, node.geometry))
      : cloneAccent(node.material, node.geometry)
  })

  return { object, ownedMaterials: [...ownedMaterials] }
}

export type WorkstationBatch = {
  readonly object: THREE.Group
  readonly ownedMaterials: readonly THREE.Material[]
}

export function buildWorkstationBatch(
  prototype: THREE.Object3D,
  workstations: readonly WorkstationConfig[],
  _night: boolean,
  castShadow = true,
): WorkstationBatch {
  const object = new THREE.Group()
  const ownedMaterials: THREE.Material[] = []
  if (workstations.length === 0) return { object, ownedMaterials }

  prototype.updateWorldMatrix(true, true)
  const prototypeInverse = prototype.matrixWorld.clone().invert()
  const relativeMatrix = new THREE.Matrix4()
  const sourceInstanceMatrix = new THREE.Matrix4()
  const sourceWorldMatrix = new THREE.Matrix4()
  const stationMatrix = new THREE.Matrix4()
  const instanceMatrix = new THREE.Matrix4()
  const stationPosition = new THREE.Vector3()
  const stationScale = new THREE.Vector3(1, 1, 1)
  const stationQuaternion = new THREE.Quaternion()
  const yAxis = new THREE.Vector3(0, 1, 0)

  prototype.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !node.visible) return
    const screen = node.name.includes('SCREEN') || (
      !Array.isArray(node.material) && node.material.name === 'MAT_SCREEN'
    )
    const material = screen
      // Screen meshes carry no COLOR_0 attribute. Instance colors are handled
      // by USE_INSTANCING_COLOR independently; enabling vertexColors here
      // multiplies the display by a missing/black vertex attribute.
      ? new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: false, toneMapped: false })
      : node.material
    if (screen && material instanceof THREE.Material) ownedMaterials.push(material)

    const sourceInstanceCount = node instanceof THREE.InstancedMesh ? node.count : 1
    const totalInstanceCount = workstations.length * sourceInstanceCount
    const mesh = new THREE.InstancedMesh(node.geometry, material, totalInstanceCount)
    mesh.name = `BATCH_${node.name}`
    mesh.userData.workstationIds = workstations.flatMap((workstation) => (
      Array.from({ length: sourceInstanceCount }, () => workstation.id)
    ))
    mesh.castShadow = castShadow && !screen && (
      node.name.includes('DESK_TOP')
      || node.name.includes('CHAIR_SEAT')
      || node.name.includes('CHAIR_BACK')
    )
    mesh.receiveShadow = !screen

    workstations.forEach((workstation, workstationIndex) => {
      stationPosition.fromArray(workstation.worldTransform.position as unknown as number[])
      stationQuaternion.setFromAxisAngle(yAxis, workstation.worldTransform.yaw + WORKSTATION_FORWARD_OFFSET)
      stationMatrix.compose(stationPosition, stationQuaternion, stationScale)
      for (let sourceInstanceId = 0; sourceInstanceId < sourceInstanceCount; sourceInstanceId += 1) {
        if (node instanceof THREE.InstancedMesh) node.getMatrixAt(sourceInstanceId, sourceInstanceMatrix)
        else sourceInstanceMatrix.identity()
        sourceWorldMatrix.multiplyMatrices(node.matrixWorld, sourceInstanceMatrix)
        relativeMatrix.multiplyMatrices(prototypeInverse, sourceWorldMatrix)
        instanceMatrix.multiplyMatrices(stationMatrix, relativeMatrix)
        const instanceIndex = workstationIndex * sourceInstanceCount + sourceInstanceId
        mesh.setMatrixAt(instanceIndex, instanceMatrix)

        if (screen) {
          const color = new THREE.Color(
            workstation.occupancy.state === 'occupied'
              ? ACTIVE_WORKSTATION_SCREEN_COLOR
              : IDLE_WORKSTATION_SCREEN_COLOR,
          )
          mesh.setColorAt(instanceIndex, color)
        }
      }
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
    object.add(mesh)
  })

  return { object, ownedMaterials }
}

function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ))

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return reducedMotion
}

function withoutRootTranslation(clips: readonly THREE.AnimationClip[]) {
  return clips.map((source) => {
    const clip = source.clone()
    clip.tracks = clip.tracks.filter((track) => !(
      track.name === 'root.position'
      || track.name === `${AGENT_RIG}.position`
      || track.name === `${AGENT_PROTOTYPE}.position`
    ))
    return clip
  })
}

function useAgentAnimation(
  character: THREE.Object3D,
  clips: readonly THREE.AnimationClip[],
  initialSelection: AgentClipSelection,
  animated: boolean,
) {
  const mixer = useMemo(() => new THREE.AnimationMixer(character), [character])
  const activeAction = useRef<THREE.AnimationAction | null>(null)
  const playbackRate = useRef(1)
  const activeSelection = useRef<AgentClipSelection | null>(null)

  const selectAnimation = useCallback((selection: AgentClipSelection, shouldAnimate: boolean) => {
    const current = activeSelection.current
    const sameSelection = current
      && current.name === selection.name
      && current.loop === selection.loop
      && Math.abs(current.timeScale - selection.timeScale) <= 1e-8
      && activeAction.current?.paused === !shouldAnimate
    if (sameSelection) return

    const clip = clips.find((candidate) => candidate.name === selection.name)
    if (!clip) throw new Error(`Blender agent is missing animation clip: ${selection.name}`)

    const next = mixer.clipAction(clip, character)
    const previous = activeAction.current
    next.enabled = true
    next.clampWhenFinished = selection.loop === 'once'
    next.reset()
      .setLoop(selection.loop === 'once' ? THREE.LoopOnce : THREE.LoopRepeat, selection.loop === 'once' ? 1 : Number.POSITIVE_INFINITY)
      .setEffectiveTimeScale(selection.timeScale)
      .setEffectiveWeight(1)
      .play()
    next.time = clip.duration * (selection.startProgress ?? 0)
    next.paused = false

    if (shouldAnimate && previous && previous !== next) {
      next.crossFadeFrom(previous, CROSS_FADE_SECONDS, false)
    } else {
      // The first rendered frame must already be the authored Blender pose.
      // A fade-in from weight zero exposes the GLB standing rest pose, while a
      // paused action is not evaluated by AnimationMixer. Apply the requested
      // clip once at full weight, then pause it when this avatar is outside the
      // continuous skeleton-animation budget.
      if (previous && previous !== next) previous.stop()
      mixer.update(0)
    }
    next.paused = !shouldAnimate
    activeAction.current = next
    activeSelection.current = selection
  }, [character, clips, mixer])

  useLayoutEffect(() => {
    selectAnimation(initialSelection, animated)
  }, [animated, initialSelection, selectAnimation])

  useEffect(() => () => {
    // React StrictMode intentionally runs an effect cleanup/remount cycle in
    // development. Clear the selection refs before uncacheRoot(), otherwise
    // the remount incorrectly treats the stopped action as still active and
    // leaves the character in the standing GLB rest pose.
    activeAction.current = null
    activeSelection.current = null
    mixer.stopAllAction()
    mixer.uncacheRoot(character)
  }, [character, mixer])

  useFrame((_, delta) => {
    if (!animated) return
    const selection = activeSelection.current
    if (selection && activeAction.current) {
      const movementRate = selection.name === 'Walk' ? playbackRate.current : 1
      activeAction.current.setEffectiveTimeScale(selection.timeScale * movementRate)
    }
    mixer.update(Math.min(delta, 0.1))
  })

  return { playbackRate, selectAnimation }
}

function BlenderAgent({
  placement,
  prototype,
  clips,
  motionEnabled,
  skeletonAnimated,
  castShadow,
}: {
  placement: ResolvedAgentPlacement
  prototype: THREE.Object3D
  clips: readonly THREE.AnimationClip[]
  motionEnabled: boolean
  skeletonAnimated: boolean
  castShadow: boolean
}) {
  const avatarRoot = useRef<THREE.Group>(null)
  const characterVisual = useRef<THREE.Group>(null)
  const clock = useThree((state) => state.clock)
  const selectAgentAt = useSceneStore((state) => state.selectAgentAt)
  const activityTriggerToken = useSceneStore(
    (state) => state.agentActivityTriggerTokens[placement.assignment.id] ?? 0,
  )
  const seenActivityTrigger = useRef(activityTriggerToken)
  const activityStartedAt = useRef<number | null>(null)
  const initialMovement = useMemo(
    () => sampleMovement(placement, clock.elapsedTime, motionEnabled, null),
    [clock, motionEnabled, placement],
  )
  const smoothedYaw = useRef(initialMovement.targetYaw)
  const character = useMemo(
    () => cloneAgent(prototype, placement.assignment.color),
    [placement.assignment.color, prototype],
  )

  useEffect(() => () => {
    character.ownedMaterials.forEach((material) => material.dispose())
  }, [character])

  useEffect(() => {
    configureMeshShadows(character.object, castShadow)
  }, [castShadow, character.object])

  const animation = useAgentAnimation(character.object, clips, initialMovement.animation, skeletonAnimated)

  useFrame(({ clock }, delta) => {
    if (!avatarRoot.current || !characterVisual.current) return
    if (seenActivityTrigger.current !== activityTriggerToken) {
      seenActivityTrigger.current = activityTriggerToken
      activityStartedAt.current = clock.elapsedTime
    }
    let activityElapsedSeconds = activityStartedAt.current === null
      ? null
      : Math.max(0, clock.elapsedTime - activityStartedAt.current)
    if (
      activityElapsedSeconds !== null
      && activityElapsedSeconds >= AVERY_LIFECYCLE_EVENT_DURATION_SECONDS
    ) {
      activityStartedAt.current = null
      activityElapsedSeconds = null
    }
    const movement = sampleMovement(
      placement,
      clock.elapsedTime,
      motionEnabled,
      activityElapsedSeconds,
    )
    smoothedYaw.current = movement.authoredYaw
      ? movement.targetYaw
      : motionEnabled
      ? dampAngle(smoothedYaw.current, movement.targetYaw, 11, Math.min(delta, 0.1))
      : movement.targetYaw
    animation.playbackRate.current = movement.speedFactor
    animation.selectAnimation(movement.animation, skeletonAnimated)
    avatarRoot.current.position.set(...movement.position)
    characterVisual.current.rotation.y = smoothedYaw.current + CHARACTER_FORWARD_OFFSET
  })

  const handleSelect = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    const position = avatarRoot.current?.position
    selectAgentAt(
      placement.assignment.id,
      position ? [position.x, position.y, position.z] : null,
    )
  }

  return (
    <group
      ref={avatarRoot}
      name={`AVATAR_ROOT_${placement.assignment.id.toUpperCase()}`}
      position={initialMovement.position}
      userData={{ semanticId: placement.assignment.id, semanticType: 'avatar-root' }}
    >
      <group
        ref={characterVisual}
        name={`CHARACTER_VISUAL_${placement.assignment.id.toUpperCase()}`}
        rotation={[0, initialMovement.targetYaw + CHARACTER_FORWARD_OFFSET, 0]}
        userData={{ semanticId: placement.assignment.id, semanticType: 'agent' }}
        onClick={handleSelect}
        onPointerEnter={(event) => {
          event.stopPropagation()
          document.body.style.cursor = 'pointer'
        }}
        onPointerLeave={() => { document.body.style.cursor = '' }}
      >
        <primitive object={character.object} />
      </group>
    </group>
  )
}

function LoadedAgentPlacements({
  placements,
  quality,
  assetUrl,
  groupName,
}: {
  placements: readonly ResolvedAgentPlacement[]
  quality: SceneQuality
  assetUrl: string
  groupName: string
}) {
  const gltf = useGLTF(assetUrl)
  const reducedMotion = useReducedMotion()
  const prototype = useMemo(() => requirePrototype(gltf.scene, AGENT_PROTOTYPE), [gltf.scene])
  const clips = useMemo(() => withoutRootTranslation(gltf.animations), [gltf.animations])
  // The focused characters are already grounded by the workspace contact pass.
  // Keeping their many rigid low-poly parts out of the shadow map avoids one
  // additional draw per part while preserving the visible character meshes.
  const castShadow = false

  return (
    <group name={groupName}>
      {placements.map((placement) => {
        const assignmentIndex = agentAssignments.findIndex((item) => item.id === placement.assignment.id)
        const skeletonAnimated = !reducedMotion && assignmentIndex >= 0 && assignmentIndex < quality.maxFullyAnimatedAgents
        const motionEnabled = !reducedMotion && !quality.readOnly
        return (
          <BlenderAgent
            key={placement.assignment.id}
            placement={placement}
            prototype={prototype}
            clips={clips}
            motionEnabled={motionEnabled}
            skeletonAnimated={skeletonAnimated}
            castShadow={castShadow}
          />
        )
      })}
    </group>
  )
}

function LoadedFocusedAgents({ workspaceId, quality }: { workspaceId: WorkspaceId; quality: SceneQuality }) {
  const focusedPlacements = useMemo(() => (
    resolvedPlacements.filter((placement) => placement.assignment.workspaceId === workspaceId)
  ), [workspaceId])
  return (
    <LoadedAgentPlacements
      placements={focusedPlacements}
      quality={quality}
      assetUrl={PRODUCTION_AGENT_ASSET_URL}
      groupName={`BLENDER_FOCUSED_AGENTS_${workspaceId.toUpperCase()}`}
    />
  )
}

export function BlenderFocusedAgents({ focus, quality }: { focus: FocusId; quality: SceneQuality }) {
  if (focus === 'overview' || quality.focusedWorkspaceLod !== 0 || quality.readOnly) return null
  return <LoadedFocusedAgents workspaceId={focus} quality={quality} />
}

/**
 * Loads every assigned avatar from one staging GLB while keeping world placement
 * on AvatarRoot and clip animation on the nested CharacterVisual/Rig hierarchy.
 * Avery receives the approved full lifecycle; Proma and Jamie keep their audited
 * ping-pong routes and the repeating Walk clip until their own transitions pass QA.
 */
export function BlenderCampusPreviewAgents({
  quality,
  assetUrl,
}: {
  quality: SceneQuality
  assetUrl: string
}) {
  if (quality.readOnly) return null
  return (
    <LoadedAgentPlacements
      placements={resolvedPlacements}
      quality={quality}
      assetUrl={assetUrl}
      groupName="BLENDER_CAMPUS_PREVIEW_AGENTS"
    />
  )
}

function LoadedFocusedWorkstations({ workspaceId, night }: { workspaceId: WorkspaceId; night: boolean }) {
  const gltf = useGLTF(WORKSTATION_ASSET_URL)
  const activateWorkstation = useSceneStore((state) => state.activateWorkstation)
  const standardPrototype = useMemo(
    () => requirePrototype(gltf.scene, STANDARD_WORKSTATION_PROTOTYPE),
    [gltf.scene],
  )
  const ceoPrototype = useMemo(
    () => requirePrototype(gltf.scene, CEO_WORKSTATION_PROTOTYPE),
    [gltf.scene],
  )
  const focusedWorkstations = workstationsByWorkspaceId.get(workspaceId) ?? []
  const expectedWorkstationCount = workspaceId === 'ceo' ? 1 : 6
  if (focusedWorkstations.length !== expectedWorkstationCount) {
    throw new Error(`Workspace ${workspaceId} must resolve ${expectedWorkstationCount} visible workstations; received ${focusedWorkstations.length}`)
  }

  const standardWorkstations = useMemo(
    () => focusedWorkstations.filter((workstation) => workstation.id !== 'ceo-ws-01'),
    [focusedWorkstations],
  )
  const ceoWorkstations = useMemo(
    () => focusedWorkstations.filter((workstation) => workstation.id === 'ceo-ws-01'),
    [focusedWorkstations],
  )
  const standardBatch = useMemo(
    () => buildWorkstationBatch(standardPrototype, standardWorkstations, night),
    [night, standardPrototype, standardWorkstations],
  )
  const ceoBatch = useMemo(
    () => buildWorkstationBatch(ceoPrototype, ceoWorkstations, night),
    [ceoPrototype, ceoWorkstations, night],
  )

  useEffect(() => () => {
    standardBatch.ownedMaterials.forEach((material) => material.dispose())
    ceoBatch.ownedMaterials.forEach((material) => material.dispose())
  }, [ceoBatch, standardBatch])

  const handleOpen = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    const instanceId = event.instanceId
    const workstationIds = event.object.userData.workstationIds as readonly string[] | undefined
    const workstationId = instanceId === undefined ? undefined : workstationIds?.[instanceId]
    const workstation = focusedWorkstations.find((candidate) => candidate.id === workstationId)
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
    <group name={`BLENDER_FOCUSED_WORKSTATIONS_${workspaceId.toUpperCase()}`}>
      <primitive object={standardBatch.object} {...pointerProps} />
      {ceoWorkstations.length > 0 && <primitive object={ceoBatch.object} {...pointerProps} />}
    </group>
  )
}

export function BlenderFocusedWorkstations({ focus, night }: { focus: FocusId; night: boolean }) {
  if (focus === 'overview') return null
  return <LoadedFocusedWorkstations workspaceId={focus} night={night} />
}

export type BlenderAssetBoundaryProps = {
  readonly children: ReactNode
  readonly fallback?: ReactNode | ((error: Error) => ReactNode)
  readonly onError?: (error: Error, info: ErrorInfo) => void
  readonly resetKeys?: readonly unknown[]
}

type BlenderAssetBoundaryState = {
  readonly error: Error | null
}

function resetKeysChanged(previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) {
  if (previous === next) return false
  if (!previous || !next || previous.length !== next.length) return true
  return previous.some((value, index) => !Object.is(value, next[index]))
}

export class BlenderAssetBoundary extends Component<BlenderAssetBoundaryProps, BlenderAssetBoundaryState> {
  state: BlenderAssetBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BlenderAssetBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info)
  }

  componentDidUpdate(previousProps: BlenderAssetBoundaryProps) {
    if (this.state.error && resetKeysChanged(previousProps.resetKeys, this.props.resetKeys)) {
      this.setState({ error: null })
    }
  }

  render() {
    if (!this.state.error) return this.props.children
    return typeof this.props.fallback === 'function'
      ? this.props.fallback(this.state.error)
      : (this.props.fallback ?? null)
  }
}
