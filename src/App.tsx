import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { WORKSPACES, WORKSTATIONS } from './config'
import { loadGateSession, type GateSession } from './adapters/gateSession'
import { LoginGate } from './components/LoginGate'
import {
  campusPreviewSwitchEnabled,
  createCampusPreviewAssetSet,
  currentCampusPreviewEnvironment,
  resolveCampusPreviewMode,
  withCampusPreviewMode,
  type CampusPreviewMode,
} from './config/campusPreview'
import { useMediaQuery } from './hooks/useMediaQuery'
import { useSceneStore } from './state/sceneStore'
import './styles.css'

const SpatialCampus = lazy(() => import('./components/SpatialCampus').then((module) => ({
  default: module.SpatialCampus,
})))
const HudShell = lazy(() => import('./components/HudShell').then((module) => ({
  default: module.HudShell,
})))

const previewEnvironment = currentCampusPreviewEnvironment()

function useCampusPreviewMode() {
  const [mode, setMode] = useState<CampusPreviewMode>(() => (
    resolveCampusPreviewMode(typeof window === 'undefined' ? '' : window.location.search, previewEnvironment)
  ))

  useEffect(() => {
    const syncFromLocation = () => setMode(resolveCampusPreviewMode(window.location.search, previewEnvironment))
    window.addEventListener('popstate', syncFromLocation)
    return () => window.removeEventListener('popstate', syncFromLocation)
  }, [])

  const selectMode = (nextMode: CampusPreviewMode) => {
    const nextSearch = withCampusPreviewMode(window.location.search, nextMode)
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextSearch}${window.location.hash}`)
    setMode(nextMode)
  }

  return [mode, selectMode] as const
}

function ReadOnlyCampus() {
  return (
    <main className="readonly-campus">
      <header>
        <div className="readonly-brand">P</div>
        <div><strong>P Floor</strong><span>简化只读视图</span></div>
        <a href="/fallback/">打开完整清单</a>
      </header>
      <section className="readonly-notice">
        当前窗口小于 1280×720，已暂停 WebGL、骨骼动画和玻璃反光。此视图不连接 Proma/Hermes，也不能下达真实指令。
      </section>
      <div className="readonly-grid" aria-label="10个工作区只读状态">
        {WORKSPACES.map((workspace) => {
          const stations = WORKSTATIONS.filter((station) => station.workspaceId === workspace.id)
          const occupied = stations.filter((station) => station.occupancy.state === 'occupied').length
          return (
            <article key={workspace.id} style={{ '--workspace-color': workspace.color } as React.CSSProperties}>
              <header><i /><strong>{workspace.label}</strong><span>{occupied}/{stations.length} 在岗</span></header>
              <p>{workspace.feature}</p>
              <div>{stations.map((station) => <span key={station.id} className={station.occupancy.state === 'occupied' ? 'is-occupied' : ''} title={station.role} />)}</div>
            </article>
          )
        })}
      </div>
    </main>
  )
}

export default function App() {
  const [gate, setGate] = useState<GateSession | null>(null)
  const [entering, setEntering] = useState(false)
  const readOnly = useMediaQuery('(max-width: 1279px), (max-height: 719px)')
  const night = useSceneStore((state) => state.night)
  const focus = useSceneStore((state) => state.focus)
  const chooseQuality = useSceneStore((state) => state.chooseQuality)
  const [campusMode, setCampusMode] = useCampusPreviewMode()
  const previewAssets = useMemo(
    () => createCampusPreviewAssetSet(previewEnvironment.assetBaseUrl),
    [],
  )
  const showPreviewSwitch = campusPreviewSwitchEnabled(campusMode, previewEnvironment, import.meta.env.DEV)

  useEffect(() => {
    void loadGateSession().then(setGate)
  }, [])

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updateQuality = () => chooseQuality(window.innerWidth, reducedMotion.matches)
    updateQuality()
    window.addEventListener('resize', updateQuality, { passive: true })
    reducedMotion.addEventListener('change', updateQuality)
    return () => {
      window.removeEventListener('resize', updateQuality)
      reducedMotion.removeEventListener('change', updateQuality)
    }
  }, [chooseQuality])

  if (!gate) return <div className="app-loading" role="status">正在核对会话…</div>

  const showFloor = Boolean(gate.authenticated)
  const showGate = !gate.authenticated || entering

  if (readOnly && showFloor && !showGate) return <ReadOnlyCampus />

  return (
    <>
      {showFloor && !readOnly && (
        <div
          className={`app-shell ${night ? 'is-night' : 'is-day'}`}
          data-glass="regular"
          data-campus-mode={campusMode}
        >
          <Suspense fallback={entering ? null : <div className="app-loading" role="status">正在载入 Proma 3D 园区…</div>}>
            <SpatialCampus mode={campusMode} previewAssets={campusMode === 'full-campus' ? previewAssets : undefined} />
            <HudShell />
          </Suspense>
          {showPreviewSwitch && focus === 'overview' && !showGate && (
            <div className="campus-preview-switch" role="group" aria-label="园区渲染版本">
              <button
                type="button"
                aria-pressed={campusMode === 'full-campus'}
                onClick={() => setCampusMode(campusMode === 'full-campus' ? 'production' : 'full-campus')}
              >
                {campusMode === 'full-campus' ? '返回正式体验' : '查看完整园区预览'}
              </button>
              <span>{campusMode === 'full-campus' ? 'V52 staging · 逐层失败回退' : 'Production · 当前正式资产'}</span>
            </div>
          )}
        </div>
      )}
      {showFloor && readOnly && <ReadOnlyCampus />}
      {showGate && (
        <LoginGate
          session={gate}
          departing={entering && gate.authenticated}
          onAuthed={() => {
            setEntering(true)
            void loadGateSession().then(setGate)
          }}
          onDeparted={() => setEntering(false)}
        />
      )}
    </>
  )
}
