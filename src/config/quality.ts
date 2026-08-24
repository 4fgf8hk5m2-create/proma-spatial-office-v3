import type { SceneQuality, SceneQualityId } from '../domain/types'

export const sceneQualityPresets: Readonly<Record<SceneQualityId, SceneQuality>> = {
  high: {
    id: 'high', label: '高', dpr: [1, 2], focusedWorkspaceLod: 0, adjacentWorkspaceLod: 1, distantWorkspaceLod: 2,
    maxFullyAnimatedAgents: 24, distantAgentFps: 15, maxDynamicScreens: 6, shadowMode: 'focused',
    contactShadowsInOverview: false, triangleTarget: 300_000, triangleHardLimit: 500_000,
    drawCallTarget: 100, drawCallHardLimit: 150, textureMemoryLimitMb: 128, readOnly: false,
  },
  balanced: {
    id: 'balanced', label: '均衡', dpr: [1, 1.5], focusedWorkspaceLod: 0, adjacentWorkspaceLod: 1, distantWorkspaceLod: 2,
    maxFullyAnimatedAgents: 16, distantAgentFps: 12, maxDynamicScreens: 4, shadowMode: 'active-only',
    contactShadowsInOverview: false, triangleTarget: 240_000, triangleHardLimit: 400_000,
    drawCallTarget: 90, drawCallHardLimit: 140, textureMemoryLimitMb: 112, readOnly: false,
  },
  low: {
    id: 'low', label: '低', dpr: [0.75, 1], focusedWorkspaceLod: 1, adjacentWorkspaceLod: 2, distantWorkspaceLod: 2,
    maxFullyAnimatedAgents: 8, distantAgentFps: 8, maxDynamicScreens: 2, shadowMode: 'off',
    contactShadowsInOverview: false, triangleTarget: 160_000, triangleHardLimit: 280_000,
    drawCallTarget: 75, drawCallHardLimit: 120, textureMemoryLimitMb: 96, readOnly: false,
  },
  'read-only': {
    id: 'read-only', label: '简化只读', dpr: [0.75, 1], focusedWorkspaceLod: 2, adjacentWorkspaceLod: 2, distantWorkspaceLod: 2,
    maxFullyAnimatedAgents: 0, distantAgentFps: 0, maxDynamicScreens: 0, shadowMode: 'off',
    contactShadowsInOverview: false, triangleTarget: 90_000, triangleHardLimit: 140_000,
    drawCallTarget: 60, drawCallHardLimit: 90, textureMemoryLimitMb: 64, readOnly: true,
  },
}

export function chooseSceneQuality(viewportWidth: number, reducedMotion: boolean): SceneQuality {
  if (viewportWidth < 1280) return sceneQualityPresets['read-only']
  if (reducedMotion) return sceneQualityPresets.low
  if (viewportWidth < 1440) return sceneQualityPresets.balanced
  return sceneQualityPresets.high
}
