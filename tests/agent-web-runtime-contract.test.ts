import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  AVERY_LIFECYCLE_EVENT_START_FRAME,
  AVERY_LIFECYCLE_V50,
} from '../src/config/agentActivities'
import { sceneQualityPresets } from '../src/config/quality'
import { clipForPose, sampleAgentActivity } from '../src/lib/agentActivity'

const contract = JSON.parse(readFileSync(
  new URL('../scripts/assets/v51/agent-v51-contract.json', import.meta.url),
  'utf8',
)) as {
  clips: Record<string, 'repeat' | 'once'>
  budgets: { maxFullyAnimatedAgents: number }
}

describe('agent v51 R3F runtime policy', () => {
  it('keeps the high-quality fully animated budget at 24', () => {
    expect(sceneQualityPresets.high.maxFullyAnimatedAgents).toBe(contract.budgets.maxFullyAnimatedAgents)
  })

  it('maps every stable pose to the contract repeat policy', () => {
    const selections = [
      clipForPose('idle'),
      clipForPose('walk'),
      clipForPose('sit'),
      clipForPose('type'),
      clipForPose('talk'),
    ]
    for (const selection of selections) {
      expect(selection.loop).toBe(contract.clips[selection.name])
    }
  })

  it('maps StandUp and SitDown to clamped one-shot actions', () => {
    const secondsAtFrame = (frame: number) => (
      frame - AVERY_LIFECYCLE_EVENT_START_FRAME
    ) / AVERY_LIFECYCLE_V50.fps
    const standUp = sampleAgentActivity(
      AVERY_LIFECYCLE_V50.agentId,
      secondsAtFrame(AVERY_LIFECYCLE_V50.phaseFrames.standUp),
    )
    const sitDown = sampleAgentActivity(
      AVERY_LIFECYCLE_V50.agentId,
      secondsAtFrame(AVERY_LIFECYCLE_V50.phaseFrames.sitDown),
    )
    expect(standUp?.clip).toMatchObject({ name: 'StandUp', loop: contract.clips.StandUp })
    expect(sitDown?.clip).toMatchObject({ name: 'SitDown', loop: contract.clips.SitDown })
  })
})
