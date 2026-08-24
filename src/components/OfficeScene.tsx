import { useMemo, useRef } from 'react'
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, Html, Line, OrbitControls } from '@react-three/drei'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import * as THREE from 'three'
import { agents, departments, focusTargets, type Agent, type DepartmentId } from '../data'

type SceneProps = {
  focus: DepartmentId
  selectedAgentId: string | null
  night: boolean
  showGrid: boolean
  onFocus: (id: DepartmentId) => void
  onSelectAgent: (id: string | null) => void
  onOpen: (modal: 'worldmonitor' | 'terminal' | 'decision' | 'meeting') => void
}

const deskPositions: Array<[number, number, number, number]> = [
  [-3.0, 0.12, -5.45, 0], [-0.6, 0.12, -5.85, 0],
  [4.3, 0.12, -5.45, 0], [7.1, 0.12, -5.85, 0],
  [-8.2, 0.12, 0.72, 0], [-5.4, 0.12, 1.42, 0],
  [1.1, 0.12, 0.82, 0], [4.2, 0.12, 0.62, 0],
  [7.0, 0.12, 4.72, 0],
]

const treePositions: Array<[number, number, number, number]> = [
  [-13.7, 0, -7.8, 0.9], [-13.4, 0, -3.5, 0.75], [-13.8, 0, 2.2, 0.95],
  [-12.7, 0, 8.0, 0.8], [12.7, 0, -7.7, 0.8], [13.4, 0, -3.6, 1.05],
  [13.6, 0, 1.0, 0.75], [13.7, 0, 7.8, 1], [-6.8, 0, 9.2, 0.7],
  [5.8, 0, 9.1, 0.85],
]

function CameraRig({ focus, selectedAgentId }: Pick<SceneProps, 'focus' | 'selectedAgentId'>) {
  const controls = useRef<any>(null)
  const { camera } = useThree()
  const selectedAgent = agents.find((agent) => agent.id === selectedAgentId)

  useGSAP(() => {
    if (!controls.current) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const base = focusTargets[focus]
    const target = selectedAgent
      ? ([selectedAgent.position[0], 0.65, selectedAgent.position[2]] as [number, number, number])
      : base.target
    const position = selectedAgent
      ? ([target[0] + 7.2, 7.2, target[2] + 7.2] as [number, number, number])
      : base.position
    const zoom = selectedAgent ? 94 : base.zoom
    const duration = reducedMotion ? 0 : 1.05

    controls.current.enabled = false
    const timeline = gsap.timeline({
      defaults: { duration, ease: 'power3.inOut', overwrite: 'auto' },
      onComplete: () => {
        if (controls.current) controls.current.enabled = true
      },
    })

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
      if (controls.current) controls.current.enabled = true
    }
  }, { dependencies: [focus, selectedAgentId], revertOnUpdate: true })

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.065}
      rotateSpeed={0.6}
      panSpeed={0.75}
      zoomSpeed={0.72}
      zoomToCursor
      screenSpacePanning={false}
      minZoom={34}
      maxZoom={116}
      minPolarAngle={Math.PI * 0.22}
      maxPolarAngle={Math.PI * 0.47}
      minAzimuthAngle={-Math.PI * 0.9}
      maxAzimuthAngle={Math.PI * 0.9}
    />
  )
}

function Box({
  position,
  size,
  color,
  rotation = [0, 0, 0],
  opacity = 1,
  castShadow = true,
  receiveShadow = true,
}: {
  position: [number, number, number]
  size: [number, number, number]
  color: string
  rotation?: [number, number, number]
  opacity?: number
  castShadow?: boolean
  receiveShadow?: boolean
}) {
  return (
    <mesh position={position} rotation={rotation} castShadow={castShadow} receiveShadow={receiveShadow}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} transparent={opacity < 1} opacity={opacity} roughness={0.78} depthWrite={opacity > 0.35} />
    </mesh>
  )
}

function DepartmentZone({
  id,
  label,
  color,
  position,
  size,
  active,
  onFocus,
}: {
  id: DepartmentId
  label: string
  color: string
  position: [number, number, number]
  size: [number, number]
  active: boolean
  onFocus: (id: DepartmentId) => void
}) {
  return (
    <group position={position}>
      <mesh
        receiveShadow
        onClick={(event) => {
          event.stopPropagation()
          onFocus(id)
        }}
      >
        <boxGeometry args={[size[0], 0.12, size[1]]} />
        <meshStandardMaterial color={color} transparent opacity={active ? 0.54 : 0.28} roughness={0.84} />
      </mesh>
      <mesh position={[0, 0.075, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[Math.max(size[0], size[1]) * 0.48, Math.max(size[0], size[1]) * 0.5, 4]} />
        <meshBasicMaterial color={color} transparent opacity={active ? 0.84 : 0.42} />
      </mesh>
      <Html position={[-size[0] * 0.36, 0.23, -size[1] * 0.31]} center zIndexRange={[4, 1]} style={{ pointerEvents: 'none' }}>
        <div className={`world-department-label ${active ? 'is-active' : ''}`} style={{ '--dept-color': color } as React.CSSProperties}>
          {label}
        </div>
      </Html>
    </group>
  )
}

function Desk({ position, rotation = 0, color = '#7fd8e8', onOpen }: {
  position: [number, number, number]
  rotation?: number
  color?: string
  onOpen: () => void
}) {
  return (
    <group position={position} rotation={[0, rotation, 0]} onDoubleClick={(event) => { event.stopPropagation(); onOpen() }}>
      <Box position={[0, 0.78, 0]} size={[1.75, 0.14, 0.8]} color="#edf2f2" />
      <Box position={[-0.67, 0.4, 0]} size={[0.12, 0.72, 0.12]} color="#9aa9b1" />
      <Box position={[0.67, 0.4, 0]} size={[0.12, 0.72, 0.12]} color="#9aa9b1" />
      <group position={[0, 1.36, -0.13]}>
        <Box position={[0, 0, 0]} size={[0.9, 0.58, 0.08]} color="#172235" />
        <Box position={[0, 0, 0.048]} size={[0.72, 0.38, 0.02]} color={color} castShadow={false} receiveShadow={false} />
        <Box position={[0, -0.44, 0]} size={[0.08, 0.35, 0.08]} color="#6f7f89" />
      </group>
      <Box position={[0.52, 0.89, 0.16]} size={[0.42, 0.03, 0.23]} color="#a7b4b9" />
      <group position={[0, 0.12, 0.95]}>
        <Box position={[0, 0.38, 0]} size={[0.78, 0.12, 0.7]} color="#697b87" />
        <Box position={[0, 0.77, 0.28]} size={[0.78, 0.78, 0.12]} color="#748894" />
      </group>
    </group>
  )
}

function Tree({ position, scale }: { position: [number, number, number]; scale: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.48, 0]} castShadow>
        <cylinderGeometry args={[0.12, 0.18, 0.95, 7]} />
        <meshStandardMaterial color="#8b6244" roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.22, 0]} castShadow>
        <icosahedronGeometry args={[0.7, 1]} />
        <meshStandardMaterial color="#37a86e" roughness={0.88} flatShading />
      </mesh>
    </group>
  )
}

function LowPolyAgent({ agent, selected, onSelect }: { agent: Agent; selected: boolean; onSelect: (id: string) => void }) {
  const root = useRef<THREE.Group>(null)
  const visual = useRef<THREE.Group>(null)
  const leftArm = useRef<THREE.Group>(null)
  const rightArm = useRef<THREE.Group>(null)
  const leftLeg = useRef<THREE.Group>(null)
  const rightLeg = useRef<THREE.Group>(null)
  const base = useMemo(() => new THREE.Vector3(...agent.position), [agent.position])
  const pathStart = useMemo(() => new THREE.Vector3(...agent.position), [agent.position])
  const pathEnd = useMemo(() => new THREE.Vector3(4.9, agent.position[1], 4.9), [agent.position])
  const sitting = agent.pose === 'sit'
  const restingFacing = agent.facing ?? (sitting ? Math.PI : 0)

  useFrame(({ clock }) => {
    if (!root.current || !visual.current) return
    const time = clock.elapsedTime

    if (agent.pose === 'walk') {
      const raw = (time * 0.075) % 2
      const forward = raw <= 1
      const alpha = forward ? raw : 2 - raw
      root.current.position.lerpVectors(pathStart, pathEnd, alpha)
      const direction = forward ? pathEnd.clone().sub(pathStart) : pathStart.clone().sub(pathEnd)
      visual.current.rotation.y = Math.atan2(direction.x, direction.z)
      visual.current.position.y = Math.abs(Math.sin(time * 7.4)) * 0.055
      const stride = Math.sin(time * 7.4) * 0.55
      if (leftArm.current) leftArm.current.rotation.x = stride
      if (rightArm.current) rightArm.current.rotation.x = -stride
      if (leftLeg.current) leftLeg.current.rotation.x = -stride
      if (rightLeg.current) rightLeg.current.rotation.x = stride
    } else {
      root.current.position.copy(base)
      visual.current.rotation.y = restingFacing
      visual.current.position.y = agent.pose === 'stand' ? Math.sin(time * 1.7 + base.x) * 0.018 : 0
    }
  })

  return (
    <group ref={root} position={agent.position}>
      <mesh position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={selected}>
        <ringGeometry args={[0.42, 0.55, 40]} />
        <meshBasicMaterial color={agent.color} transparent opacity={0.95} />
      </mesh>
      <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.34, 32]} />
        <meshBasicMaterial color={agent.color} transparent opacity={0.23} />
      </mesh>
      <group
        ref={visual}
        rotation={[0, restingFacing, 0]}
        onClick={(event: ThreeEvent<MouseEvent>) => {
          event.stopPropagation()
          onSelect(agent.id)
        }}
      >
        <mesh position={[0, sitting ? 1.32 : 1.52, 0]} castShadow>
          <icosahedronGeometry args={[0.24, 2]} />
          <meshStandardMaterial color="#f4d8b3" roughness={0.9} flatShading />
        </mesh>
        <mesh position={[0, sitting ? 0.92 : 1.04, 0]} castShadow>
          <cylinderGeometry args={[0.25, 0.31, 0.68, 10]} />
          <meshStandardMaterial color={agent.color} roughness={0.82} flatShading />
        </mesh>
        <group ref={leftArm} position={[-0.33, sitting ? 1.06 : 1.18, 0]} rotation={[sitting ? -0.7 : 0, 0, -0.12]}>
          <mesh position={[0, -0.28, 0]} castShadow>
            <cylinderGeometry args={[0.075, 0.09, 0.55, 8]} />
            <meshStandardMaterial color="#edcfa9" roughness={0.9} />
          </mesh>
        </group>
        <group ref={rightArm} position={[0.33, sitting ? 1.06 : 1.18, 0]} rotation={[sitting ? -0.7 : 0, 0, 0.12]}>
          <mesh position={[0, -0.28, 0]} castShadow>
            <cylinderGeometry args={[0.075, 0.09, 0.55, 8]} />
            <meshStandardMaterial color="#edcfa9" roughness={0.9} />
          </mesh>
        </group>
        <group ref={leftLeg} position={[-0.14, sitting ? 0.75 : 0.7, 0]} rotation={[sitting ? -1.15 : 0, 0, 0]}>
          <mesh position={[0, -0.3, 0]} castShadow>
            <cylinderGeometry args={[0.09, 0.105, 0.6, 8]} />
            <meshStandardMaterial color="#53616f" roughness={0.85} />
          </mesh>
          <Box position={[0, -0.59, 0.07]} size={[0.2, 0.12, 0.3]} color="#34404d" />
        </group>
        <group ref={rightLeg} position={[0.14, sitting ? 0.75 : 0.7, 0]} rotation={[sitting ? -1.15 : 0, 0, 0]}>
          <mesh position={[0, -0.3, 0]} castShadow>
            <cylinderGeometry args={[0.09, 0.105, 0.6, 8]} />
            <meshStandardMaterial color="#53616f" roughness={0.85} />
          </mesh>
          <Box position={[0, -0.59, 0.07]} size={[0.2, 0.12, 0.3]} color="#34404d" />
        </group>
      </group>
      <Html position={[0, 2.05, 0]} center zIndexRange={[8, 5]} style={{ pointerEvents: 'none' }}>
        <div className={`agent-world-label ${selected ? 'is-selected' : ''}`}>
          <i style={{ background: agent.color }} />
          <span>{agent.name}</span>
          <small>{agent.role}</small>
        </div>
      </Html>
      {agent.id === 'proma' && (
        <Html position={[0.85, 2.7, 0]} center zIndexRange={[8, 5]} style={{ pointerEvents: 'none' }}>
          <div className="task-bubble">需要 CEO 裁决大纲范围</div>
        </Html>
      )}
    </group>
  )
}

function Campus({ props }: { props: SceneProps }) {
  const { focus, selectedAgentId, night, showGrid, onFocus, onSelectAgent, onOpen } = props
  const palette = night
    ? { lawn: '#163f3f', ground: '#61717a', base: '#45545e', road: '#182335' }
    : { lawn: '#a5dfb9', ground: '#f5f7f4', base: '#c5d1d4', road: '#2e3b4a' }

  return (
    <>
      <color attach="background" args={[night ? '#20354d' : '#ccebef']} />
      <fog attach="fog" args={[night ? '#20354d' : '#d8f0ef', 25, 58]} />
      <hemisphereLight args={[night ? '#8cb5e6' : '#f4fbff', night ? '#233d38' : '#8fc89a', night ? 1.15 : 1.85]} />
      <ambientLight intensity={night ? 0.34 : 0.58} />
      <directionalLight
        position={[10, 18, 7]}
        intensity={night ? 1.25 : 2.35}
        color={night ? '#a9c8ff' : '#fff4d6'}
        castShadow
        shadow-mapSize={[1536, 1536]}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
      />

      <Box position={[0, -0.48, 0]} size={[36, 0.18, 28]} color={palette.lawn} receiveShadow />
      <Box position={[0, -0.28, 10.7]} size={[36, 0.24, 3.4]} color={palette.road} />
      {[[-11.5, 0, 10.78], [-7.8, 0, 10.78], [-4.1, 0, 10.78], [-0.4, 0, 10.78], [3.3, 0, 10.78], [7, 0, 10.78], [10.7, 0, 10.78]].map((position, index) => (
        <Box key={index} position={[position[0], -0.145, position[2]]} size={[2.0, 0.02, 0.08]} color="#dce4e4" castShadow={false} />
      ))}
      <Box position={[0, -0.18, 0]} size={[27, 0.34, 19]} color={palette.base} />
      <Box position={[0, 0, 0]} size={[26.3, 0.22, 18.3]} color={palette.ground} />

      {showGrid && <gridHelper args={[26, 26, night ? '#607083' : '#ccd9da', night ? '#394b5d' : '#e3eaeb']} position={[0, 0.125, 0]} />}

      {departments.map((department) => (
        <DepartmentZone
          key={department.id}
          {...department}
          active={focus === department.id}
          onFocus={onFocus}
        />
      ))}

      <CEOOffice night={night} onOpen={() => onOpen('decision')} />
      <SituationWall night={night} onOpen={() => onOpen('worldmonitor')} />
      <PortraitWall night={night} />

      {deskPositions.map(([x, y, z, rotation], index) => {
        const colors = ['#5bd1e6', '#5bd1e6', '#aa84e7', '#aa84e7', '#eabb4f', '#eabb4f', '#f4796c', '#f4796c', '#5ed0a0']
        return <Desk key={`${x}-${z}`} position={[x, y, z]} rotation={rotation} color={colors[index]} onOpen={() => onOpen('terminal')} />
      })}

      <DispatchTree onOpen={() => onOpen('meeting')} />
      <MeetingTable onOpen={() => onOpen('meeting')} />
      <EvidenceCabinet night={night} onOpen={() => onOpen('terminal')} />

      <Line points={[[-2.4, 0.24, -3.2], [-1.0, 0.24, -1.7], [0.15, 0.24, -0.5]]} color="#55d5e8" lineWidth={1.2} dashed dashSize={0.25} gapSize={0.16} transparent opacity={0.52} />
      <Line points={[[2.2, 0.24, 2.5], [3.9, 0.24, 3.6], [6.7, 0.24, 4.5]]} color="#f17f72" lineWidth={1.2} dashed dashSize={0.25} gapSize={0.16} transparent opacity={0.5} />

      {agents.map((agent) => (
        <LowPolyAgent key={agent.id} agent={agent} selected={agent.id === selectedAgentId} onSelect={onSelectAgent} />
      ))}

      {treePositions.map(([x, y, z, scale]) => <Tree key={`${x}-${z}`} position={[x, y, z]} scale={scale} />)}
      <CityBackdrop night={night} />

      <ContactShadows position={[0, 0.13, 0]} scale={31} opacity={night ? 0.34 : 0.26} blur={2.4} far={12} color={night ? '#071320' : '#3f5962'} />
      <CameraRig focus={focus} selectedAgentId={selectedAgentId} />
    </>
  )
}

function CEOOffice({ night, onOpen }: { night: boolean; onOpen: () => void }) {
  return (
    <group>
      <Box position={[-10.9, 1.35, -5.2]} size={[0.12, 2.7, 4.5]} color={night ? '#7ba6c8' : '#b7d9e6'} opacity={0.24} />
      <Box position={[-8.3, 1.35, -7.35]} size={[5.25, 2.7, 0.12]} color={night ? '#7ba6c8' : '#b7d9e6'} opacity={0.24} />
      <Box position={[-5.7, 1.35, -6.2]} size={[0.12, 2.7, 2.2]} color={night ? '#7ba6c8' : '#b7d9e6'} opacity={0.22} />
      <Desk position={[-8.2, 0.12, -5.5]} rotation={0} color="#a987eb" onOpen={onOpen} />
      <group position={[-8.2, 2.0, -7.17]} onClick={(event) => { event.stopPropagation(); onOpen() }}>
        <Box position={[0, 0, 0]} size={[2.2, 1.2, 0.12]} color="#192238" />
        <Box position={[-0.55, 0.1, 0.07]} size={[0.72, 0.62, 0.03]} color="#9c75df" castShadow={false} />
        <Box position={[0.55, 0.25, 0.07]} size={[0.72, 0.12, 0.03]} color="#6cd3e3" castShadow={false} />
        <Box position={[0.55, -0.1, 0.07]} size={[0.72, 0.12, 0.03]} color="#f1c35a" castShadow={false} />
      </group>
      <Html position={[-9.9, 2.72, -6.7]} center zIndexRange={[4, 1]} style={{ pointerEvents: 'none' }}>
        <div className="office-room-tag">CEO · ADMIN</div>
      </Html>
    </group>
  )
}

function SituationWall({ night, onOpen }: { night: boolean; onOpen: () => void }) {
  return (
    <group position={[-1.8, 1.95, -7.38]} onClick={(event) => { event.stopPropagation(); onOpen() }}>
      <Box position={[0, 0, 0]} size={[4.35, 2.05, 0.14]} color="#142333" />
      <Box position={[0, 0, 0.08]} size={[4.05, 1.73, 0.025]} color={night ? '#1b4961' : '#225a72'} castShadow={false} />
      <Line points={[[-1.72, 0.12, 0.11], [-1.05, 0.42, 0.11], [-0.35, 0.1, 0.11], [0.35, 0.54, 0.11], [1.12, 0.2, 0.11], [1.72, 0.62, 0.11]]} color="#60e2f0" lineWidth={2} />
      {[[-1.05, 0.42], [0.35, 0.54], [1.72, 0.62]].map(([x, y], index) => (
        <mesh key={index} position={[x, y, 0.13]}>
          <sphereGeometry args={[0.09, 12, 12]} />
          <meshBasicMaterial color={index === 1 ? '#f5bc54' : '#ff756b'} />
        </mesh>
      ))}
      <Html position={[0, -0.72, 0.15]} center zIndexRange={[4, 1]} style={{ pointerEvents: 'none' }}>
        <div className="screen-caption"><span>WORLDMONITOR</span><small>EUROPE SIGNALS · LIVE</small></div>
      </Html>
    </group>
  )
}

function PortraitWall({ night }: { night: boolean }) {
  return (
    <group position={[5.5, 1.95, -7.38]}>
      <Box position={[0, 0, 0]} size={[4.2, 2.05, 0.14]} color="#182238" />
      <Box position={[0, 0, 0.08]} size={[3.9, 1.73, 0.025]} color={night ? '#332856' : '#463168'} castShadow={false} />
      <Line points={[[-1.3, 0.34, 0.13], [-0.52, -0.12, 0.13], [0.15, 0.46, 0.13], [0.92, -0.2, 0.13], [1.45, 0.35, 0.13]]} color="#b98bf4" lineWidth={1.7} />
      {[[-1.3, 0.34], [-0.52, -0.12], [0.15, 0.46], [0.92, -0.2], [1.45, 0.35]].map(([x, y], index) => (
        <mesh key={index} position={[x, y, 0.14]}>
          <sphereGeometry args={[index === 2 ? 0.15 : 0.1, 12, 12]} />
          <meshBasicMaterial color={index === 2 ? '#ffbf5e' : '#c39af2'} />
        </mesh>
      ))}
    </group>
  )
}

function DispatchTree({ onOpen }: { onOpen: () => void }) {
  return (
    <group position={[0.1, 0.1, -0.2]} onClick={(event) => { event.stopPropagation(); onOpen() }}>
      <mesh position={[0, 0.15, 0]} receiveShadow>
        <cylinderGeometry args={[1.3, 1.55, 0.3, 36]} />
        <meshStandardMaterial color="#344457" roughness={0.78} />
      </mesh>
      <mesh position={[0, 0.36, 0]}>
        <torusGeometry args={[1.05, 0.08, 12, 48]} />
        <meshStandardMaterial color="#64d8ac" emissive="#2a8a69" emissiveIntensity={0.5} />
      </mesh>
      <mesh position={[0, 1.1, 0]} castShadow>
        <cylinderGeometry args={[0.17, 0.25, 1.45, 8]} />
        <meshStandardMaterial color="#8a6448" roughness={0.9} />
      </mesh>
      {[[0, 1.95, 0, 0.78], [-0.62, 1.55, 0, 0.52], [0.62, 1.55, 0, 0.52]].map(([x, y, z, scale], index) => (
        <mesh key={index} position={[x, y, z]} scale={scale} castShadow>
          <icosahedronGeometry args={[0.72, 1]} />
          <meshStandardMaterial color={index ? '#50bd75' : '#42aa69'} flatShading roughness={0.88} />
        </mesh>
      ))}
      <Html position={[0, 2.85, 0]} center zIndexRange={[4, 1]} style={{ pointerEvents: 'none' }}>
        <div className="dispatch-tag"><i />Proma 调度中枢</div>
      </Html>
    </group>
  )
}

function MeetingTable({ onOpen }: { onOpen: () => void }) {
  return (
    <group position={[-0.8, 0.12, 5.75]} onClick={(event) => { event.stopPropagation(); onOpen() }}>
      <Box position={[0, 0.75, 0]} size={[4.5, 0.2, 1.7]} color="#c9a77e" />
      <Box position={[-1.45, 0.38, 0]} size={[0.24, 0.72, 0.9]} color="#7b695b" />
      <Box position={[1.45, 0.38, 0]} size={[0.24, 0.72, 0.9]} color="#7b695b" />
      {[-1.7, -0.58, 0.58, 1.7].map((x) => (
        <group key={x}>
          <Box position={[x, 0.5, -1.22]} size={[0.72, 0.12, 0.68]} color="#6d7c86" />
          <Box position={[x, 0.5, 1.22]} size={[0.72, 0.12, 0.68]} color="#6d7c86" />
        </group>
      ))}
      <Html position={[0, 1.15, 0]} center zIndexRange={[4, 1]} style={{ pointerEvents: 'none' }}>
        <div className="meeting-tag">跨 Skill 协作桌 · 3人协作中</div>
      </Html>
    </group>
  )
}

function EvidenceCabinet({ night, onOpen }: { night: boolean; onOpen: () => void }) {
  return (
    <group position={[10.2, 0.1, 5.4]} onClick={(event) => { event.stopPropagation(); onOpen() }}>
      <Box position={[0, 1.15, 0]} size={[1.2, 2.3, 0.72]} color={night ? '#405c67' : '#9fb9b5'} />
      {[-0.55, 0, 0.55].map((y) => <Box key={y} position={[0, 1.15 + y, 0.37]} size={[0.94, 0.06, 0.03]} color="#d7eee6" />)}
      <Html position={[0, 2.65, 0]} center zIndexRange={[4, 1]} style={{ pointerEvents: 'none' }}>
        <div className="evidence-tag">EV 28/28 已冻结</div>
      </Html>
    </group>
  )
}

function CityBackdrop({ night }: { night: boolean }) {
  const blocks = [
    [-11, 1.1, -12.4, 2.6, 2.2, 2.1], [-7.7, 1.55, -12.8, 2.2, 3.1, 1.8],
    [-4.8, 0.9, -12.5, 1.8, 1.8, 1.9], [5.6, 1.25, -12.6, 2.4, 2.5, 2.2],
    [8.8, 1.75, -13, 2.2, 3.5, 2.0], [11.8, 1.0, -12.4, 2.1, 2.0, 2.0],
  ]
  return (
    <group>
      {blocks.map(([x, y, z, sx, sy, sz], index) => (
        <Box key={index} position={[x, y, z]} size={[sx, sy, sz]} color={night ? '#33455c' : '#aebfc9'} opacity={night ? 0.86 : 0.64} />
      ))}
    </group>
  )
}

export function OfficeScene(props: SceneProps) {
  return (
    <div className="scene-root" aria-label="P Floor 办公园区">
      <Canvas
        orthographic
        shadows="basic"
        dpr={[1, 1.6]}
        camera={{ position: [20, 18, 20], zoom: 46, near: 0.1, far: 200 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onPointerMissed={() => props.onSelectAgent(null)}
      >
        <Campus props={props} />
      </Canvas>
      <div className="camera-help" aria-hidden="true">
        <span>滚轮缩放</span><span>左键环绕</span><span>右键平移</span>
      </div>
    </div>
  )
}
