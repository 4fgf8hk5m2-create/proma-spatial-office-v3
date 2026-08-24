import { create } from 'zustand'
import { agentAssignmentById } from '../config/agents'
import { AVERY_LIFECYCLE_EVENT_DURATION_SECONDS } from '../config/agentActivities'
import { chooseSceneQuality } from '../config/quality'
import { campusAgentForProfile, commandProfileForWorkspace } from '../config/workspaceProfiles'
import { workstationById } from '../config/workstations'
import type { FocusId, SceneQualityId, Vec3, WorkspaceId, WorkstationId } from '../domain'

export type ModalType = 'board' | 'worldmonitor' | 'terminal' | 'decision' | 'meeting' | 'seat' | 'operations' | null
export type ModalSource = 'screen' | 'workstation' | 'agent' | 'hud'
export type ModalContext = Readonly<{
  source: ModalSource
  workspaceId?: WorkspaceId
  workstationId?: WorkstationId
  agentId?: string
}>

type SceneStore = {
  focus: FocusId
  selectedAgentId: string | null
  selectedAgentPosition: Vec3 | null
  selectedWorkstationId: WorkstationId | null
  night: boolean
  showGrid: boolean
  qualityId: SceneQualityId
  cameraResetToken: number
  modal: ModalType
  modalContext: ModalContext | null
  leftDrawerOpen: boolean
  rightDrawerOpen: boolean
  agentActivityTriggerTokens: Readonly<Record<string, number>>
  agentActivityStartedAtMs: Readonly<Record<string, number>>
  setFocus: (focus: FocusId) => void
  focusWorkspace: (workspaceId: WorkspaceId) => void
  selectAgent: (agentId: string | null) => void
  selectAgentAt: (agentId: string | null, worldPosition?: Vec3 | null) => void
  selectWorkstation: (workstationId: WorkstationId | null) => void
  activateWorkstation: (workstationId: WorkstationId) => void
  setNight: (night: boolean) => void
  toggleNight: () => void
  toggleGrid: () => void
  setQuality: (qualityId: SceneQualityId) => void
  chooseQuality: (width: number, reducedMotion: boolean) => void
  openModal: (modal: Exclude<ModalType, null>, context?: ModalContext) => void
  closeModal: () => void
  setLeftDrawerOpen: (open: boolean) => void
  setRightDrawerOpen: (open: boolean) => void
  resetCamera: () => void
  returnToOverview: () => void
  triggerAgentActivity: (agentId: string) => void
}

export const useSceneStore = create<SceneStore>((set) => ({
  focus: 'overview',
  selectedAgentId: null,
  selectedAgentPosition: null,
  selectedWorkstationId: null,
  night: false,
  showGrid: false,
  qualityId: 'high',
  cameraResetToken: 0,
  modal: null,
  modalContext: null,
  leftDrawerOpen: false,
  rightDrawerOpen: false,
  agentActivityTriggerTokens: {},
  agentActivityStartedAtMs: {},
  setFocus: (focus) => set({ focus, selectedAgentId: null, selectedWorkstationId: null, rightDrawerOpen: false }),
  focusWorkspace: (focus) => set((state) => ({
    focus,
    selectedAgentId: commandProfileForWorkspace(focus),
    selectedAgentPosition: null,
    selectedWorkstationId: null,
    rightDrawerOpen: false,
    cameraResetToken: state.focus === focus ? state.cameraResetToken + 1 : state.cameraResetToken,
  })),
  selectAgent: (requestedId) => set((state) => {
    const campusId = requestedId
      ? (agentAssignmentById.has(requestedId) ? requestedId : campusAgentForProfile(requestedId))
      : null
    const selectedAgentId = campusId ?? requestedId
    const assignment = selectedAgentId ? agentAssignmentById.get(selectedAgentId) : null
    const alreadySelected = Boolean(requestedId) && (
      state.selectedAgentId === selectedAgentId
      || state.selectedAgentId === requestedId
    )
    return {
      selectedAgentId,
      selectedAgentPosition: null,
      selectedWorkstationId: assignment?.workstationId ?? null,
      focus: assignment?.workspaceId ?? state.focus,
      rightDrawerOpen: Boolean(selectedAgentId),
      modal: null,
      modalContext: null,
      cameraResetToken: alreadySelected ? state.cameraResetToken + 1 : state.cameraResetToken,
    }
  }),
  selectAgentAt: (selectedAgentId, selectedAgentPosition = null) => set((state) => {
    const assignment = selectedAgentId ? agentAssignmentById.get(selectedAgentId) : null
    return {
      selectedAgentId,
      selectedAgentPosition: assignment && selectedAgentPosition ? selectedAgentPosition : null,
      selectedWorkstationId: assignment?.workstationId ?? null,
      focus: assignment?.workspaceId ?? state.focus,
      rightDrawerOpen: Boolean(selectedAgentId),
      modal: null,
      modalContext: null,
      cameraResetToken: selectedAgentId && state.selectedAgentId === selectedAgentId
        ? state.cameraResetToken + 1
        : state.cameraResetToken,
    }
  }),
  selectWorkstation: (selectedWorkstationId) => set({ selectedWorkstationId }),
  activateWorkstation: (workstationId) => set((state) => {
    const workstation = workstationById.get(workstationId)
    if (!workstation) return state
    const agentId = workstation.occupancy.agentId ?? null
    return {
      focus: workstation.workspaceId,
      selectedWorkstationId: workstation.id,
      selectedAgentId: agentId,
      selectedAgentPosition: null,
      rightDrawerOpen: false,
      modal: agentId ? 'terminal' : 'seat',
      modalContext: {
        source: 'workstation',
        workspaceId: workstation.workspaceId,
        workstationId: workstation.id,
        ...(agentId ? { agentId } : {}),
      },
    }
  }),
  setNight: (night) => set({ night }),
  toggleNight: () => set((state) => ({ night: !state.night })),
  toggleGrid: () => set((state) => ({ showGrid: !state.showGrid })),
  setQuality: (qualityId) => set({ qualityId }),
  chooseQuality: (width, reducedMotion) => set({ qualityId: chooseSceneQuality(width, reducedMotion).id }),
  openModal: (modal, modalContext = { source: 'hud' }) => set({ modal, modalContext }),
  closeModal: () => set({ modal: null, modalContext: null }),
  setLeftDrawerOpen: (leftDrawerOpen) => set({ leftDrawerOpen }),
  setRightDrawerOpen: (rightDrawerOpen) => set({ rightDrawerOpen }),
  resetCamera: () => set((state) => ({
    focus: 'overview',
    selectedAgentId: null,
    selectedAgentPosition: null,
    selectedWorkstationId: null,
    modal: null,
    modalContext: null,
    leftDrawerOpen: false,
    rightDrawerOpen: false,
    cameraResetToken: state.cameraResetToken + 1,
  })),
  returnToOverview: () => set((state) => ({
    focus: 'overview',
    selectedAgentId: null,
    selectedAgentPosition: null,
    selectedWorkstationId: null,
    modal: null,
    modalContext: null,
    leftDrawerOpen: false,
    rightDrawerOpen: false,
    cameraResetToken: state.cameraResetToken + 1,
  })),
  triggerAgentActivity: (agentId) => set((state) => {
    const now = Date.now()
    const startedAt = state.agentActivityStartedAtMs[agentId]
    if (startedAt !== undefined && now - startedAt < AVERY_LIFECYCLE_EVENT_DURATION_SECONDS * 1000) {
      return state
    }
    return {
      agentActivityTriggerTokens: {
        ...state.agentActivityTriggerTokens,
        [agentId]: (state.agentActivityTriggerTokens[agentId] ?? 0) + 1,
      },
      agentActivityStartedAtMs: {
        ...state.agentActivityStartedAtMs,
        [agentId]: now,
      },
    }
  }),
}))
