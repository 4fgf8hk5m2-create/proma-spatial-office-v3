import { describe, expect, it } from 'vitest'
import { agentAssignments } from '../src/config/agents'

const expectedEnglishNames = new Map([
  ['ceo-chair', 'CEO'],
  ['proma', 'Proma'],
  ['dispatch-scheduler', 'Alex Reed'],
  ['lin', 'Owen Grant'],
  ['yu', 'Riley Shaw'],
  ['song', 'Mason Cole'],
  ['han', 'Avery Blake'],
  ['gu', 'Nolan Hayes'],
  ['he', 'Morgan Price'],
  ['qin', 'Ethan Brooks'],
  ['luo', 'Casey Moore'],
  ['wen', 'Quinn Stone'],
  ['tang', 'Aldric Vane'],
  ['ops-lead', 'Jordan Cross'],
  ['runtime-engineer', 'Taylor Park'],
] as const)

describe('agent English display names', () => {
  it('keeps all 15 formal assignments aligned to the approved mapping', () => {
    expect(agentAssignments).toHaveLength(15)
    expect(new Map(agentAssignments.map((agent) => [agent.id, agent.name]))).toEqual(expectedEnglishNames)
  })

  it('uses unique English-only display names', () => {
    const names = agentAssignments.map((agent) => agent.name)
    expect(new Set(names.map((name) => name.toLocaleLowerCase('en-US'))).size).toBe(names.length)
    for (const name of names) {
      expect(name).toMatch(/^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/)
      expect(name).not.toMatch(/[\u3400-\u9fff]/u)
    }
  })
})
