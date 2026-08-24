import { describe, expect, it } from 'vitest'
import {
  campusPreviewSwitchEnabled,
  createCampusPreviewAssetSet,
  resolveCampusPreviewMode,
  resolvePreviewAssetBaseUrl,
  withCampusPreviewMode,
} from '../src/config/campusPreview'
import { resolveAgentPlacement } from '../src/config/agentPlacements'
import { agentAssignments } from '../src/config/agents'
import { sampleAgentActivity } from '../src/lib/agentActivity'

describe('isolated full-campus preview mode', () => {
  it('keeps production as the default and lets an explicit query override the feature flag', () => {
    expect(resolveCampusPreviewMode('')).toBe('production')
    expect(resolveCampusPreviewMode('', { featureEnabled: true })).toBe('full-campus')
    expect(resolveCampusPreviewMode('?campusPreview=production', { featureEnabled: true })).toBe('production')
    expect(resolveCampusPreviewMode('?campusPreview=full-campus')).toBe('full-campus')
    expect(resolveCampusPreviewMode('?campusPreview=v51')).toBe('full-campus')
    expect(resolveCampusPreviewMode('?campusPreview=v52')).toBe('full-campus')
  })

  it('preserves unrelated query parameters when the development switch changes mode', () => {
    expect(withCampusPreviewMode('?quality=high', 'full-campus')).toBe('?quality=high&campusPreview=full-campus')
    expect(withCampusPreviewMode('?quality=high&campusPreview=full', 'production')).toBe('?quality=high&campusPreview=production')
    expect(campusPreviewSwitchEnabled('production', {}, false)).toBe(false)
    expect(campusPreviewSwitchEnabled('production', { switchEnabled: '1' }, false)).toBe(true)
    expect(campusPreviewSwitchEnabled('full-campus', {}, false)).toBe(true)
  })

  it('routes staging assets without replacing any production /assets/3d URL', () => {
    const assets = createCampusPreviewAssetSet('/preview-staging/')
    expect(assets).toEqual({
      manifest: '/preview-staging/campus-v51/runs/20260821T100000Z/3d-asset-manifest.json',
      agentManifest: '/preview-staging/agent-v52/runs/20260820T092000Z/manifest.json',
      campusEnvironment: '/preview-staging/campus-v51/runs/20260821T100000Z/optimized/campus_environment.glb',
      workstationFurnitureKit: '/preview-staging/campus-v51/runs/20260821T100000Z/optimized/workstation_furniture_kit.glb',
      departmentHeroProps: '/preview-staging/campus-v51/runs/20260821T100000Z/optimized/department_hero_props.glb',
      agentBase: '/preview-staging/agent-v52/runs/20260820T092000Z/optimized/agent_base.glb',
    })
    expect(Object.values(assets).every((url) => !url.startsWith('/assets/3d/'))).toBe(true)
  })

  it('prefixes campus assets with the GitHub Pages base path', () => {
    expect(resolvePreviewAssetBaseUrl(undefined, { prod: true, baseUrl: '/proma-spatial-office-v3/' })).toBe(
      '/proma-spatial-office-v3/campus-preview',
    )
    expect(resolvePreviewAssetBaseUrl('campus-preview', { prod: true, baseUrl: '/proma-spatial-office-v3/' })).toBe(
      '/proma-spatial-office-v3/campus-preview',
    )
  })
})

describe('full-campus walking policy', () => {
  it('keeps all three audited routes while Avery waits seated for a lifecycle event', () => {
    const walkers = agentAssignments.filter((assignment) => assignment.pose === 'walk')
    expect(walkers.map(({ id }) => id)).toEqual(['proma', 'han', 'tang'])
    for (const walker of walkers) {
      const placement = resolveAgentPlacement(walker)
      expect(placement.route.found).toBe(true)
      expect(placement.route.points.length).toBeGreaterThanOrEqual(3)
    }
    expect(sampleAgentActivity('han', null)?.stage).toBe('seated')
    expect(sampleAgentActivity('han', 3)?.stage).not.toBe('seated')
    expect(sampleAgentActivity('proma', 3)).toBeNull()
    expect(sampleAgentActivity('tang', 3)).toBeNull()
  })
})
