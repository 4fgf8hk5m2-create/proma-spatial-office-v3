import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  AGENT_ACCENT_SHADER_CACHE_KEY,
  AGENT_ACCENT_UNIFORM,
  createAgentAccentMaterial,
  hasUsableAgentAccentMask,
} from '../src/lib/agentAccentMaterial'

function geometryWithColors(values: readonly number[]) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 4))
  return geometry
}

describe('single-material agent accent mask', () => {
  it('recognises only a mixed COLOR_0 alpha mask', () => {
    const masked = geometryWithColors([
      0.2, 0.3, 0.4, 0,
      0.8, 0.7, 0.6, 1,
    ])
    const legacy = geometryWithColors([
      0.2, 0.3, 0.4, 1,
      0.8, 0.7, 0.6, 1,
    ])
    const rgb = new THREE.BufferGeometry()
    rgb.setAttribute('color', new THREE.Float32BufferAttribute([0.2, 0.3, 0.4], 3))
    const optimizedU8 = new THREE.BufferGeometry()
    optimizedU8.setAttribute('color', new THREE.Uint8BufferAttribute([
      51, 77, 102, 0,
      204, 179, 153, 255,
    ], 4, true))

    expect(hasUsableAgentAccentMask(masked)).toBe(true)
    expect(hasUsableAgentAccentMask(legacy)).toBe(false)
    expect(hasUsableAgentAccentMask(rgb)).toBe(false)
    expect(hasUsableAgentAccentMask(optimizedU8)).toBe(true)
  })

  it('keeps COLOR_0 alpha out of opacity and mixes only RGB into the accent', () => {
    const source = new THREE.MeshStandardMaterial({
      color: '#a983e8',
      roughness: 0.4,
      transparent: true,
      opacity: 0.4,
      vertexColors: true,
    })
    source.name = 'MAT_AGENT_BASE'
    const geometry = geometryWithColors([
      0.2, 0.3, 0.4, 0,
      0.8, 0.7, 0.6, 1,
    ])
    const material = createAgentAccentMaterial(source, geometry, '#49cce4')

    expect(material.color.getHexString()).toBe('ffffff')
    expect(material.vertexColors).toBe(true)
    expect(material.transparent).toBe(false)
    expect(material.opacity).toBe(1)
    expect(material.alphaTest).toBe(0)
    expect(material.depthWrite).toBe(true)
    expect(material.userData.agentAccentMask).toBe(true)
    expect(material.customProgramCacheKey()).toContain(AGENT_ACCENT_SHADER_CACHE_KEY)

    const shader = {
      fragmentShader: '#include <color_pars_fragment>\nvoid main() {\n#include <color_fragment>\n}',
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer)

    expect(shader.uniforms[AGENT_ACCENT_UNIFORM]).toBeDefined()
    expect(shader.fragmentShader).toContain('mix( vColor.rgb, promaAgentAccentColor, promaAgentAccentMask )')
    expect(shader.fragmentShader).not.toContain('diffuseColor *= vColor')
    expect(shader.fragmentShader).not.toContain('diffuseColor.a')
  })

  it('falls back to authored RGB without tinting a legacy all-one alpha asset', () => {
    const source = new THREE.MeshStandardMaterial({ color: '#a983e8', transparent: true, vertexColors: true })
    const geometry = geometryWithColors([
      0.2, 0.3, 0.4, 1,
      0.8, 0.7, 0.6, 1,
    ])
    const material = createAgentAccentMaterial(source, geometry, '#49cce4')

    expect(material.color.getHexString()).toBe('ffffff')
    expect(material.transparent).toBe(false)
    expect(material.userData.agentAccentMask).toBe(false)
    expect(material.customProgramCacheKey()).not.toContain(AGENT_ACCENT_SHADER_CACHE_KEY)
  })
})
