import { useMemo } from 'react'
import * as THREE from 'three'

export const ATMOSPHERE = {
  day: {
    zenith: '#6eafdc',
    horizon: '#d5ebf3',
    haze: '#c3dce8',
    ground: '#9ec9a8',
    page: '#b7d4e4',
    fogNear: 52,
    fogFar: 168,
  },
  night: {
    zenith: '#0b1730',
    horizon: '#1c364c',
    haze: '#152536',
    ground: '#123028',
    page: '#121c2a',
    fogNear: 46,
    fogFar: 150,
  },
} as const

export function atmospherePalette(night: boolean) {
  return night ? ATMOSPHERE.night : ATMOSPHERE.day
}

const skyVertex = /* glsl */ `
  varying float vLift;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vLift = normalize(position).y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const skyFragment = /* glsl */ `
  varying float vLift;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  void main() {
    float sky = smoothstep(-0.08, 0.62, vLift);
    float ground = smoothstep(0.08, -0.42, vLift);
    vec3 color = mix(uHorizon, uZenith, sky);
    color = mix(color, uGround, ground);
    gl_FragColor = vec4(color, 1.0);
  }
`

export function AtmosphereBackdrop({ night }: { night: boolean }) {
  const palette = atmospherePalette(night)
  const uniforms = useMemo(() => ({
    uZenith: { value: new THREE.Color(palette.zenith) },
    uHorizon: { value: new THREE.Color(palette.horizon) },
    uGround: { value: new THREE.Color(palette.ground) },
  }), [palette.ground, palette.horizon, palette.zenith])

  return (
    <group name="ATMOSPHERE" userData={{ semanticType: 'atmosphere' }}>
      <color attach="background" args={[palette.haze]} />
      <fog attach="fog" args={[palette.haze, palette.fogNear, palette.fogFar]} />
      <mesh scale={[-1, 1, 1]} frustumCulled={false} renderOrder={-20}>
        <sphereGeometry args={[220, 32, 20]} />
        <shaderMaterial
          vertexShader={skyVertex}
          fragmentShader={skyFragment}
          uniforms={uniforms}
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.78, 0]} receiveShadow={false} renderOrder={-10}>
        <circleGeometry args={[210, 48]} />
        <meshStandardMaterial
          color={palette.ground}
          roughness={1}
          metalness={0}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}
