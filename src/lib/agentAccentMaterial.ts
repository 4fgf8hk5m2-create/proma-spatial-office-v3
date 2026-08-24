import * as THREE from 'three'

export const AGENT_ACCENT_SHADER_CACHE_KEY = 'proma-agent-color0-alpha-mask-v1'
export const AGENT_ACCENT_UNIFORM = 'promaAgentAccentColor'

const COLOR_PARS_FRAGMENT = '#include <color_pars_fragment>'
const COLOR_FRAGMENT = '#include <color_fragment>'
const maskAvailability = new WeakMap<THREE.BufferGeometry, boolean>()

type AgentShader = THREE.WebGLProgramParametersWithUniforms

/**
 * COLOR_0.rgb is the authored Blender base colour. COLOR_0.a is deliberately
 * repurposed as an opaque accent mask: 0 keeps the base colour, 1 replaces it
 * with the assignment colour. A valid mask must contain both populations so a
 * legacy RGBA asset whose alpha is uniformly 1 cannot tint the whole avatar.
 */
export function hasUsableAgentAccentMask(geometry: THREE.BufferGeometry) {
  const cached = maskAvailability.get(geometry)
  if (cached !== undefined) return cached

  const color = geometry.getAttribute('color')
  if (!color || color.itemSize !== 4) {
    maskAvailability.set(geometry, false)
    return false
  }

  let hasBase = false
  let hasAccent = false
  for (let index = 0; index < color.count && !(hasBase && hasAccent); index += 1) {
    const mask = color.getW(index)
    hasBase ||= mask <= 0.05
    hasAccent ||= mask >= 0.95
  }

  const usable = hasBase && hasAccent
  maskAvailability.set(geometry, usable)
  return usable
}

export function patchAgentAccentShader(shader: AgentShader, accent: THREE.Color) {
  if (!shader.fragmentShader.includes(COLOR_PARS_FRAGMENT)) {
    throw new Error('Agent accent shader is missing color_pars_fragment')
  }
  if (!shader.fragmentShader.includes(COLOR_FRAGMENT)) {
    throw new Error('Agent accent shader is missing color_fragment')
  }

  shader.uniforms[AGENT_ACCENT_UNIFORM] = { value: accent }
  shader.fragmentShader = shader.fragmentShader
    .replace(
      COLOR_PARS_FRAGMENT,
      `${COLOR_PARS_FRAGMENT}\nuniform vec3 ${AGENT_ACCENT_UNIFORM};`,
    )
    .replace(
      COLOR_FRAGMENT,
      `#ifdef USE_COLOR_ALPHA
  float promaAgentAccentMask = clamp( vColor.a, 0.0, 1.0 );
  diffuseColor.rgb *= mix( vColor.rgb, ${AGENT_ACCENT_UNIFORM}, promaAgentAccentMask );
#elif defined( USE_COLOR )
  diffuseColor.rgb *= vColor.rgb;
#endif`,
    )
}

/**
 * Creates one opaque MeshStandardMaterial for one avatar. The shader changes
 * only the existing fragment colour calculation, so it adds no mesh pass,
 * material group or draw call.
 */
export function createAgentAccentMaterial(
  source: THREE.MeshStandardMaterial,
  geometry: THREE.BufferGeometry,
  accentColor: string,
) {
  const material = source.clone()
  const colorAttribute = geometry.getAttribute('color')
  const hasAccentMask = hasUsableAgentAccentMask(geometry)

  material.name = `${source.name || 'MAT_AGENT'}_${hasAccentMask ? 'ACCENT_MASK' : 'BASE'}`
  material.color.set('#ffffff')
  material.vertexColors = Boolean(colorAttribute)
  material.roughness = Math.max(material.roughness, 0.76)

  // COLOR_0.a carries semantic data, never opacity. Blender/glTF may label the
  // source material BLEND because some mask values are zero, so explicitly
  // restore the web material to the opaque queue and depth-writing behaviour.
  material.transparent = false
  material.opacity = 1
  material.alphaTest = 0
  material.alphaHash = false
  material.alphaToCoverage = false
  material.depthWrite = true
  material.premultipliedAlpha = false

  if (hasAccentMask) {
    const accent = new THREE.Color(accentColor)
    const inheritedOnBeforeCompile = source.onBeforeCompile.bind(source)
    const inheritedCacheKey = source.customProgramCacheKey()
    material.onBeforeCompile = (shader, renderer) => {
      inheritedOnBeforeCompile(shader, renderer)
      patchAgentAccentShader(shader, accent)
    }
    material.customProgramCacheKey = () => `${inheritedCacheKey}|${AGENT_ACCENT_SHADER_CACHE_KEY}`
  }

  material.needsUpdate = true
  material.userData.agentAccentMask = hasAccentMask
  material.userData.agentAccentColor = accentColor
  return material
}
