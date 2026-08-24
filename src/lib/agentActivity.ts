import {
  AVERY_LIFECYCLE_EVENT_DURATION_SECONDS,
  AVERY_LIFECYCLE_EVENT_START_FRAME,
  AVERY_LIFECYCLE_V50,
  AVERY_LIFECYCLE_V50_ROUTE_POINTS,
} from '../config/agentActivities'
import type { AgentPose, Vec3 } from '../domain/types'

export type AgentActivityStage =
  | 'seated'
  | 'stand_up'
  | 'standing_departure'
  | 'walk'
  | 'standing_return'
  | 'sit_down'

export type AgentActivityDisplayState = 'seated' | 'stand_up' | 'standing' | 'walk' | 'sit_down'
export type AgentClipName = 'Idle' | 'Walk' | 'Sit' | 'Type' | 'Talk' | 'SitDown' | 'StandUp'
export type AgentClipLoop = 'repeat' | 'once'

export interface AgentClipSelection {
  readonly name: AgentClipName
  readonly loop: AgentClipLoop
  readonly timeScale: number
  /** Used only when an avatar mounts mid-cycle; subsequent frames never seek the mixer. */
  readonly startProgress?: number
}

export interface AgentActivitySample {
  readonly activityId: typeof AVERY_LIFECYCLE_V50.id
  readonly agentId: typeof AVERY_LIFECYCLE_V50.agentId
  readonly pathId: typeof AVERY_LIFECYCLE_V50.pathId
  readonly frame: number
  readonly stage: AgentActivityStage
  readonly displayState: AgentActivityDisplayState
  readonly phaseProgress: number
  readonly position: Vec3
  readonly targetYaw: number
  readonly gait: number
  readonly speedFactor: number
  readonly pose: AgentPose
  readonly clip: AgentClipSelection
  readonly authoredYaw: true
}

const { fps, cycleFrames, phaseFrames, anchors } = AVERY_LIFECYCLE_V50
const [laneNorth, laneMid, laneSouth] = AVERY_LIFECYCLE_V50_ROUTE_POINTS
const standUpTimeScale = 1 / ((phaseFrames.standingDeparture - phaseFrames.standUp) / fps)
const sitDownTimeScale = 1 / ((phaseFrames.seatedReturn - phaseFrames.sitDown) / fps)

if (!laneNorth || !laneMid || !laneSouth) {
  throw new Error('Avery lifecycle v50 requires the three audited v49 portrait route points')
}

/**
 * Samples the Blender-approved 620-frame Avery lifecycle. The function is pure,
 * so focused GLB agents and the instanced fallback cannot develop separate clocks.
 */
export function sampleAgentActivity(
  agentId: string,
  elapsedSeconds: number | null,
  reducedMotion = false,
): AgentActivitySample | null {
  if (agentId !== AVERY_LIFECYCLE_V50.agentId) return null
  if (
    reducedMotion
    || elapsedSeconds === null
    || elapsedSeconds < 0
    || elapsedSeconds >= AVERY_LIFECYCLE_EVENT_DURATION_SECONDS
  ) return seatedSample(1)

  const frame = Math.min(cycleFrames, AVERY_LIFECYCLE_EVENT_START_FRAME + elapsedSeconds * fps)
  const root = sampleAveryRoot(frame)
  const stage = stageAtFrame(frame)
  const phaseProgress = progressForStage(stage, frame)
  const walk = stage === 'walk'

  return {
    activityId: AVERY_LIFECYCLE_V50.id,
    agentId: AVERY_LIFECYCLE_V50.agentId,
    pathId: AVERY_LIFECYCLE_V50.pathId,
    frame,
    stage,
    displayState: displayStateForStage(stage),
    phaseProgress,
    position: root.position,
    targetYaw: root.yaw,
    gait: walk ? Math.sin(elapsedSeconds * 7.6) : 0,
    speedFactor: walk ? 1 : 0,
    pose: proceduralPoseForStage(stage),
    clip: {
      ...clipForStage(stage),
      startProgress: clipProgressAt(stage, elapsedSeconds, phaseProgress),
    },
    authoredYaw: true,
  }
}

export function clipForPose(pose: AgentPose): AgentClipSelection {
  switch (pose) {
    case 'walk': return { name: 'Walk', loop: 'repeat', timeScale: 1 }
    case 'sit': return { name: 'Sit', loop: 'repeat', timeScale: 1 }
    case 'type': return { name: 'Type', loop: 'repeat', timeScale: 1 }
    case 'talk': return { name: 'Talk', loop: 'repeat', timeScale: 1 }
    case 'stand':
    case 'idle':
    default:
      return { name: 'Idle', loop: 'repeat', timeScale: 1 }
  }
}

function seatedSample(frame: number): AgentActivitySample {
  return {
    activityId: AVERY_LIFECYCLE_V50.id,
    agentId: AVERY_LIFECYCLE_V50.agentId,
    pathId: AVERY_LIFECYCLE_V50.pathId,
    frame,
    stage: 'seated',
    displayState: 'seated',
    phaseProgress: 0,
    position: anchors.seat,
    targetYaw: 0,
    gait: 0,
    speedFactor: 0,
    pose: 'sit',
    clip: { name: 'Sit', loop: 'repeat', timeScale: 1 },
    authoredYaw: true,
  }
}

function stageAtFrame(frame: number): AgentActivityStage {
  if (frame < phaseFrames.standUp) return 'seated'
  if (frame < phaseFrames.standingDeparture) return 'stand_up'
  if (frame < phaseFrames.walk) return 'standing_departure'
  if (frame < phaseFrames.standingReturn) return 'walk'
  if (frame < phaseFrames.sitDown) return 'standing_return'
  if (frame < phaseFrames.seatedReturn) return 'sit_down'
  return 'seated'
}

function displayStateForStage(stage: AgentActivityStage): AgentActivityDisplayState {
  if (stage === 'standing_departure' || stage === 'standing_return') return 'standing'
  return stage
}

function proceduralPoseForStage(stage: AgentActivityStage): AgentPose {
  if (stage === 'seated') return 'sit'
  if (stage === 'walk') return 'walk'
  return 'stand'
}

function clipForStage(stage: AgentActivityStage): AgentClipSelection {
  switch (stage) {
    case 'seated': return { name: 'Sit', loop: 'repeat', timeScale: 1 }
    case 'stand_up': return { name: 'StandUp', loop: 'once', timeScale: standUpTimeScale }
    case 'walk': return { name: 'Walk', loop: 'repeat', timeScale: 1 }
    case 'sit_down': return { name: 'SitDown', loop: 'once', timeScale: sitDownTimeScale }
    case 'standing_departure':
    case 'standing_return':
      return { name: 'Idle', loop: 'repeat', timeScale: 1 }
  }
}

function clipProgressAt(stage: AgentActivityStage, elapsedSeconds: number, phaseProgress: number): number {
  if (stage === 'stand_up' || stage === 'sit_down') return phaseProgress
  const duration = stage === 'walk' ? 31 / 30 : 2
  return positiveModulo(elapsedSeconds / duration, 1)
}

function progressForStage(stage: AgentActivityStage, frame: number): number {
  switch (stage) {
    case 'seated': {
      const start = frame >= phaseFrames.seatedReturn ? phaseFrames.seatedReturn : phaseFrames.seated
      const end = frame >= phaseFrames.seatedReturn ? cycleFrames + 1 : phaseFrames.standUp
      return normalized(frame, start, end)
    }
    case 'stand_up': return normalized(frame, phaseFrames.standUp, phaseFrames.standingDeparture)
    case 'standing_departure': return normalized(frame, phaseFrames.standingDeparture, phaseFrames.walk)
    case 'walk': return normalized(frame, phaseFrames.walk, phaseFrames.standingReturn)
    case 'standing_return': return normalized(frame, phaseFrames.standingReturn, phaseFrames.sitDown)
    case 'sit_down': return normalized(frame, phaseFrames.sitDown, phaseFrames.seatedReturn)
  }
}

function sampleAveryRoot(frame: number): { readonly position: Vec3; readonly yaw: number } {
  const east = -Math.PI / 2
  const north = -Math.PI
  const south = -Math.PI * 2
  const west = -Math.PI * 3 / 2

  if (frame <= 60) return { position: anchors.seat, yaw: 0 }
  if (frame <= 102) return { position: sampleStandRoot(frame), yaw: 0 }
  if (frame <= 114) return { position: anchors.standR, yaw: lerpAuthoredAngle(0, east, (frame - 103) / 11) }
  if (frame <= 127) return { position: lerp(anchors.standR, anchors.laneJoin, (frame - 115) / 12), yaw: east }
  if (frame <= 140) return { position: anchors.laneJoin, yaw: lerpAuthoredAngle(east, 0, (frame - 127) / 13) }
  if (frame <= 154) return { position: lerp(anchors.laneJoin, laneSouth, (frame - 140) / 14), yaw: 0 }
  if (frame <= 167) return { position: laneSouth, yaw: lerpAuthoredAngle(0, north, (frame - 154) / 13) }
  if (frame <= 300) return { position: samplePolyline([laneSouth, laneMid, laneNorth], (frame - 167) / 133), yaw: north }
  if (frame <= 313) return { position: laneNorth, yaw: lerpAuthoredAngle(north, south, (frame - 300) / 13) }
  if (frame <= 446) return { position: samplePolyline([laneNorth, laneMid, laneSouth], (frame - 313) / 133), yaw: south }
  if (frame <= 459) return { position: laneSouth, yaw: lerpAuthoredAngle(south, north, (frame - 446) / 13) }
  if (frame <= 473) return { position: lerp(laneSouth, anchors.laneJoin, (frame - 459) / 14), yaw: north }
  if (frame <= 486) return { position: anchors.laneJoin, yaw: lerpAuthoredAngle(north, west, (frame - 473) / 13) }
  if (frame <= 505) return { position: lerp(anchors.laneJoin, anchors.standR, (frame - 486) / 19), yaw: west }
  if (frame <= 523) return { position: anchors.standR, yaw: lerpAuthoredAngle(west, south, (frame - 506) / 17) }
  if (frame <= 565) return { position: sampleStandRoot(626 - frame), yaw: south }
  return { position: anchors.seat, yaw: south }
}

function sampleStandRoot(frame: number): Vec3 {
  if (frame <= 72) return anchors.seat
  if (frame <= 78) return smoothLerp(anchors.seat, anchors.egress1, (frame - 72) / 6)
  if (frame <= 82) return anchors.egress1
  if (frame <= 88) return smoothLerp(anchors.egress1, anchors.egress2, (frame - 82) / 6)
  if (frame <= 92) return anchors.egress2
  if (frame <= 98) return smoothLerp(anchors.egress2, anchors.standR, (frame - 92) / 6)
  return anchors.standR
}

function samplePolyline(points: readonly Vec3[], requestedAlpha: number): Vec3 {
  if (points.length === 0) return [0, 0, 0]
  if (points.length === 1) return points[0]
  const lengths = points.slice(1).map((point, index) => distance(points[index], point))
  const total = lengths.reduce((sum, length) => sum + length, 0)
  let remaining = clamp01(requestedAlpha) * total
  let segment = 0
  while (segment < lengths.length - 1 && remaining > lengths[segment]) {
    remaining -= lengths[segment]
    segment += 1
  }
  return lerp(points[segment], points[segment + 1], lengths[segment] > 0 ? remaining / lengths[segment] : 0)
}

function lerp(start: Vec3, end: Vec3, alpha: number): Vec3 {
  const progress = clamp01(alpha)
  return [
    start[0] + (end[0] - start[0]) * progress,
    start[1] + (end[1] - start[1]) * progress,
    start[2] + (end[2] - start[2]) * progress,
  ]
}

function smoothLerp(start: Vec3, end: Vec3, alpha: number): Vec3 {
  const progress = clamp01(alpha)
  return lerp(start, end, progress * progress * (3 - 2 * progress))
}

function lerpAuthoredAngle(start: number, end: number, alpha: number): number {
  const progress = clamp01(alpha)
  return start + (end - start) * progress
}

function normalized(value: number, start: number, end: number): number {
  return clamp01((value - start) / Math.max(end - start, Number.EPSILON))
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function positiveModulo(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus
}

function distance(left: Vec3, right: Vec3): number {
  return Math.hypot(right[0] - left[0], right[1] - left[1], right[2] - left[2])
}
