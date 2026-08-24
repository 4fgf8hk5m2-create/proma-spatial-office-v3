import { useLayoutEffect, useMemo, useRef } from 'react'
import { type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import {
  ACTIVE_WORKSTATION_SCREEN_COLOR,
  IDLE_WORKSTATION_SCREEN_COLOR,
} from '../../config/workstationScreens'
import {
  workstationIdByRenderInstanceId,
  workstations,
} from '../../config/workstations'
import { STANDARD_WORKSTATION_DESK_WIDTH_M } from '../../config/workstationStandards'
import type { FocusId, Vec3, WorkstationConfig, WorkspaceId } from '../../domain'
import { useSceneStore } from '../../state/sceneStore'

type PartDefinition = {
  position: Vec3
  scale: Vec3
  rotation?: Vec3
}

const STANDARD_PARTS = {
  desktop: { position: [0, 0.78, 0], scale: [STANDARD_WORKSTATION_DESK_WIDTH_M, 0.14, 0.82] },
  leftLeg: { position: [-0.61, 0.4, 0], scale: [0.12, 0.72, 0.12] },
  rightLeg: { position: [0.61, 0.4, 0], scale: [0.12, 0.72, 0.12] },
  monitor: { position: [0, 1.36, -0.15], scale: [0.94, 0.62, 0.08] },
  screen: { position: [0, 1.36, -0.102], scale: [0.76, 0.44, 0.018] },
  monitorStand: { position: [0, 1.03, -0.15], scale: [0.09, 0.33, 0.09] },
  keyboard: { position: [0, 0.88, 0.15], scale: [0.56, 0.035, 0.24] },
  chairSeat: { position: [0, 0.52, 0.9], scale: [0.76, 0.13, 0.68] },
  chairBack: { position: [0, 0.91, 1.17], scale: [0.76, 0.76, 0.13] },
} as const satisfies Record<string, PartDefinition>

const tempStation = new THREE.Matrix4()
const tempLocal = new THREE.Matrix4()
const tempWorld = new THREE.Matrix4()
const tempPosition = new THREE.Vector3()
const tempScale = new THREE.Vector3()
const tempQuaternion = new THREE.Quaternion()
const tempEuler = new THREE.Euler()

function partMatrix(workstation: WorkstationConfig, part: PartDefinition, isExecutive = false, hidden = false) {
  tempStation.fromArray(workstation.worldMatrix as unknown as number[])
  tempPosition.fromArray(part.position as unknown as number[])
  tempScale.fromArray(part.scale as unknown as number[])
  tempEuler.set(...((part.rotation ?? [0, 0, 0]) as [number, number, number]))
  tempQuaternion.setFromEuler(tempEuler)

  if (isExecutive) {
    tempScale.x *= part === STANDARD_PARTS.desktop ? 1.22 : 1
    tempScale.z *= part === STANDARD_PARTS.desktop ? 1.12 : 1
  }
  if (hidden) tempScale.setScalar(0.0001)

  tempLocal.compose(tempPosition, tempQuaternion, tempScale)
  return tempWorld.multiplyMatrices(tempStation, tempLocal).clone()
}

function setAllMatrices(mesh: THREE.InstancedMesh | null, part: PartDefinition, hiddenWorkspaceId: WorkspaceId | null) {
  if (!mesh) return
  workstations.forEach((workstation, index) => {
    mesh.setMatrixAt(index, partMatrix(
      workstation,
      part,
      workstation.id === 'ceo-ws-01',
      workstation.workspaceId === hiddenWorkspaceId,
    ))
  })
  mesh.instanceMatrix.needsUpdate = true
  mesh.computeBoundingSphere()
}

function workstationFromEvent(event: ThreeEvent<MouseEvent>) {
  const index = event.instanceId
  if (index === undefined) return null
  const id = workstationIdByRenderInstanceId[index]
  return workstations.find((workstation) => workstation.id === id) ?? null
}

export function InstancedWorkstations({
  focus,
  night,
  hiddenWorkspaceId = null,
}: {
  focus: FocusId
  night: boolean
  hiddenWorkspaceId?: WorkspaceId | null
}) {
  const desktopRef = useRef<THREE.InstancedMesh>(null)
  const leftLegRef = useRef<THREE.InstancedMesh>(null)
  const rightLegRef = useRef<THREE.InstancedMesh>(null)
  const monitorRef = useRef<THREE.InstancedMesh>(null)
  const screenRef = useRef<THREE.InstancedMesh>(null)
  const standRef = useRef<THREE.InstancedMesh>(null)
  const keyboardRef = useRef<THREE.InstancedMesh>(null)
  const seatRef = useRef<THREE.InstancedMesh>(null)
  const backRef = useRef<THREE.InstancedMesh>(null)
  const activateWorkstation = useSceneStore((state) => state.activateWorkstation)
  const boxGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])

  useLayoutEffect(() => {
    setAllMatrices(desktopRef.current, STANDARD_PARTS.desktop, hiddenWorkspaceId)
    setAllMatrices(leftLegRef.current, STANDARD_PARTS.leftLeg, hiddenWorkspaceId)
    setAllMatrices(rightLegRef.current, STANDARD_PARTS.rightLeg, hiddenWorkspaceId)
    setAllMatrices(monitorRef.current, STANDARD_PARTS.monitor, hiddenWorkspaceId)
    setAllMatrices(screenRef.current, STANDARD_PARTS.screen, hiddenWorkspaceId)
    setAllMatrices(standRef.current, STANDARD_PARTS.monitorStand, hiddenWorkspaceId)
    setAllMatrices(keyboardRef.current, STANDARD_PARTS.keyboard, hiddenWorkspaceId)
    setAllMatrices(seatRef.current, STANDARD_PARTS.chairSeat, hiddenWorkspaceId)
    setAllMatrices(backRef.current, STANDARD_PARTS.chairBack, hiddenWorkspaceId)

    workstations.forEach((workstation, index) => {
      const color = new THREE.Color(
        workstation.occupancy.state === 'occupied'
          ? ACTIVE_WORKSTATION_SCREEN_COLOR
          : IDLE_WORKSTATION_SCREEN_COLOR,
      )
      screenRef.current?.setColorAt(index, color)
    })
    if (screenRef.current?.instanceColor) screenRef.current.instanceColor.needsUpdate = true
  }, [focus, hiddenWorkspaceId, night])

  const handleOpen = (event: ThreeEvent<MouseEvent>) => {
    const workstation = workstationFromEvent(event)
    if (!workstation) return
    event.stopPropagation()
    activateWorkstation(workstation.id)
  }

  const pointer = {
    onPointerEnter: () => { document.body.style.cursor = 'pointer' },
    onPointerLeave: () => { document.body.style.cursor = '' },
  }

  return (
    <group>
      <instancedMesh ref={desktopRef} args={[boxGeometry, undefined, workstations.length]} castShadow receiveShadow onDoubleClick={handleOpen} {...pointer}>
        <meshStandardMaterial color={night ? '#cbd4d6' : '#eef2ef'} roughness={0.82} />
      </instancedMesh>
      <instancedMesh ref={leftLegRef} args={[boxGeometry, undefined, workstations.length]} castShadow receiveShadow>
        <meshStandardMaterial color={night ? '#637482' : '#9aa7ac'} roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={rightLegRef} args={[boxGeometry, undefined, workstations.length]} castShadow receiveShadow>
        <meshStandardMaterial color={night ? '#637482' : '#9aa7ac'} roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={monitorRef} args={[boxGeometry, undefined, workstations.length]} castShadow onDoubleClick={handleOpen} {...pointer}>
        <meshStandardMaterial color="#172235" roughness={0.62} />
      </instancedMesh>
      <instancedMesh ref={screenRef} args={[boxGeometry, undefined, workstations.length]} onClick={handleOpen} {...pointer}>
        <meshBasicMaterial color="#ffffff" vertexColors={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={standRef} args={[boxGeometry, undefined, workstations.length]} castShadow>
        <meshStandardMaterial color="#70808a" roughness={0.74} />
      </instancedMesh>
      <instancedMesh ref={keyboardRef} args={[boxGeometry, undefined, workstations.length]} castShadow>
        <meshStandardMaterial color={night ? '#88959b' : '#aab4b6'} roughness={0.82} />
      </instancedMesh>
      <instancedMesh ref={seatRef} args={[boxGeometry, undefined, workstations.length]} castShadow receiveShadow onDoubleClick={handleOpen} {...pointer}>
        <meshStandardMaterial color={night ? '#4d6170' : '#70838d'} roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={backRef} args={[boxGeometry, undefined, workstations.length]} castShadow receiveShadow onDoubleClick={handleOpen} {...pointer}>
        <meshStandardMaterial color={night ? '#536977' : '#788b95'} roughness={0.86} />
      </instancedMesh>
    </group>
  )
}
