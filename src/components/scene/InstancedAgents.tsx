import { useLayoutEffect, useMemo, useRef } from 'react'
import { Html } from '@react-three/drei'
import { type ThreeEvent, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { resolveAgentPlacement } from '../../config/agentPlacements'
import { AVERY_LIFECYCLE_EVENT_DURATION_SECONDS } from '../../config/agentActivities'
import { agentAssignments } from '../../config/agents'
import type { AgentAssignment, AgentPose, SceneQuality, Vec3, WorkspaceId } from '../../domain'
import { sampleAgentActivity, type AgentActivitySample } from '../../lib/agentActivity'
import { dampAngle, measureRoute, samplePingPongRoute } from '../../lib/agentMovement'
import { useSceneStore } from '../../state/sceneStore'

const Y_AXIS = new THREE.Vector3(0, 1, 0)
const rootMatrix = new THREE.Matrix4()
const localMatrix = new THREE.Matrix4()
const worldMatrix = new THREE.Matrix4()
const tempPosition = new THREE.Vector3()
const tempScale = new THREE.Vector3()
const tempQuaternion = new THREE.Quaternion()
const tempEuler = new THREE.Euler()
const fromPoint = new THREE.Vector3()
const toPoint = new THREE.Vector3()
const midpoint = new THREE.Vector3()
const direction = new THREE.Vector3()

type RigRefs = {
  body: React.RefObject<THREE.InstancedMesh | null>
  head: React.RefObject<THREE.InstancedMesh | null>
  upperArms: React.RefObject<THREE.InstancedMesh | null>
  lowerArms: React.RefObject<THREE.InstancedMesh | null>
  upperLegs: React.RefObject<THREE.InstancedMesh | null>
  lowerLegs: React.RefObject<THREE.InstancedMesh | null>
  shoes: React.RefObject<THREE.InstancedMesh | null>
  halos: React.RefObject<THREE.InstancedMesh | null>
  selectors: React.RefObject<THREE.InstancedMesh | null>
}

type PosePoints = {
  body: Vec3
  head: Vec3
  leftShoulder: Vec3
  rightShoulder: Vec3
  leftElbow: Vec3
  rightElbow: Vec3
  leftHand: Vec3
  rightHand: Vec3
  leftHip: Vec3
  rightHip: Vec3
  leftKnee: Vec3
  rightKnee: Vec3
  leftAnkle: Vec3
  rightAnkle: Vec3
  leftToe: Vec3
  rightToe: Vec3
}

const placements = agentAssignments.map((assignment) => resolveAgentPlacement(assignment))

const routes = placements.map((placement) => ({
  placement,
  route: measureRoute(placement.route.found ? placement.route.points : [], placement.position),
}))

function sampleRoute(
  index: number,
  elapsed: number,
  animated: boolean,
  activityElapsedSeconds: number | null,
) {
  const placement = placements[index]
  const activity = sampleAgentActivity(placement.assignment.id, activityElapsedSeconds, !animated)
  if (activity) {
    return {
      position: activity.position,
      targetYaw: activity.targetYaw,
      gait: activity.gait,
      speedFactor: activity.speedFactor,
      reverse: false,
      authoredYaw: activity.authoredYaw,
      activity,
    }
  }
  return {
    ...samplePingPongRoute(
    routes[index].route,
    elapsed,
    placement.yaw,
    animated && placement.assignment.pose === 'walk',
    ),
    authoredYaw: false,
    activity: null as AgentActivitySample | null,
  }
}

function posePointsForPose(
  assignment: AgentAssignment,
  pose: AgentPose,
  elapsed: number,
  gait: number,
  animated: boolean,
): PosePoints {
  const seated = pose === 'sit' || pose === 'type'
  const typing = pose === 'type'
  const walking = pose === 'walk'
  const breathe = animated && !seated ? Math.sin(elapsed * 1.7 + assignment.id.length) * 0.012 : 0
  const stride = walking && animated ? gait * 0.24 : 0

  if (seated) {
    return {
      body: [0, 0.98, 0], head: [0, 1.43, -0.01],
      leftShoulder: [-0.28, 1.15, -0.03], rightShoulder: [0.28, 1.15, -0.03],
      leftElbow: [-0.34, 0.98, -0.32], rightElbow: [0.34, 0.98, -0.32],
      leftHand: typing ? [-0.23, 0.91, -0.72] : [-0.2, 0.82, -0.43],
      rightHand: typing ? [0.23, 0.91, -0.72] : [0.2, 0.82, -0.43],
      leftHip: [-0.14, 0.74, 0], rightHip: [0.14, 0.74, 0],
      leftKnee: [-0.15, 0.62, -0.46], rightKnee: [0.15, 0.62, -0.46],
      leftAnkle: [-0.15, 0.13, -0.47], rightAnkle: [0.15, 0.13, -0.47],
      leftToe: [-0.15, 0.08, -0.64], rightToe: [0.15, 0.08, -0.64],
    }
  }

  return {
    body: [0, 1.04 + breathe, 0], head: [0, 1.52 + breathe, -0.015],
    leftShoulder: [-0.3, 1.22 + breathe, 0], rightShoulder: [0.3, 1.22 + breathe, 0],
    leftElbow: [-0.34, 0.92 + breathe, stride], rightElbow: [0.34, 0.92 + breathe, -stride],
    leftHand: [-0.31, 0.66 + breathe, stride * 1.6], rightHand: [0.31, 0.66 + breathe, -stride * 1.6],
    leftHip: [-0.14, 0.72 + breathe, 0], rightHip: [0.14, 0.72 + breathe, 0],
    leftKnee: [-0.14, 0.39, -stride], rightKnee: [0.14, 0.39, stride],
    leftAnkle: [-0.14, 0.08, stride * 0.55], rightAnkle: [0.14, 0.08, -stride * 0.55],
    leftToe: [-0.14, 0.07, stride * 0.55 - 0.13], rightToe: [0.14, 0.07, -stride * 0.55 - 0.13],
  }
}

function blendPosePoints(from: PosePoints, to: PosePoints, alpha: number): PosePoints {
  const eased = smoothstep(Math.max(0, Math.min(1, alpha)))
  return Object.fromEntries(
    Object.keys(from).map((key) => {
      const name = key as keyof PosePoints
      const start = from[name]
      const end = to[name]
      return [name, [
        start[0] + (end[0] - start[0]) * eased,
        start[1] + (end[1] - start[1]) * eased,
        start[2] + (end[2] - start[2]) * eased,
      ] satisfies Vec3]
    }),
  ) as unknown as PosePoints
}

function smoothstep(value: number): number {
  return value * value * (3 - 2 * value)
}

function composeRoot(position: Vec3, yaw: number, bob = 0, hidden = false) {
  tempPosition.set(position[0], position[1] + bob, position[2])
  tempQuaternion.setFromEuler(tempEuler.set(0, yaw, 0))
  rootMatrix.compose(tempPosition, tempQuaternion, tempScale.setScalar(hidden ? 0.0001 : 1))
}

function setSimple(mesh: THREE.InstancedMesh | null, index: number, position: Vec3, scale: Vec3, rotation: Vec3 = [0, 0, 0]) {
  if (!mesh) return
  tempPosition.fromArray(position as unknown as number[])
  tempScale.fromArray(scale as unknown as number[])
  tempQuaternion.setFromEuler(tempEuler.set(...(rotation as [number, number, number])))
  localMatrix.compose(tempPosition, tempQuaternion, tempScale)
  mesh.setMatrixAt(index, worldMatrix.multiplyMatrices(rootMatrix, localMatrix))
}

function setSegment(mesh: THREE.InstancedMesh | null, index: number, start: Vec3, end: Vec3, radius: number) {
  if (!mesh) return
  fromPoint.fromArray(start as unknown as number[])
  toPoint.fromArray(end as unknown as number[])
  direction.subVectors(toPoint, fromPoint)
  const length = Math.max(direction.length(), 0.001)
  midpoint.addVectors(fromPoint, toPoint).multiplyScalar(0.5)
  tempQuaternion.setFromUnitVectors(Y_AXIS, direction.normalize())
  localMatrix.compose(midpoint, tempQuaternion, tempScale.set(radius, length, radius))
  mesh.setMatrixAt(index, worldMatrix.multiplyMatrices(rootMatrix, localMatrix))
}

function markUpdates(refs: RigRefs) {
  Object.values(refs).forEach((ref) => {
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true
  })
}

export function InstancedAgents({
  quality,
  hiddenWorkspaceId = null,
}: {
  quality: SceneQuality
  hiddenWorkspaceId?: WorkspaceId | null
}) {
  const refs: RigRefs = {
    body: useRef<THREE.InstancedMesh>(null),
    head: useRef<THREE.InstancedMesh>(null),
    upperArms: useRef<THREE.InstancedMesh>(null),
    lowerArms: useRef<THREE.InstancedMesh>(null),
    upperLegs: useRef<THREE.InstancedMesh>(null),
    lowerLegs: useRef<THREE.InstancedMesh>(null),
    shoes: useRef<THREE.InstancedMesh>(null),
    halos: useRef<THREE.InstancedMesh>(null),
    selectors: useRef<THREE.InstancedMesh>(null),
  }
  const labelRefs = useRef<Array<THREE.Group | null>>([])
  const smoothedYaws = useRef(placements.map((placement, index) => (
    sampleRoute(index, 0, true, null).targetYaw ?? placement.yaw
  )))
  const lastDistantUpdate = useRef(Number.NEGATIVE_INFINITY)
  const runtimePositions = useRef<Vec3[]>(placements.map((placement) => [...placement.position] as Vec3))
  const activityTriggerTokens = useSceneStore((state) => state.agentActivityTriggerTokens)
  const seenActivityTriggers = useRef(new Map<string, number>())
  const activityStartedAt = useRef(new Map<string, number>())
  const selectedAgentId = useSceneStore((state) => state.selectedAgentId)
  const selectAgentAt = useSceneStore((state) => state.selectAgentAt)
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const animated = !reducedMotion && quality.maxFullyAnimatedAgents > 0
  const motionEnabled = !reducedMotion && !quality.readOnly
  const cylinderGeometry = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 8), [])
  const torsoGeometry = useMemo(() => new THREE.CylinderGeometry(0.9, 1.08, 1, 9), [])
  const headGeometry = useMemo(() => new THREE.IcosahedronGeometry(1, 2), [])
  const shoeGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  const haloGeometry = useMemo(() => new THREE.CircleGeometry(1, 28), [])
  const selectorGeometry = useMemo(() => new THREE.RingGeometry(0.76, 1, 40), [])

  useLayoutEffect(() => {
    agentAssignments.forEach((agent, index) => {
      refs.body.current?.setColorAt(index, new THREE.Color(agent.color))
      refs.halos.current?.setColorAt(index, new THREE.Color(agent.color))
      refs.selectors.current?.setColorAt(index, new THREE.Color(agent.color))
    })
    for (const ref of [refs.body, refs.halos, refs.selectors]) {
      if (ref.current?.instanceColor) ref.current.instanceColor.needsUpdate = true
    }
  }, [])

  useFrame(({ clock }, delta) => {
    const elapsed = clock.elapsedTime
    const distantInterval = quality.distantAgentFps > 0 ? 1 / quality.distantAgentFps : Number.POSITIVE_INFINITY
    const updateDistantPose = !Number.isFinite(lastDistantUpdate.current)
      || elapsed - lastDistantUpdate.current >= distantInterval
    if (updateDistantPose) lastDistantUpdate.current = elapsed

    agentAssignments.forEach((assignment, index) => {
      const fullyAnimated = animated && index < quality.maxFullyAnimatedAgents
      if (!fullyAnimated && index >= quality.maxFullyAnimatedAgents && !updateDistantPose) return

      const triggerToken = activityTriggerTokens[assignment.id] ?? 0
      const seenTrigger = seenActivityTriggers.current.get(assignment.id)
      if (seenTrigger === undefined) {
        seenActivityTriggers.current.set(assignment.id, triggerToken)
      } else if (seenTrigger !== triggerToken) {
        seenActivityTriggers.current.set(assignment.id, triggerToken)
        activityStartedAt.current.set(assignment.id, elapsed)
      }
      const activityStart = activityStartedAt.current.get(assignment.id)
      let activityElapsedSeconds = activityStart === undefined
        ? null
        : Math.max(0, elapsed - activityStart)
      if (
        activityElapsedSeconds !== null
        && activityElapsedSeconds >= AVERY_LIFECYCLE_EVENT_DURATION_SECONDS
      ) {
        activityStartedAt.current.delete(assignment.id)
        activityElapsedSeconds = null
      }
      const movement = sampleRoute(index, elapsed, motionEnabled, activityElapsedSeconds)
      runtimePositions.current[index] = [...movement.position] as Vec3
      const yaw = movement.authoredYaw
        ? movement.targetYaw
        : motionEnabled
        ? dampAngle(smoothedYaws.current[index], movement.targetYaw, 11, Math.min(delta, 0.1))
        : movement.targetYaw
      smoothedYaws.current[index] = yaw
      const runtimePose = movement.activity?.pose ?? assignment.pose
      const seatedPoints = posePointsForPose(assignment, 'sit', elapsed, 0, fullyAnimated)
      const standingPoints = posePointsForPose(assignment, 'stand', elapsed, 0, fullyAnimated)
      const points = movement.activity?.stage === 'stand_up'
        ? blendPosePoints(seatedPoints, standingPoints, movement.activity.phaseProgress)
        : movement.activity?.stage === 'sit_down'
          ? blendPosePoints(standingPoints, seatedPoints, movement.activity.phaseProgress)
          : posePointsForPose(assignment, runtimePose, elapsed, movement.gait, fullyAnimated)
      const bob = runtimePose === 'walk' && fullyAnimated ? Math.abs(movement.gait) * 0.035 : 0
      const hidden = assignment.workspaceId === hiddenWorkspaceId
      composeRoot(movement.position, yaw, bob, hidden)

      setSimple(refs.body.current, index, points.body, [0.27, 0.64, 0.27])
      setSimple(refs.head.current, index, points.head, [0.235, 0.255, 0.235])
      setSegment(refs.upperArms.current, index * 2, points.leftShoulder, points.leftElbow, 0.075)
      setSegment(refs.upperArms.current, index * 2 + 1, points.rightShoulder, points.rightElbow, 0.075)
      setSegment(refs.lowerArms.current, index * 2, points.leftElbow, points.leftHand, 0.065)
      setSegment(refs.lowerArms.current, index * 2 + 1, points.rightElbow, points.rightHand, 0.065)
      setSegment(refs.upperLegs.current, index * 2, points.leftHip, points.leftKnee, 0.095)
      setSegment(refs.upperLegs.current, index * 2 + 1, points.rightHip, points.rightKnee, 0.095)
      setSegment(refs.lowerLegs.current, index * 2, points.leftKnee, points.leftAnkle, 0.085)
      setSegment(refs.lowerLegs.current, index * 2 + 1, points.rightKnee, points.rightAnkle, 0.085)
      setSimple(refs.shoes.current, index * 2, points.leftToe, [0.2, 0.12, 0.31])
      setSimple(refs.shoes.current, index * 2 + 1, points.rightToe, [0.2, 0.12, 0.31])
      setSimple(refs.halos.current, index, [0, 0.015, 0], [0.36, 0.36, 0.36], [-Math.PI / 2, 0, 0])
      const selectedScale = selectedAgentId === assignment.id ? 0.58 : 0.0001
      setSimple(refs.selectors.current, index, [0, 0.022, 0], [selectedScale, selectedScale, selectedScale], [-Math.PI / 2, 0, 0])

      const label = labelRefs.current[index]
      if (label) {
        label.visible = !hidden
        label.position.set(movement.position[0], movement.position[1] + 2.05 + bob, movement.position[2])
      }
    })
    markUpdates(refs)
  })

  const handleSelect = (event: ThreeEvent<MouseEvent>) => {
    if (event.instanceId === undefined) return
    const index = event.object === refs.upperArms.current || event.object === refs.lowerArms.current || event.object === refs.upperLegs.current || event.object === refs.lowerLegs.current || event.object === refs.shoes.current
      ? Math.floor(event.instanceId / 2)
      : event.instanceId
    const assignment = agentAssignments[index]
    if (!assignment) return
    event.stopPropagation()
    selectAgentAt(assignment.id, runtimePositions.current[index] ?? null)
  }

  const clickable = {
    onClick: handleSelect,
    onPointerEnter: () => { document.body.style.cursor = 'pointer' },
    onPointerLeave: () => { document.body.style.cursor = '' },
  }

  return (
    <group>
      <instancedMesh ref={refs.body} args={[torsoGeometry, undefined, agentAssignments.length]} castShadow {...clickable}>
        <meshStandardMaterial vertexColors roughness={0.84} />
      </instancedMesh>
      <instancedMesh ref={refs.head} args={[headGeometry, undefined, agentAssignments.length]} castShadow {...clickable}>
        <meshStandardMaterial color="#f0d0aa" roughness={0.92} flatShading />
      </instancedMesh>
      <instancedMesh ref={refs.upperArms} args={[cylinderGeometry, undefined, agentAssignments.length * 2]} castShadow {...clickable}>
        <meshStandardMaterial color="#edcda7" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={refs.lowerArms} args={[cylinderGeometry, undefined, agentAssignments.length * 2]} castShadow {...clickable}>
        <meshStandardMaterial color="#edcda7" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={refs.upperLegs} args={[cylinderGeometry, undefined, agentAssignments.length * 2]} castShadow {...clickable}>
        <meshStandardMaterial color="#53616f" roughness={0.87} />
      </instancedMesh>
      <instancedMesh ref={refs.lowerLegs} args={[cylinderGeometry, undefined, agentAssignments.length * 2]} castShadow {...clickable}>
        <meshStandardMaterial color="#53616f" roughness={0.87} />
      </instancedMesh>
      <instancedMesh ref={refs.shoes} args={[shoeGeometry, undefined, agentAssignments.length * 2]} castShadow {...clickable}>
        <meshStandardMaterial color="#34404d" roughness={0.84} />
      </instancedMesh>
      <instancedMesh ref={refs.halos} args={[haloGeometry, undefined, agentAssignments.length]}>
        <meshBasicMaterial vertexColors transparent opacity={0.16} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={refs.selectors} args={[selectorGeometry, undefined, agentAssignments.length]}>
        <meshBasicMaterial vertexColors transparent opacity={0.96} depthWrite={false} />
      </instancedMesh>

      {placements.map((placement, index) => (
        <group
          key={placement.assignment.id}
          ref={(node) => { labelRefs.current[index] = node }}
          position={[placement.position[0], placement.position[1] + 2.05, placement.position[2]]}
        >
          <Html center zIndexRange={[8, 4]} style={{ pointerEvents: 'none' }}>
            <div className={`agent-world-label ${selectedAgentId === placement.assignment.id ? 'is-selected' : ''}`}>
              <i style={{ background: placement.assignment.color }} />
              <span>{placement.assignment.name}</span>
              <small>{placement.assignment.role}</small>
            </div>
          </Html>
        </group>
      ))}
    </group>
  )
}
