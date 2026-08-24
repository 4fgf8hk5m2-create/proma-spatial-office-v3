import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { auditAgentGlb } from '../scripts/assets/v51/agent-contract.mjs'

const projectRoot = path.resolve(import.meta.dirname, '..')
const contract = JSON.parse(await readFile(
  path.join(projectRoot, 'scripts/assets/v51/agent-v51-contract.json'),
  'utf8',
))

function passingFixture() {
  const names = [
    'root', 'pelvis', 'spine', 'chest', 'neck', 'head',
    'upper_arm.L', 'upper_arm.R', 'forearm.L', 'forearm.R', 'hand.L', 'hand.R',
    'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R',
  ]
  const nodes = [
    { name: 'ROOT_AGENT_VISUAL', children: [1, 20, 21, 22, 23, 24] },
    { name: 'RIG_AGENT_BASE', children: names.map((_, index) => index + 2) },
    ...names.map((name) => ({ name })),
    { name: 'LOD0_GEO_AGENT_MAIN', mesh: 0, skin: 0 },
    { name: 'ANCHOR_AGENT_FEET' },
    { name: 'ANCHOR_AGENT_HEAD' },
    { name: 'ANCHOR_AGENT_LABEL' },
    { name: 'ANCHOR_AGENT_LOOK' },
  ]
  const binary = Buffer.alloc(40)
  new Float32Array(binary.buffer, binary.byteOffset, 10).set([
    0, 1,
    0, 0, 0, 1,
    0, 0, 0, 1,
  ])
  const clips = Object.keys(contract.clips).map((name) => ({
    name,
    samplers: [{ input: 0, output: 1, interpolation: 'LINEAR' }],
    channels: [{ sampler: 0, target: { node: 7, path: 'rotation' } }],
  }))
  return {
    bytes: 1024,
    binary,
    document: {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes,
      skins: [{ joints: names.map((_, index) => index + 2), skeleton: 2 }],
      meshes: [{ primitives: [{
        attributes: { POSITION: 2, JOINTS_0: 3, WEIGHTS_0: 4 },
        indices: 2,
        material: 0,
      }] }],
      materials: [{ name: 'MAT_VIOLET' }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR' },
        { bufferView: 1, componentType: 5126, count: 2, type: 'VEC4' },
        { componentType: 5123, count: 24000, type: 'SCALAR' },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 8 },
        { buffer: 0, byteOffset: 8, byteLength: 32 },
      ],
      buffers: [{ byteLength: 40 }],
      animations: clips,
    },
  }
}

describe('agent v51 web asset contract', () => {
  it('accepts one weighted mesh, the 18 required bones and the exact seven clips', () => {
    const report = auditAgentGlb(passingFixture(), contract, 'source')
    expect(report.ok).toBe(true)
    expect(report.summary).toMatchObject({
      bones: 18,
      skinnedMeshNodes: 1,
      rigidMeshNodes: 0,
      materials: 1,
      drawCallsPerAvatar: 1,
      drawCallsAt24Agents: 24,
      triangles: 8000,
    })
  })

  it('rejects a rigid character part and a track on AvatarRoot', () => {
    const fixture = passingFixture()
    fixture.document.nodes[0].children.push(25)
    fixture.document.nodes.push({ name: 'BAD_RIGID_PART', mesh: 0 })
    fixture.document.animations[0].channels.push({
      sampler: 0,
      target: { node: 0, path: 'translation' },
    })
    const report = auditAgentGlb(fixture, contract, 'source')
    expect(report.ok).toBe(false)
    expect(report.failures.join('\n')).toContain('geometry.no_rigid_character_parts')
    expect(report.failures.join('\n')).toContain('animation.avatar_root_has_no_tracks')
  })

  it('encodes stable clips as repeat and transitions as one-shot', () => {
    expect(contract.clips).toEqual({
      Idle: 'repeat',
      Walk: 'repeat',
      Sit: 'repeat',
      Type: 'repeat',
      Talk: 'repeat',
      SitDown: 'once',
      StandUp: 'once',
    })
  })
})
