import type { Vec3, WorkspaceId } from '../domain'

export const CAMPUS_PREVIEW_QUERY_PARAM = 'campusPreview'

export type CampusPreviewMode = 'production' | 'full-campus'

export interface CampusPreviewEnvironment {
  readonly featureEnabled?: string | boolean
  readonly switchEnabled?: string | boolean
  readonly assetBaseUrl?: string
}

export interface CampusPreviewAssetSet {
  readonly manifest: string
  readonly agentManifest: string
  readonly campusEnvironment: string
  readonly workstationFurnitureKit: string
  readonly departmentHeroProps: string
  readonly agentBase: string
}

export interface CampusPreviewScreenConfig {
  readonly id: string
  readonly workspaceId: WorkspaceId
  readonly modal: 'worldmonitor' | 'decision' | 'terminal' | 'operations'
  readonly title: string
  readonly subtitle: string
  readonly position: Vec3
  readonly size: readonly [number, number]
  readonly rotationY: number
  readonly accent: string
}

/** Blender-v51 screen faces offset 1cm toward the room to avoid z-fighting. */
export const FULL_CAMPUS_PREVIEW_SCREENS: readonly CampusPreviewScreenConfig[] = [
  { id: 'ceo', workspaceId: 'ceo', modal: 'decision', title: 'CEO DECISION CENTER', subtitle: 'PRIORITIES / APPROVALS', position: [-16.5, 1.47, -13.84], size: [4.04, 1.68], rotationY: 0, accent: '#d9a747' },
  { id: 'situation', workspaceId: 'situation', modal: 'worldmonitor', title: 'WORLD MONITOR', subtitle: 'LIVE SIGNAL OVERVIEW', position: [-5.5, 2.05, -13.612], size: [6.29, 1.46], rotationY: 0, accent: '#49cce4' },
  { id: 'portrait', workspaceId: 'portrait', modal: 'terminal', title: 'RELATIONSHIP NETWORK', subtitle: 'IDENTITY / EVIDENCE', position: [5.5, 2.06, -13.492], size: [4.04, 1.68], rotationY: 0, accent: '#a983e8' },
  { id: 'dispatch', workspaceId: 'dispatch', modal: 'operations', title: 'RUN CONTROL', subtitle: 'QUEUE / AGENTS / HANDOFF', position: [-20.369, 1.455, 0], size: [4.04, 1.68], rotationY: Math.PI / 2, accent: '#5ed6a1' },
  { id: 'operations', workspaceId: 'operations', modal: 'operations', title: 'OPERATIONS CONTROL', subtitle: 'HEALTH / LOGS / RELEASE', position: [20.369, 1.47, 0], size: [4.04, 1.68], rotationY: -Math.PI / 2, accent: '#63b8ff' },
  { id: 'institution', workspaceId: 'institution', modal: 'terminal', title: 'INSTITUTION RESEARCH', subtitle: 'GOVERNANCE / FUNDING', position: [-16.5, 2.06, 13.492], size: [4.04, 1.68], rotationY: Math.PI, accent: '#f0c45e' },
  { id: 'kreport', workspaceId: 'kreport', modal: 'terminal', title: 'K-REPORT', subtitle: 'EVIDENCE / DRAFTING', position: [-5.5, 2.06, 13.492], size: [4.04, 1.68], rotationY: Math.PI, accent: '#fa8a7e' },
  { id: 'qa', workspaceId: 'qa', modal: 'terminal', title: 'EVIDENCE QA', subtitle: 'SOURCE / STRUCTURE / HASH', position: [5.5, 2.06, 13.492], size: [4.04, 1.68], rotationY: Math.PI, accent: '#70d5a6' },
] as const

const DEFAULT_STAGING_ASSET_BASE = '/__proma-staging__'
const CAMPUS_RUN = 'campus-v51/runs/20260821T100000Z'
const AGENT_RUN = 'agent-v52/runs/20260820T092000Z'

function enabled(value: string | boolean | undefined) {
  if (typeof value === 'boolean') return value
  return value === '1' || value === 'true' || value === 'on'
}

function normalizeBaseUrl(value: string | undefined) {
  const requested = value?.trim() || DEFAULT_STAGING_ASSET_BASE
  return requested.replace(/\/+$/, '')
}

function joinAssetUrl(baseUrl: string, relativePath: string) {
  return `${normalizeBaseUrl(baseUrl)}/${relativePath.replace(/^\/+/, '')}`
}

export function resolveCampusPreviewMode(
  search: string,
  environment: CampusPreviewEnvironment = {},
): CampusPreviewMode {
  const requested = new URLSearchParams(search).get(CAMPUS_PREVIEW_QUERY_PARAM)?.toLowerCase()
  if (requested === 'production' || requested === 'off' || requested === '0') return 'production'
  if (requested === 'full' || requested === 'full-campus' || requested === 'v51' || requested === 'v52' || requested === '1') {
    return 'full-campus'
  }
  return enabled(environment.featureEnabled) ? 'full-campus' : 'production'
}

export function campusPreviewSwitchEnabled(
  mode: CampusPreviewMode,
  environment: CampusPreviewEnvironment = {},
  development = false,
) {
  return development || mode === 'full-campus' || enabled(environment.switchEnabled)
}

export function createCampusPreviewAssetSet(
  assetBaseUrl = DEFAULT_STAGING_ASSET_BASE,
): CampusPreviewAssetSet {
  return {
    manifest: joinAssetUrl(assetBaseUrl, CAMPUS_RUN + '/3d-asset-manifest.json'),
    agentManifest: joinAssetUrl(assetBaseUrl, AGENT_RUN + '/manifest.json'),
    campusEnvironment: joinAssetUrl(assetBaseUrl, CAMPUS_RUN + '/optimized/campus_environment.glb'),
    workstationFurnitureKit: joinAssetUrl(assetBaseUrl, CAMPUS_RUN + '/optimized/workstation_furniture_kit.glb'),
    departmentHeroProps: joinAssetUrl(assetBaseUrl, CAMPUS_RUN + '/optimized/department_hero_props.glb'),
    agentBase: joinAssetUrl(assetBaseUrl, AGENT_RUN + '/optimized/agent_base.glb'),
  }
}

export function resolvePreviewAssetBaseUrl(
  configured?: string,
  { prod = false, baseUrl = '/' }: { prod?: boolean; baseUrl?: string } = {},
) {
  const value = configured?.trim()
  const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  if (value) {
    if (/^https?:\/\//.test(value) || value.startsWith('/')) return value.replace(/\/+$/, '')
    return `${prefix}${value}`.replace(/\/{2,}/g, '/')
  }
  if (prod) return `${prefix}campus-preview`.replace(/\/{2,}/g, '/')
  return undefined
}

export function currentCampusPreviewEnvironment(): CampusPreviewEnvironment {
  return {
    featureEnabled: import.meta.env.VITE_PROMA_FULL_CAMPUS_PREVIEW,
    switchEnabled: import.meta.env.VITE_PROMA_CAMPUS_PREVIEW_SWITCH,
    assetBaseUrl: resolvePreviewAssetBaseUrl(import.meta.env.VITE_PROMA_PREVIEW_ASSET_BASE_URL, {
      prod: import.meta.env.PROD,
      baseUrl: import.meta.env.BASE_URL,
    }),
  }
}

export function withCampusPreviewMode(search: string, mode: CampusPreviewMode) {
  const parameters = new URLSearchParams(search)
  parameters.set(CAMPUS_PREVIEW_QUERY_PARAM, mode === 'full-campus' ? 'full-campus' : 'production')
  const serialized = parameters.toString()
  return serialized ? `?${serialized}` : ''
}
