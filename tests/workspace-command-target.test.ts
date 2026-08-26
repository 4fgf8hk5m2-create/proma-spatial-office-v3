import { beforeEach, describe, expect, it } from 'vitest'

import { agentAssignmentById } from '../src/config/agents'
import { WORKSPACE_IDS, type WorkspaceId } from '../src/domain/types'
import {
  commandProfileForCampusAgent,
  commandProfileForWorkspace,
  isPersonnelRowSelected,
  liveFocusProfileId,
  resolveLiveCommandTarget,
  CAMPUS_LEAD_PROFILES,
  WORKSPACE_COMMAND_PROFILES,
  workspaceIdForProfile,
} from '../src/config/workspaceProfiles'
import { useSceneStore } from '../src/state/sceneStore'

const MAPPED: ReadonlyArray<readonly [WorkspaceId, string]> = [
  ['situation', 'sitpmv1'],
  ['portrait', 'personpmv1'],
  ['institution', 'instpmv1'],
  ['kreport', 'kreportpmv1'],
  ['operations', 'opsv1'],
]

beforeEach(() => {
  useSceneStore.setState(useSceneStore.getInitialState(), true)
})

describe('workspace command mapping', () => {
  it('binds only the five research/ops floors to Bot profiles', () => {
    expect(WORKSPACE_COMMAND_PROFILES).toEqual({
      situation: 'sitpmv1',
      portrait: 'personpmv1',
      institution: 'instpmv1',
      kreport: 'kreportpmv1',
      operations: 'opsv1',
    })
    for (const workspaceId of WORKSPACE_IDS) {
      const mapped = commandProfileForWorkspace(workspaceId)
      const expected = MAPPED.find(([id]) => id === workspaceId)?.[1] ?? null
      expect(mapped).toBe(expected)
    }
  })

  it('focusing a mapped workspace sets personnel/command focus without opening inspector or a desk', () => {
    useSceneStore.setState({
      selectedAgentId: 'han',
      selectedAgentPosition: [6.8, 0.1, -9.9],
      selectedWorkstationId: 'portrait-ws-02',
      rightDrawerOpen: true,
    })
    useSceneStore.getState().focusWorkspace('situation')
    const state = useSceneStore.getState()
    expect(state.focus).toBe('situation')
    expect(state.selectedAgentId).toBe('sitpmv1')
    expect(state.selectedAgentPosition).toBeNull()
    expect(state.selectedWorkstationId).toBeNull()
    expect(state.rightDrawerOpen).toBe(false)
    expect(agentAssignmentById.has('sitpmv1')).toBe(false)
  })

  it('unmapped floors clear the live target so the dock cannot send', () => {
    useSceneStore.getState().focusWorkspace('situation')
    useSceneStore.getState().focusWorkspace('ceo')
    expect(useSceneStore.getState().selectedAgentId).toBeNull()
    expect(resolveLiveCommandTarget(useSceneStore.getState().selectedAgentId)).toBeNull()
    useSceneStore.getState().focusWorkspace('qa')
    expect(useSceneStore.getState().selectedAgentId).toBeNull()
    useSceneStore.getState().focusWorkspace('dispatch')
    expect(useSceneStore.getState().selectedAgentId).toBeNull()
    useSceneStore.getState().focusWorkspace('extension-a')
    expect(useSceneStore.getState().selectedAgentId).toBeNull()
  })

  it('resolves the live dock target from a Hermes profile and never from a campus agent id', () => {
    expect(resolveLiveCommandTarget('sitpmv1')).toBe('sitpmv1')
    expect(resolveLiveCommandTarget('opsv1')).toBe('opsv1')
    expect(resolveLiveCommandTarget('test11')).toBe('test11')
    expect(resolveLiveCommandTarget(null)).toBeNull()
    expect(resolveLiveCommandTarget('han')).toBe('rocketv1')
    expect(resolveLiveCommandTarget('yu')).toBe('scoutv1')
    expect(resolveLiveCommandTarget('tang')).toBe('analystv1')
    expect(resolveLiveCommandTarget('proma')).toBeNull()
    expect(resolveLiveCommandTarget('runtime-engineer')).toBe('test11')
  })

  it('maps only the five Skill Lead campus actors onto Bot profiles', () => {
    expect(CAMPUS_LEAD_PROFILES).toEqual({
      'ceo-chair': 'default',
      lin: 'sitpmv1',
      song: 'personpmv1',
      gu: 'instpmv1',
      qin: 'kreportpmv1',
      'ops-lead': 'opsv1',
    })
    expect(commandProfileForCampusAgent('lin')).toBe('sitpmv1')
    expect(commandProfileForCampusAgent('song')).toBe('personpmv1')
    expect(commandProfileForCampusAgent('ops-lead')).toBe('opsv1')
    expect(commandProfileForCampusAgent('yu')).toBe('scoutv1')
    expect(commandProfileForCampusAgent('han')).toBe('rocketv1')
    expect(workspaceIdForProfile('sitpmv1')).toBe('situation')
    expect(workspaceIdForProfile('default')).toBe('ceo')
    expect(workspaceIdForProfile('scoutv1')).toBe('situation')
    expect(workspaceIdForProfile('xv1')).toBe('qa')
    expect(workspaceIdForProfile('test11')).toBe('operations')
    expect(resolveLiveCommandTarget('lin')).toBe('sitpmv1')
    expect(resolveLiveCommandTarget('qin')).toBe('kreportpmv1')
    expect(liveFocusProfileId('lin')).toBe('sitpmv1')
    expect(liveFocusProfileId('yu')).toBe('scoutv1')
    expect(isPersonnelRowSelected('sitpmv1', 'lin')).toBe(true)
    expect(isPersonnelRowSelected('scoutv1', 'yu')).toBe(true)
    expect(isPersonnelRowSelected('sitpmv1', 'yu')).toBe(false)
    expect(isPersonnelRowSelected('test11', 'tang')).toBe(false)
    expect(isPersonnelRowSelected('analystv1', 'tang')).toBe(true)
  })

  it('keeps a 3D Skill Lead click on that actor while the dock follows the Bot', () => {
    useSceneStore.getState().selectAgentAt('lin', [-3, 0.16, -4.7])
    const state = useSceneStore.getState()
    expect(state.selectedAgentId).toBe('lin')
    expect(state.selectedAgentPosition).toEqual([-3, 0.16, -4.7])
    expect(state.focus).toBe('situation')
    expect(state.rightDrawerOpen).toBe(true)
    expect(resolveLiveCommandTarget(state.selectedAgentId)).toBe('sitpmv1')
    expect(isPersonnelRowSelected('sitpmv1', state.selectedAgentId)).toBe(true)
  })

  it('maps leftover seated workers onto remaining Bots without moving desks', () => {
    expect(commandProfileForCampusAgent('he')).toBe('collectv1')
    expect(commandProfileForCampusAgent('luo')).toBe('writev1')
    expect(commandProfileForCampusAgent('wen')).toBe('xv1')
    expect(commandProfileForCampusAgent('tang')).toBe('analystv1')
    expect(commandProfileForCampusAgent('runtime-engineer')).toBe('test11')
    expect(commandProfileForCampusAgent('dispatch-scheduler')).toBeNull()
    useSceneStore.getState().selectAgentAt('han', [6.8, 0.1, -9.9])
    const state = useSceneStore.getState()
    expect(state.selectedAgentId).toBe('han')
    expect(state.focus).toBe('portrait')
    expect(state.selectedWorkstationId).toBe('portrait-ws-02')
    expect(resolveLiveCommandTarget('han')).toBe('rocketv1')
    expect(isPersonnelRowSelected('rocketv1', 'han')).toBe(true)
  })

  it('follows the campus twin when selecting a mapped personnel profile', () => {
    useSceneStore.getState().selectAgent('sitpmv1')
    const sit = useSceneStore.getState()
    expect(sit.selectedAgentId).toBe('lin')
    expect(sit.focus).toBe('situation')
    expect(sit.selectedWorkstationId).toBe('situation-ws-01')
    expect(sit.rightDrawerOpen).toBe(true)
    expect(resolveLiveCommandTarget(sit.selectedAgentId)).toBe('sitpmv1')

    useSceneStore.getState().selectAgent('default')
    const ceo = useSceneStore.getState()
    expect(ceo.selectedAgentId).toBe('ceo-chair')
    expect(ceo.focus).toBe('ceo')
    expect(ceo.selectedWorkstationId).toBe('ceo-ws-01')
    expect(resolveLiveCommandTarget(ceo.selectedAgentId)).toBe('default')

    useSceneStore.getState().selectAgent('test11')
    const sandbox = useSceneStore.getState()
    expect(sandbox.selectedAgentId).toBe('runtime-engineer')
    expect(sandbox.focus).toBe('operations')
    expect(sandbox.selectedWorkstationId).toBe('operations-ws-02')
    expect(resolveLiveCommandTarget(sandbox.selectedAgentId)).toBe('test11')
  })
})
