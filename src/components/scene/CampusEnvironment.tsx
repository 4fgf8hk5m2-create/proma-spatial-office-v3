import { useLayoutEffect, useMemo, useRef } from 'react'
import { Html } from '@react-three/drei'
import { type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { agentAssignmentById } from '../../config/agents'
import { activeAgentRoutes, campusPathGraph, NAVIGATION_KEEP_OUTS } from '../../config/navigation'
import { workspaces } from '../../config/workspaces'
import { workstationsByWorkspaceId } from '../../config/workstations'
import type { FocusId, Vec3, WorkspaceId } from '../../domain'
import { useSceneStore } from '../../state/sceneStore'

const BOX = new THREE.BoxGeometry(1, 1, 1)
const tempObject = new THREE.Object3D()
const tempColor = new THREE.Color()

function StaticBox({
  position,
  scale,
  color,
  opacity = 1,
  onClick,
  castShadow = false,
  receiveShadow = true,
}: {
  position: Vec3
  scale: Vec3
  color: string
  opacity?: number
  onClick?: (event: ThreeEvent<MouseEvent>) => void
  castShadow?: boolean
  receiveShadow?: boolean
}) {
  return (
    <mesh
      geometry={BOX}
      position={position as [number, number, number]}
      scale={scale as [number, number, number]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      onClick={onClick}
    >
      <meshStandardMaterial color={color} transparent={opacity < 1} opacity={opacity} roughness={0.84} depthWrite={opacity > 0.4} />
    </mesh>
  )
}

export function CampusGround({ night, showGrid }: { night: boolean; showGrid: boolean }) {
  const palette = night
    ? { lawn: '#153d3b', base: '#45545e', floor: '#66757c', road: '#182335', path: '#88a8b0' }
    : { lawn: '#9edbb4', base: '#c1ced1', floor: '#f2f5f1', road: '#334150', path: '#91a7aa' }
  const pathGeometry = useMemo(() => {
    const points: THREE.Vector3[] = []
    const nodes = new Map(campusPathGraph.nodes.map((node) => [node.id, node]))
    for (const edge of campusPathGraph.edges) {
      if (edge.kind === 'workstation-approach') continue
      const from = nodes.get(edge.from)
      const to = nodes.get(edge.to)
      if (!from || !to) continue
      points.push(new THREE.Vector3(...from.position), new THREE.Vector3(...to.position))
    }
    return new THREE.BufferGeometry().setFromPoints(points)
  }, [])
  const activeRouteGeometry = useMemo(() => {
    const positions: number[] = []
    const colors: number[] = []
    for (const activeRoute of activeAgentRoutes) {
      if (!activeRoute.route.found) continue
      const color = new THREE.Color(agentAssignmentById.get(activeRoute.agentId)?.color ?? '#5ed6a1')
      for (let index = 1; index < activeRoute.route.points.length; index += 1) {
        positions.push(...activeRoute.route.points[index - 1], ...activeRoute.route.points[index])
        colors.push(color.r, color.g, color.b, color.r, color.g, color.b)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    return geometry
  }, [])
  const hubKeepOut = NAVIGATION_KEEP_OUTS.find((item) => item.id === 'proma-hub' && item.shape === 'circle')

  return (
    <group>
      <StaticBox position={[0, -0.55, 0]} scale={[58, 0.18, 46]} color={palette.lawn} />
      <StaticBox position={[0, -0.31, 19.3]} scale={[56, 0.24, 3.6]} color={palette.road} />
      <StaticBox position={[0, -0.31, -19.3]} scale={[56, 0.24, 3.6]} color={palette.road} />
      <StaticBox position={[25.3, -0.31, 0]} scale={[3.6, 0.24, 40.6]} color={palette.road} />
      <StaticBox position={[-25.3, -0.31, 0]} scale={[3.6, 0.24, 40.6]} color={palette.road} />
      <StaticBox position={[0, -0.18, 0]} scale={[48, 0.34, 33.5]} color={palette.base} />
      <StaticBox position={[0, 0, 0]} scale={[47, 0.22, 32.5]} color={palette.floor} />
      <lineSegments geometry={activeRouteGeometry} position={[0, 0.012, 0]}>
        <lineBasicMaterial vertexColors transparent opacity={night ? 0.72 : 0.62} depthWrite={false} />
      </lineSegments>
      {hubKeepOut?.shape === 'circle' && (
        <mesh
          position={[hubKeepOut.center[0], 0.154, hubKeepOut.center[1]]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[hubKeepOut.radius, hubKeepOut.radius + 0.035, 64]} />
          <meshBasicMaterial color="#5ed6a1" transparent opacity={night ? 0.28 : 0.2} depthWrite={false} />
        </mesh>
      )}
      {showGrid && (
        <>
          <gridHelper args={[47, 47, night ? '#748998' : '#cad6d5', night ? '#536574' : '#e0e7e5']} position={[0, 0.125, 0]} />
          <lineSegments geometry={pathGeometry} position={[0, 0.012, 0]}>
            <lineBasicMaterial color={palette.path} transparent opacity={night ? 0.24 : 0.2} />
          </lineSegments>
        </>
      )}
    </group>
  )
}

export function WorkspaceZones({ focus, night }: { focus: FocusId; night: boolean }) {
  const zonesRef = useRef<THREE.InstancedMesh>(null)
  const focusWorkspace = useSceneStore((state) => state.focusWorkspace)
  const geometry = useMemo(() => new THREE.BoxGeometry(9, 0.12, 7.8), [])

  useLayoutEffect(() => {
    const mesh = zonesRef.current
    if (!mesh) return
    workspaces.forEach((workspace, index) => {
      tempObject.position.set(...workspace.center)
      tempObject.rotation.set(0, 0, 0)
      tempObject.scale.set(1, 1, 1)
      tempObject.updateMatrix()
      mesh.setMatrixAt(index, tempObject.matrix)
      tempColor.set(workspace.color)
      tempColor.multiplyScalar(focus === workspace.id ? (night ? 0.9 : 1.05) : (night ? 0.48 : 0.72))
      mesh.setColorAt(index, tempColor)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [focus, night])

  const handleFocus = (event: ThreeEvent<MouseEvent>) => {
    if (event.instanceId === undefined) return
    const workspace = workspaces[event.instanceId]
    if (!workspace) return
    event.stopPropagation()
    focusWorkspace(workspace.id)
  }

  return (
    <group>
      <instancedMesh
        ref={zonesRef}
        args={[geometry, undefined, workspaces.length]}
        receiveShadow
        onClick={handleFocus}
        onPointerEnter={() => { document.body.style.cursor = 'pointer' }}
        onPointerLeave={() => { document.body.style.cursor = '' }}
      >
        <meshStandardMaterial vertexColors transparent opacity={night ? 0.12 : 0.065} roughness={0.9} depthWrite={false} />
      </instancedMesh>
      {focus === 'overview' && workspaces.map((workspace) => (
        <Html
          key={workspace.id}
          position={[workspace.center[0] - 3.15, 0.24, workspace.center[2] - 2.95]}
          center
          zIndexRange={[4, 1]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            className="world-workspace-label"
            style={{ '--workspace-color': workspace.color } as React.CSSProperties}
          >
            <span>{workspace.shortLabel}</span>
            <small>{workstationsByWorkspaceId.get(workspace.id)?.length ?? 0} 席 · {workspace.initialOccupancy || '待接入'} 在岗</small>
          </div>
        </Html>
      ))}
    </group>
  )
}

const treePositions: readonly (readonly [number, number, number])[] = [
  [-22.8, -15.1, .86], [-18, -15.4, .72], [-12.8, -15.2, .82], [-7.6, -15.4, .7], [7.5, -15.3, .78], [12.8, -15.2, .88], [18, -15.4, .72], [22.7, -15.1, .84],
  [-22.7, 15.1, .72], [-17.7, 15.3, .84], [-12.3, 15.2, .76], [-7.1, 15.4, .88], [7.2, 15.3, .78], [12.4, 15.1, .82], [17.8, 15.4, .74], [22.8, 15.1, .86],
  [-22.8, -10.2, .78], [-22.9, -4.8, .9], [-22.8, 5, .8], [-22.9, 10.3, .74], [22.8, -10.3, .82], [22.9, -5, .76], [22.8, 5.1, .88], [22.9, 10.4, .78],
]

const lightPositions: readonly (readonly [number, number])[] = [
  [-20, -17.1], [-13.5, -17.1], [-7, -17.1], [7, -17.1], [13.5, -17.1], [20, -17.1],
  [-20, 17.1], [-13.5, 17.1], [-7, 17.1], [7, 17.1], [13.5, 17.1], [20, 17.1],
  [-24, -10], [-24, 0], [-24, 10], [24, -10], [24, 0], [24, 10],
]

export function ExteriorEnvironment({ night }: { night: boolean }) {
  const trunksRef = useRef<THREE.InstancedMesh>(null)
  const crownsRef = useRef<THREE.InstancedMesh>(null)
  const polesRef = useRef<THREE.InstancedMesh>(null)
  const bulbsRef = useRef<THREE.InstancedMesh>(null)
  const buildingsRef = useRef<THREE.InstancedMesh>(null)
  const stripesRef = useRef<THREE.InstancedMesh>(null)
  const trunkGeometry = useMemo(() => new THREE.CylinderGeometry(0.13, 0.2, 1, 7), [])
  const crownGeometry = useMemo(() => new THREE.IcosahedronGeometry(0.72, 1), [])
  const poleGeometry = useMemo(() => new THREE.CylinderGeometry(0.035, 0.055, 1, 7), [])
  const bulbGeometry = useMemo(() => new THREE.SphereGeometry(0.1, 8, 6), [])
  const city = useMemo(() => Array.from({ length: 20 }, (_, index) => ({
    x: -27 + index * 2.8,
    y: 1.2 + ((index * 7) % 6) * 0.42,
    width: 1.55 + (index % 3) * 0.28,
    depth: 1.1 + (index % 2) * 0.35,
  })), [])
  const stripes = useMemo(() => {
    const values: Array<{ position: Vec3; scale: Vec3 }> = []
    for (let x = -23; x <= 23; x += 4) {
      values.push({ position: [x, -0.175, 19.3], scale: [2.1, 0.025, 0.09] })
      values.push({ position: [x, -0.175, -19.3], scale: [2.1, 0.025, 0.09] })
    }
    for (let z = -15; z <= 15; z += 4) {
      values.push({ position: [25.3, -0.175, z], scale: [0.09, 0.025, 2.1] })
      values.push({ position: [-25.3, -0.175, z], scale: [0.09, 0.025, 2.1] })
    }
    return values
  }, [])

  useLayoutEffect(() => {
    treePositions.forEach(([x, z, scale], index) => {
      tempObject.position.set(x, 0.48 * scale, z)
      tempObject.scale.set(scale, scale, scale)
      tempObject.updateMatrix()
      trunksRef.current?.setMatrixAt(index, tempObject.matrix)
      tempObject.position.set(x, 1.3 * scale, z)
      tempObject.updateMatrix()
      crownsRef.current?.setMatrixAt(index, tempObject.matrix)
    })
    lightPositions.forEach(([x, z], index) => {
      tempObject.position.set(x, 0.9, z)
      tempObject.scale.set(1, 1.8, 1)
      tempObject.updateMatrix()
      polesRef.current?.setMatrixAt(index, tempObject.matrix)
      tempObject.position.set(x, 1.86, z)
      tempObject.scale.set(1, 1, 1)
      tempObject.updateMatrix()
      bulbsRef.current?.setMatrixAt(index, tempObject.matrix)
    })
    city.forEach((building, index) => {
      tempObject.position.set(building.x, building.y, -23.4)
      tempObject.scale.set(building.width, building.y * 2, building.depth)
      tempObject.updateMatrix()
      buildingsRef.current?.setMatrixAt(index, tempObject.matrix)
    })
    stripes.forEach((stripe, index) => {
      tempObject.position.set(...stripe.position)
      tempObject.scale.set(...stripe.scale)
      tempObject.updateMatrix()
      stripesRef.current?.setMatrixAt(index, tempObject.matrix)
    })
    for (const ref of [trunksRef, crownsRef, polesRef, bulbsRef, buildingsRef, stripesRef]) {
      if (ref.current) {
        ref.current.instanceMatrix.needsUpdate = true
        ref.current.computeBoundingSphere()
      }
    }
  }, [city, stripes])

  return (
    <group>
      <instancedMesh ref={trunksRef} args={[trunkGeometry, undefined, treePositions.length]} castShadow>
        <meshStandardMaterial color={night ? '#5f4b40' : '#8b6548'} roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={crownsRef} args={[crownGeometry, undefined, treePositions.length]} castShadow>
        <meshStandardMaterial color={night ? '#24694f' : '#38a86d'} roughness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh ref={polesRef} args={[poleGeometry, undefined, lightPositions.length]}>
        <meshStandardMaterial color="#53616a" roughness={0.76} />
      </instancedMesh>
      <instancedMesh ref={bulbsRef} args={[bulbGeometry, undefined, lightPositions.length]}>
        <meshStandardMaterial color={night ? '#fff0b5' : '#dce7e8'} emissive={night ? '#ffcc6a' : '#7f969d'} emissiveIntensity={night ? 2.6 : 0.15} />
      </instancedMesh>
      <instancedMesh ref={buildingsRef} args={[BOX, undefined, city.length]}>
        <meshStandardMaterial color={night ? '#2d435a' : '#9cb3bc'} roughness={0.94} />
      </instancedMesh>
      <instancedMesh ref={stripesRef} args={[BOX, undefined, stripes.length]}>
        <meshBasicMaterial color={night ? '#9db0bb' : '#e0e7e7'} />
      </instancedMesh>
    </group>
  )
}

function ScreenPanel({ position, scale, color, onClick }: { position: Vec3; scale: Vec3; color: string; onClick?: (event: ThreeEvent<MouseEvent>) => void }) {
  return (
    <group onClick={onClick}>
      <StaticBox position={position} scale={scale} color="#172235" castShadow />
      <StaticBox position={[position[0], position[1], position[2] + 0.07]} scale={[scale[0] * 0.87, scale[1] * 0.78, 0.025]} color={color} receiveShadow={false} />
    </group>
  )
}

export function HeroProps({ night }: { night: boolean }) {
  const openModal = useSceneStore((state) => state.openModal)
  const focusWorkspace = useSceneStore((state) => state.focusWorkspace)
  const clickable = (workspace: WorkspaceId, modal: 'worldmonitor' | 'decision' | 'terminal' | 'operations') => (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    focusWorkspace(workspace)
    openModal(modal)
  }

  return (
    <group>
      {/* CEO glass office */}
      <StaticBox position={[-20.86, 1.4, -10.2]} scale={[0.1, 2.75, 7.55]} color={night ? '#75a3c2' : '#b7d8e4'} opacity={0.22} />
      <StaticBox position={[-16.5, 1.4, -14.02]} scale={[8.75, 2.75, 0.1]} color={night ? '#75a3c2' : '#b7d8e4'} opacity={0.22} />
      <StaticBox position={[-12.14, 1.4, -12.3]} scale={[0.1, 2.75, 3.45]} color={night ? '#75a3c2' : '#b7d8e4'} opacity={0.2} />
      <ScreenPanel position={[-16.5, 2.0, -13.84]} scale={[2.6, 1.35, 0.11]} color="#9c75df" onClick={clickable('ceo', 'decision')} />

      {/* Situation and portrait hero walls */}
      <ScreenPanel position={[-5.5, 2.0, -13.86]} scale={[5.6, 2.25, 0.13]} color={night ? '#225f7b' : '#4ecadd'} onClick={clickable('situation', 'worldmonitor')} />
      <ScreenPanel position={[5.5, 2.0, -13.86]} scale={[5.3, 2.2, 0.13]} color={night ? '#5b428b' : '#a783e6'} />

      {/* Ops topology wall */}
      <ScreenPanel position={[16.5, 2.0, -3.86]} scale={[5.2, 2.25, 0.13]} color={night ? '#315d93' : '#559fe9'} onClick={clickable('operations', 'operations')} />

      {/* Evidence cabinet */}
      <StaticBox position={[8.95, 1.05, 12.55]} scale={[1.45, 2.05, 0.62]} color={night ? '#3d7562' : '#8dcfb1'} onClick={clickable('qa', 'terminal')} castShadow />
      <StaticBox position={[8.95, 1.05, 12.22]} scale={[1.12, 1.7, 0.05]} color={night ? '#80b7a1' : '#d9f1e5'} receiveShadow={false} />

      {/* Proma dispatch hub */}
      <group onClick={(event) => { event.stopPropagation(); openModal('board') }}>
        <mesh position={[-3.8, 0.47, 0]} castShadow>
          <cylinderGeometry args={[0.85, 1.12, 0.68, 10]} />
          <meshStandardMaterial color={night ? '#324d5b' : '#dce8e6'} roughness={0.8} />
        </mesh>
        <mesh position={[-3.8, 1.25, 0]} castShadow>
          <icosahedronGeometry args={[0.62, 1]} />
          <meshStandardMaterial color="#5ed6a1" emissive="#31a979" emissiveIntensity={night ? 1.2 : 0.35} roughness={0.72} flatShading />
        </mesh>
      </group>

    </group>
  )
}
