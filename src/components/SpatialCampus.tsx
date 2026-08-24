import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, OrbitControls, useProgress } from '@react-three/drei'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import * as THREE from 'three'
import {
  cameraSafeArea,
  computeCameraFocus,
  getCameraPreset,
  responsiveOverviewZoom,
  responsiveWorkspaceZoom,
} from '../config/camera'
import type { CampusPreviewAssetSet, CampusPreviewMode } from '../config/campusPreview'
import { resolveAgentPlacement } from '../config/agentPlacements'
import { sceneQualityPresets } from '../config/quality'
import { getWorkspace } from '../config/workspaces'
import type { FocusId, SceneQuality } from '../domain'
import { useSceneStore } from '../state/sceneStore'
import { notifyCampusReady } from '../adapters/loginEnter'
import {
  BlenderAssetBoundary,
  BlenderCampusPreviewAgents,
  BlenderFocusedAgents,
  BlenderFocusedWorkstations,
} from './scene/BlenderAssets'
import { CampusGround, ExteriorEnvironment, HeroProps, WorkspaceZones } from './scene/CampusEnvironment'
import { AtmosphereBackdrop } from './scene/Atmosphere'
import {
  FullCampusDepartmentPropsAsset,
  FullCampusDynamicScreens,
  FullCampusEnvironmentAsset,
  FullCampusManifestAssetGate,
  FullCampusWorkstationsAsset,
} from './scene/FullCampusPreviewAssets'
import { InstancedAgents } from './scene/InstancedAgents'
import { InstancedWorkstations } from './scene/InstancedWorkstations'

declare global {
  interface Window {
    __PROMA_SCENE_STATS__?: {
      calls: number
      triangles: number
      points: number
      lines: number
      textures: number
      quality: string
      fps: number
      camera: readonly [number, number, number]
      zoom: number
    }
    __PROMA_CAMPUS_PREVIEW__?: {
      mode: CampusPreviewMode
      fallbacks: string[]
      assets?: CampusPreviewAssetSet
    }
  }
}

function CameraRig() {
  const controls = useRef<any>(null)
  const activeTween = useRef<gsap.core.Timeline | null>(null)
  const { camera, size } = useThree()
  const focus = useSceneStore((state) => state.focus)
  const cameraResetToken = useSceneStore((state) => state.cameraResetToken)
  const selectedAgentId = useSceneStore((state) => state.selectedAgentId)
  const selectedAgentPosition = useSceneStore((state) => state.selectedAgentPosition)
  const selectedPlacement = useMemo(() => {
    if (!selectedAgentId) return null
    try {
      return resolveAgentPlacement(selectedAgentId)
    } catch {
      return null
    }
  }, [selectedAgentId])
  const focusPreset = useMemo(() => computeCameraFocus(
    focus,
    selectedPlacement
      ? selectedAgentPosition
        ? [selectedAgentPosition[0], selectedAgentPosition[1] + 0.72, selectedAgentPosition[2]]
        : [selectedPlacement.position[0], 0.82, selectedPlacement.position[2]]
      : undefined,
  ), [focus, selectedAgentPosition, selectedPlacement])

  useGSAP(() => {
    if (!controls.current) return
    activeTween.current?.kill()

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const target = focusPreset.target
    const position = focusPreset.position
    const zoom = selectedPlacement
      ? Math.max(76, Math.min(90, size.height / 9.5))
      : focus === 'overview'
        ? responsiveOverviewZoom(size.width, size.height)
        : responsiveWorkspaceZoom(getCameraPreset(focus), size.width, size.height)
    const duration = reducedMotion ? 0 : 0.95

    const timeline = gsap.timeline({ defaults: { duration, ease: 'power3.inOut', overwrite: 'auto' } })
    activeTween.current = timeline
    timeline.to(camera.position, { x: position[0], y: position[1], z: position[2] }, 0)
    timeline.to(controls.current.target, { x: target[0], y: target[1], z: target[2] }, 0)
    timeline.to(camera, {
      zoom,
      onUpdate: () => {
        camera.updateProjectionMatrix()
        controls.current?.update()
      },
    }, 0)

    return () => {
      timeline.kill()
      if (activeTween.current === timeline) activeTween.current = null
    }
  }, { dependencies: [cameraResetToken, focus, focusPreset, selectedAgentId, selectedAgentPosition, selectedPlacement, size.height, size.width] })

  useEffect(() => {
    if (!(camera instanceof THREE.OrthographicCamera)) return
    if (focus === 'overview') {
      camera.clearViewOffset()
      camera.updateProjectionMatrix()
      return
    }
    const safe = cameraSafeArea(size.width, size.height, Boolean(selectedPlacement))
    const safeCenterX = safe.left + safe.width / 2
    const safeCenterY = safe.top + safe.height / 2
    const blenderShiftY = selectedPlacement ? 0 : (getCameraPreset(focus).viewShiftY ?? 0)
    const offsetX = -(safeCenterX - size.width / 2)
    const offsetY = -(safeCenterY - size.height / 2) - blenderShiftY * size.width
    camera.setViewOffset(size.width, size.height, offsetX, offsetY, size.width, size.height)
    camera.updateProjectionMatrix()
    return () => {
      camera.clearViewOffset()
      camera.updateProjectionMatrix()
    }
  }, [camera, focus, selectedPlacement, size.height, size.width])

  useFrame(() => {
    const control = controls.current
    if (!control) return
    const bounds = { minX: -24, maxX: 24, minZ: -17, maxZ: 17 }
    control.target.x = THREE.MathUtils.clamp(control.target.x, bounds.minX, bounds.maxX)
    control.target.z = THREE.MathUtils.clamp(control.target.z, bounds.minZ, bounds.maxZ)
    control.target.y = THREE.MathUtils.clamp(control.target.y, 0.2, 3.2)
  })

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      rotateSpeed={0.58}
      panSpeed={0.72}
      zoomSpeed={0.72}
      zoomToCursor
      screenSpacePanning={false}
      minZoom={14}
      maxZoom={180}
      minPolarAngle={Math.PI * 0.18}
      maxPolarAngle={Math.PI * 0.48}
      onStart={() => {
        activeTween.current?.kill()
        activeTween.current = null
      }}
    />
  )
}

function RendererDiagnostics({ qualityId }: { qualityId: string }) {
  const { camera, gl } = useThree()
  const lastSample = useRef(0)
  const sampledFrames = useRef(0)
  useFrame(({ clock }) => {
    sampledFrames.current += 1
    const sampleDuration = clock.elapsedTime - lastSample.current
    if (sampleDuration < 0.75) return
    const fps = sampledFrames.current / sampleDuration
    sampledFrames.current = 0
    lastSample.current = clock.elapsedTime
    window.__PROMA_SCENE_STATS__ = {
      calls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      points: gl.info.render.points,
      lines: gl.info.render.lines,
      textures: gl.info.memory.textures,
      quality: qualityId,
      fps,
      camera: camera.position.toArray() as [number, number, number],
      zoom: camera instanceof THREE.OrthographicCamera ? camera.zoom : 1,
    }
    Object.assign(gl.domElement.dataset, {
      promaCalls: String(gl.info.render.calls),
      promaTriangles: String(gl.info.render.triangles),
      promaPoints: String(gl.info.render.points),
      promaLines: String(gl.info.render.lines),
      promaTextures: String(gl.info.memory.textures),
      promaQuality: qualityId,
      promaFps: fps.toFixed(1),
      promaCamera: camera.position.toArray().map((value) => value.toFixed(3)).join(','),
      promaZoom: camera instanceof THREE.OrthographicCamera ? camera.zoom.toFixed(3) : '1',
    })
  })
  return null
}

function recordPreviewFallback(layer: string, error: Error) {
  const diagnostics = window.__PROMA_CAMPUS_PREVIEW__
  if (diagnostics && !diagnostics.fallbacks.includes(layer)) diagnostics.fallbacks.push(layer)
  console.warn(`[Proma full-campus preview] ${layer} fell back to procedural rendering`, error)
}

function FullCampusPreviewWorld({
  assets,
  night,
  showGrid,
  focus,
  quality,
}: {
  assets: CampusPreviewAssetSet
  night: boolean
  showGrid: boolean
  focus: FocusId
  quality: SceneQuality
}) {
  return (
    <>
      <BlenderAssetBoundary
        fallback={<><CampusGround night={night} showGrid={showGrid} /><ExteriorEnvironment night={night} /></>}
        resetKeys={[assets.manifest, assets.campusEnvironment]}
        onError={(error) => recordPreviewFallback('campus-environment', error)}
      >
        <Suspense fallback={null}>
          <FullCampusManifestAssetGate manifestUrl={assets.manifest} assetUrl={assets.campusEnvironment}>
            <FullCampusEnvironmentAsset assetUrl={assets.campusEnvironment} night={night} />
            {showGrid && (
              <gridHelper
                args={[47, 47, night ? '#748998' : '#cad6d5', night ? '#536574' : '#e0e7e5']}
                position={[0, 0.126, 0]}
              />
            )}
          </FullCampusManifestAssetGate>
        </Suspense>
      </BlenderAssetBoundary>

      <WorkspaceZones focus={focus} night={night} />

      <BlenderAssetBoundary
        fallback={<InstancedWorkstations focus={focus} night={night} />}
        resetKeys={[assets.manifest, assets.workstationFurnitureKit, night]}
        onError={(error) => recordPreviewFallback('workstation-furniture', error)}
      >
        <Suspense fallback={null}>
          <FullCampusManifestAssetGate manifestUrl={assets.manifest} assetUrl={assets.workstationFurnitureKit}>
            <FullCampusWorkstationsAsset assetUrl={assets.workstationFurnitureKit} night={night} />
          </FullCampusManifestAssetGate>
        </Suspense>
      </BlenderAssetBoundary>

      <BlenderAssetBoundary
        fallback={<HeroProps night={night} />}
        resetKeys={[assets.manifest, assets.departmentHeroProps, night]}
        onError={(error) => recordPreviewFallback('department-hero-props', error)}
      >
        <Suspense fallback={null}>
          <FullCampusManifestAssetGate manifestUrl={assets.manifest} assetUrl={assets.departmentHeroProps}>
            <FullCampusDepartmentPropsAsset assetUrl={assets.departmentHeroProps} />
            <FullCampusDynamicScreens night={night} />
          </FullCampusManifestAssetGate>
        </Suspense>
      </BlenderAssetBoundary>

      <BlenderAssetBoundary
        fallback={<InstancedAgents quality={quality} />}
        resetKeys={[assets.agentManifest, assets.agentBase, quality.id]}
        onError={(error) => recordPreviewFallback('agent-v52', error)}
      >
        <Suspense fallback={null}>
          <FullCampusManifestAssetGate manifestUrl={assets.agentManifest} assetUrl={assets.agentBase}>
            <BlenderCampusPreviewAgents quality={quality} assetUrl={assets.agentBase} />
          </FullCampusManifestAssetGate>
        </Suspense>
      </BlenderAssetBoundary>
    </>
  )
}

function CampusModeDiagnostics({
  mode,
  assets,
}: {
  mode: CampusPreviewMode
  assets?: CampusPreviewAssetSet
}) {
  const { gl } = useThree()
  useEffect(() => {
    gl.domElement.dataset.promaCampusMode = mode
    window.__PROMA_CAMPUS_PREVIEW__ = { mode, assets, fallbacks: [] }
  }, [assets, gl, mode])
  return null
}

function CampusWorld({
  mode,
  previewAssets,
}: {
  mode: CampusPreviewMode
  previewAssets?: CampusPreviewAssetSet
}) {
  const focus = useSceneStore((state) => state.focus)
  const night = useSceneStore((state) => state.night)
  const showGrid = useSceneStore((state) => state.showGrid)
  const qualityId = useSceneStore((state) => state.qualityId)
  const selectAgent = useSceneStore((state) => state.selectAgent)
  const quality = sceneQualityPresets[qualityId]
  const focusedWorkspaceId = focus === 'overview' ? null : focus
  const contactCenter = focusedWorkspaceId ? getWorkspace(focusedWorkspaceId).center : [0, 0, 0]

  const proceduralAssets = (
    <>
      <InstancedWorkstations focus={focus} night={night} />
      <InstancedAgents quality={quality} />
    </>
  )

  return (
    <>
      <AtmosphereBackdrop night={night} />
      <hemisphereLight
        args={[
          night ? '#87ade1' : '#eef6f8',
          night ? '#1d3d37' : '#527565',
          mode === 'full-campus' ? (night ? 0.78 : 1.32) : night ? 1.05 : 1.72,
        ]}
      />
      <ambientLight intensity={mode === 'full-campus' ? (night ? 0.2 : 0.38) : night ? 0.3 : 0.52} />
      <directionalLight
        position={mode === 'full-campus' ? [-16, 24, -8] : [14, 24, 10]}
        intensity={mode === 'full-campus' ? (night ? 1.05 : 2.3) : night ? 1.2 : 2.1}
        color={night ? '#a8c6ff' : '#fff0d1'}
        castShadow={quality.shadowMode !== 'off'}
        shadow-mapSize={[quality.id === 'high' ? 1536 : 1024, quality.id === 'high' ? 1536 : 1024]}
        shadow-camera-left={-27}
        shadow-camera-right={27}
        shadow-camera-top={21}
        shadow-camera-bottom={-21}
        shadow-bias={-0.00018}
        shadow-radius={4}
      />

      <group
        name="WORLD_ROOT"
        userData={{ semanticType: 'world-root', campusMode: mode }}
        onPointerMissed={() => selectAgent(null)}
      >
        {mode === 'full-campus' && previewAssets ? (
          <FullCampusPreviewWorld
            assets={previewAssets}
            night={night}
            showGrid={showGrid}
            focus={focus}
            quality={quality}
          />
        ) : (
          <>
            <CampusGround night={night} showGrid={showGrid} />
            <WorkspaceZones focus={focus} night={night} />
            <ExteriorEnvironment night={night} />
            <HeroProps night={night} />

            <BlenderAssetBoundary fallback={proceduralAssets} resetKeys={[focus, quality.id]}>
              <Suspense fallback={proceduralAssets}>
                <InstancedWorkstations focus={focus} night={night} hiddenWorkspaceId={focusedWorkspaceId} />
                <InstancedAgents quality={quality} hiddenWorkspaceId={quality.focusedWorkspaceLod === 0 ? focusedWorkspaceId : null} />
                <BlenderFocusedWorkstations focus={focus} night={night} />
                <BlenderFocusedAgents focus={focus} quality={quality} />
              </Suspense>
            </BlenderAssetBoundary>
          </>
        )}
      </group>

      {focusedWorkspaceId && quality.id === 'high' && (
        <ContactShadows
          position={[contactCenter[0], 0.135, contactCenter[2]]}
          scale={11.5}
          opacity={night ? 0.26 : 0.2}
          blur={2.4}
          far={4.2}
          frames={1}
          color={night ? '#07131e' : '#496068'}
        />
      )}
      <CameraRig />
      <RendererDiagnostics qualityId={quality.id} />
    </>
  )
}

function LoadingStatus() {
  const { active, progress } = useProgress()
  if (!active) return null
  return (
    <div className="scene-loading" role="status">
      <span style={{ '--load-progress': `${Math.round(progress)}%` } as React.CSSProperties} />
      正在载入 Blender 资产 · {Math.round(progress)}%
    </div>
  )
}

export function SpatialCampus({
  mode = 'production',
  previewAssets,
}: {
  mode?: CampusPreviewMode
  previewAssets?: CampusPreviewAssetSet
}) {
  const qualityId = useSceneStore((state) => state.qualityId)
  const focus = useSceneStore((state) => state.focus)
  const quality = sceneQualityPresets[qualityId]

  return (
    <div className="scene-root" aria-label="P Floor 办公园区" data-campus-mode={mode}>
      <Canvas
        orthographic
        dpr={quality.dpr as [number, number]}
        shadows={quality.shadowMode !== 'off' ? 'percentage' : false}
        camera={{ position: [34, 34, 30], zoom: 22.95, near: 0.1, far: 420 }}
        performance={{ min: 0.55 }}
        gl={{ antialias: quality.id !== 'low', alpha: false, powerPreference: 'high-performance' }}
        fallback={(
          <div className="webgl-fallback">
            <strong>此设备无法启动完整3D园区</strong>
            <span>可打开10区55席的简化只读视图。</span>
            <a href="/fallback/">打开只读视图</a>
          </div>
        )}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.AgXToneMapping
          gl.toneMappingExposure = 1
          gl.outputColorSpace = THREE.SRGBColorSpace
          notifyCampusReady()
        }}
      >
        <Suspense fallback={null}>
          <CampusWorld mode={mode} previewAssets={previewAssets} />
        </Suspense>
        <CampusModeDiagnostics mode={mode} assets={previewAssets} />
      </Canvas>
      <LoadingStatus />
      <div className="camera-help" aria-hidden="true">
        <span>左拖 · 360°环绕</span><span>滚轮 · 缩放</span><span>右拖 · 平移</span>
      </div>
      {mode === 'full-campus' && focus === 'overview' && <div className="campus-preview-badge">V52 · 完整园区预览</div>}
    </div>
  )
}
