import { beforeEach, describe, expect, it } from 'vitest'

import { agentAssignments } from '../src/config/agents'
import { FULL_CAMPUS_PREVIEW_SCREENS } from '../src/config/campusPreview'
import { commandProfileForWorkspace } from '../src/config/workspaceProfiles'
import { workstations } from '../src/config/workstations'
import { useSceneStore } from '../src/state/sceneStore'

beforeEach(() => {
  useSceneStore.setState(useSceneStore.getInitialState(), true)
})

describe('scene interaction state contract', () => {
  it('maps all eight department screens to their own workspace context', () => {
    expect(FULL_CAMPUS_PREVIEW_SCREENS).toHaveLength(8)
    for (const screen of FULL_CAMPUS_PREVIEW_SCREENS) {
      useSceneStore.getState().focusWorkspace(screen.workspaceId)
      useSceneStore.getState().openModal(screen.modal, {
        source: 'screen',
        workspaceId: screen.workspaceId,
      })
      const state = useSceneStore.getState()
      expect(state.focus).toBe(screen.workspaceId)
      expect(state.modal).toBe(screen.modal)
      expect(state.modalContext).toEqual({ source: 'screen', workspaceId: screen.workspaceId })
      expect(state.selectedAgentId).toBe(commandProfileForWorkspace(screen.workspaceId))
      expect(state.selectedWorkstationId).toBeNull()
      expect(state.rightDrawerOpen).toBe(false)
      state.closeModal()
    }
  })

  it('atomically opens all occupied and idle workstation interactions', () => {
    expect(workstations).toHaveLength(55)
    for (const workstation of workstations) {
      useSceneStore.setState({ selectedAgentId: 'han', rightDrawerOpen: true })
      useSceneStore.getState().activateWorkstation(workstation.id)
      const state = useSceneStore.getState()
      const expectedAgentId = workstation.occupancy.agentId ?? null
      expect(state.focus).toBe(workstation.workspaceId)
      expect(state.selectedWorkstationId).toBe(workstation.id)
      expect(state.selectedAgentId).toBe(expectedAgentId)
      expect(state.selectedAgentPosition).toBeNull()
      expect(state.rightDrawerOpen).toBe(false)
      expect(state.modal).toBe(expectedAgentId ? 'terminal' : 'seat')
      expect(state.modalContext).toEqual({
        source: 'workstation',
        workspaceId: workstation.workspaceId,
        workstationId: workstation.id,
        ...(expectedAgentId ? { agentId: expectedAgentId } : {}),
      })
    }
  })

  it('selects every agent at a runtime position and resets repeated focus', () => {
    for (const [index, agent] of agentAssignments.entries()) {
      const position = [index, 0.1, -index] as const
      useSceneStore.getState().selectAgentAt(agent.id, position)
      const selected = useSceneStore.getState()
      expect(selected.selectedAgentId).toBe(agent.id)
      expect(selected.selectedAgentPosition).toEqual(position)
      expect(selected.selectedWorkstationId).toBe(agent.workstationId)
      expect(selected.focus).toBe(agent.workspaceId)
      expect(selected.rightDrawerOpen).toBe(true)

      const resetToken = selected.cameraResetToken
      selected.selectAgentAt(agent.id, position)
      expect(useSceneStore.getState().cameraResetToken).toBe(resetToken + 1)
    }
  })

  it('returns to overview atomically without touching lifecycle triggers', () => {
    useSceneStore.setState({
      focus: 'portrait',
      selectedAgentId: 'han',
      selectedAgentPosition: [6.8, 0.1, -9.9],
      selectedWorkstationId: 'portrait-ws-02',
      modal: 'terminal',
      modalContext: { source: 'agent', workspaceId: 'portrait', agentId: 'han' },
      leftDrawerOpen: true,
      rightDrawerOpen: true,
      cameraResetToken: 4,
      agentActivityTriggerTokens: { han: 3 },
    })
    useSceneStore.getState().returnToOverview()
    const state = useSceneStore.getState()
    expect(state.focus).toBe('overview')
    expect(state.selectedAgentId).toBeNull()
    expect(state.selectedAgentPosition).toBeNull()
    expect(state.selectedWorkstationId).toBeNull()
    expect(state.modal).toBeNull()
    expect(state.modalContext).toBeNull()
    expect(state.leftDrawerOpen).toBe(false)
    expect(state.rightDrawerOpen).toBe(false)
    expect(state.cameraResetToken).toBe(5)
    expect(state.agentActivityTriggerTokens).toEqual({ han: 3 })
  })
})
