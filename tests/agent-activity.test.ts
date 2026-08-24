import { describe, expect, it } from 'vitest'

import {
  AVERY_LIFECYCLE_EVENT_DURATION_SECONDS,
  AVERY_LIFECYCLE_EVENT_START_FRAME,
  AVERY_LIFECYCLE_V50,
  AVERY_LIFECYCLE_V50_ROUTE_POINTS,
} from '../src/config/agentActivities'
import { auditedAgentRouteByAgentId } from '../src/config/agentRoutes'
import { sampleAgentActivity } from '../src/lib/agentActivity'
import { useSceneStore } from '../src/state/sceneStore'

const { fps, cycleFrames, phaseFrames, anchors } = AVERY_LIFECYCLE_V50
const secondsAtFrame = (frame: number) => (frame - AVERY_LIFECYCLE_EVENT_START_FRAME) / fps

function expectVectorClose(actual: readonly number[], expected: readonly number[], digits = 8) {
  expect(actual).toHaveLength(expected.length)
  actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index], digits))
}

describe('Avery lifecycle v50', () => {
  it('increments one explicit trigger token and rejects duplicate running events', () => {
    useSceneStore.setState({ agentActivityTriggerTokens: {}, agentActivityStartedAtMs: {} })
    expect(useSceneStore.getState().agentActivityTriggerTokens.han).toBeUndefined()
    useSceneStore.getState().triggerAgentActivity('han')
    expect(useSceneStore.getState().agentActivityTriggerTokens.han).toBe(1)
    useSceneStore.getState().triggerAgentActivity('han')
    expect(useSceneStore.getState().agentActivityTriggerTokens.han).toBe(1)
    useSceneStore.setState({
      agentActivityStartedAtMs: {
        han: Date.now() - AVERY_LIFECYCLE_EVENT_DURATION_SECONDS * 1000 - 1,
      },
    })
    useSceneStore.getState().triggerAgentActivity('han')
    expect(useSceneStore.getState().agentActivityTriggerTokens.han).toBe(2)
  })

  it('stays seated until an event, then matches the approved Blender state sequence once', () => {
    const markers = [
      [phaseFrames.standUp, 'stand_up'],
      [phaseFrames.standingDeparture, 'standing_departure'],
      [phaseFrames.walk, 'walk'],
      [phaseFrames.standingReturn, 'standing_return'],
      [phaseFrames.sitDown, 'sit_down'],
      [phaseFrames.seatedReturn, 'seated'],
    ] as const

    expect(cycleFrames).toBe(620)
    expect(fps).toBe(30)
    expect(sampleAgentActivity('han', null)?.stage).toBe('seated')
    for (const [frame, stage] of markers) {
      const sample = sampleAgentActivity('han', secondsAtFrame(frame))
      expect(sample?.frame).toBeCloseTo(frame, 8)
      expect(sample?.stage).toBe(stage)
    }
    expect(markers.map(([, stage]) => stage)).toEqual([
      'stand_up', 'standing_departure', 'walk', 'standing_return', 'sit_down', 'seated',
    ])
  })

  it('uses one-shot clamped transition policies and repeating stable clips', () => {
    const standUp = sampleAgentActivity('han', secondsAtFrame(phaseFrames.standUp))!
    const sitDown = sampleAgentActivity('han', secondsAtFrame(phaseFrames.sitDown))!
    const seated = sampleAgentActivity('han', null)!
    const walking = sampleAgentActivity('han', secondsAtFrame(phaseFrames.walk))!

    expect(standUp.clip).toMatchObject({ name: 'StandUp', loop: 'once' })
    expect(sitDown.clip).toMatchObject({ name: 'SitDown', loop: 'once' })
    expect(standUp.clip.timeScale).toBeCloseTo(5 / 7, 8)
    expect(sitDown.clip.timeScale).toBeCloseTo(5 / 7, 8)
    expect(seated.clip).toMatchObject({ name: 'Sit', loop: 'repeat', timeScale: 1 })
    expect(walking.clip).toMatchObject({ name: 'Walk', loop: 'repeat', timeScale: 1 })
  })

  it('reuses the v49 path id and all audited portrait lane points in both directions', () => {
    const audited = auditedAgentRouteByAgentId.get('han')!
    expect(AVERY_LIFECYCLE_V50.pathId).toBe(audited.pathId)
    expect(AVERY_LIFECYCLE_V50_ROUTE_POINTS).toEqual(audited.waypoints.map(({ position }) => position))

    const [north, mid, south] = AVERY_LIFECYCLE_V50_ROUTE_POINTS
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(167))!.position, south)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(233.5))!.position, mid)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(300))!.position, north)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(313))!.position, north)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(379.5))!.position, mid)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(446))!.position, south)
  })

  it('starts at the seat, passes STAND_R, returns once and then remains seated', () => {
    expectVectorClose(sampleAgentActivity('han', null)!.position, anchors.seat)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(102))!.position, anchors.standR)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(505))!.position, anchors.standR)

    const boundaries = [72, 78, 82, 88, 92, 98, 102, 114, 127, 140, 154, 167, 300, 313, 446, 459, 473, 486, 505, 523, 524, 528, 534, 538, 544, 548, 554, 565]
    const epsilonSeconds = 1e-5
    for (const frame of boundaries) {
      const boundary = secondsAtFrame(frame)
      const before = sampleAgentActivity('han', boundary - epsilonSeconds)!.position
      const after = sampleAgentActivity('han', boundary + epsilonSeconds)!.position
      expect(Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]), `frame ${frame}`).toBeLessThan(0.002)
    }

    const completed = sampleAgentActivity('han', AVERY_LIFECYCLE_EVENT_DURATION_SECONDS)!
    const muchLater = sampleAgentActivity('han', AVERY_LIFECYCLE_EVENT_DURATION_SECONDS + 100)!
    expect(completed.stage).toBe('seated')
    expect(muchLater.stage).toBe('seated')
    expectVectorClose(completed.position, anchors.seat)
    expectVectorClose(muchLater.position, anchors.seat)
  })

  it('matches the repaired linear root turns and seat-to-STAND_R transition frames', () => {
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(72))!.position, anchors.seat)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(78))!.position, anchors.egress1)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(82))!.position, anchors.egress1)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(88))!.position, anchors.egress2)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(92))!.position, anchors.egress2)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(98))!.position, anchors.standR)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(102))!.position, anchors.standR)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(127))!.position, anchors.laneJoin)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(528))!.position, anchors.standR)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(534))!.position, anchors.egress2)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(538))!.position, anchors.egress2)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(544))!.position, anchors.egress1)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(548))!.position, anchors.egress1)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(554))!.position, anchors.seat)
    expectVectorClose(sampleAgentActivity('han', secondsAtFrame(565))!.position, anchors.seat)

    expect(sampleAgentActivity('han', secondsAtFrame(108.5))!.targetYaw).toBeCloseTo(-Math.PI / 4, 8)
    expect(sampleAgentActivity('han', secondsAtFrame(133.5))!.targetYaw).toBeCloseTo(-Math.PI / 4, 8)
    expect(sampleAgentActivity('han', secondsAtFrame(160.5))!.targetYaw).toBeCloseTo(-Math.PI / 2, 8)
    expect(sampleAgentActivity('han', secondsAtFrame(306.5))!.targetYaw).toBeCloseTo(-Math.PI * 1.5, 8)
    expect(sampleAgentActivity('han', secondsAtFrame(452.5))!.targetYaw).toBeCloseTo(-Math.PI * 1.5, 8)
    expect(sampleAgentActivity('han', secondsAtFrame(479.5))!.targetYaw).toBeCloseTo(-Math.PI * 1.25, 8)
    expect(sampleAgentActivity('han', secondsAtFrame(514.5))!.targetYaw).toBeCloseTo(-Math.PI * 1.75, 8)
  })

  it('pins reduced-motion rendering to the seated state at every elapsed time', () => {
    for (const elapsed of [0, 2.1, 7.7, 18.2, 999]) {
      const sample = sampleAgentActivity('han', elapsed, true)!
      expect(sample.stage).toBe('seated')
      expect(sample.displayState).toBe('seated')
      expect(sample.clip).toMatchObject({ name: 'Sit', loop: 'repeat', timeScale: 1 })
      expect(sample.speedFactor).toBe(0)
      expectVectorClose(sample.position, anchors.seat)
    }
  })

  it('is deterministic across focused and instanced consumers and leaves other walkers unchanged', () => {
    const elapsed = 8.375
    expect(sampleAgentActivity('han', elapsed)).toEqual(sampleAgentActivity('han', elapsed))
    expect(sampleAgentActivity('proma', elapsed)).toBeNull()
    expect(sampleAgentActivity('tang', elapsed)).toBeNull()
  })
})
