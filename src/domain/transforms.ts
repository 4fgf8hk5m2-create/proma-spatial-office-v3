import type { Mat4, Transform3D, Vec3 } from './types'

const EPSILON = 1e-9

export const IDENTITY_MATRIX: Mat4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
]

export function composeTransform(transform: Transform3D): Mat4 {
  const [x, y, z] = transform.position
  const cosine = Math.cos(transform.yaw)
  const sine = Math.sin(transform.yaw)

  // Column-major, matching THREE.Matrix4. Local forward is -Z.
  return [
    cosine, 0, -sine, 0,
    0, 1, 0, 0,
    sine, 0, cosine, 0,
    x, y, z, 1,
  ]
}

export function multiplyMatrices(left: Mat4, right: Mat4): Mat4 {
  const output = new Array<number>(16).fill(0)

  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let value = 0
      for (let index = 0; index < 4; index += 1) {
        value += left[index * 4 + row] * right[column * 4 + index]
      }
      output[column * 4 + row] = value
    }
  }

  return output as unknown as Mat4
}

export function transformPoint(matrix: Mat4, point: Vec3): Vec3 {
  const [x, y, z] = point
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15]
  const divisor = Math.abs(w) > EPSILON ? w : 1
  return [
    (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / divisor,
    (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / divisor,
    (matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]) / divisor,
  ]
}

export function transformDirection(matrix: Mat4, direction: Vec3): Vec3 {
  const [x, y, z] = direction
  return normalizeVector([
    matrix[0] * x + matrix[4] * y + matrix[8] * z,
    matrix[1] * x + matrix[5] * y + matrix[9] * z,
    matrix[2] * x + matrix[6] * y + matrix[10] * z,
  ])
}

export function matrixPosition(matrix: Mat4): Vec3 {
  return [matrix[12], matrix[13], matrix[14]]
}

export function matrixYaw(matrix: Mat4): number {
  return normalizeAngle(Math.atan2(matrix[8], matrix[10]))
}

export function matrixToTransform(matrix: Mat4): Transform3D {
  return { position: matrixPosition(matrix), yaw: matrixYaw(matrix) }
}

export function forwardFromMatrix(matrix: Mat4): Vec3 {
  return transformDirection(matrix, [0, 0, -1])
}

export function yawFacingPoint(origin: Vec3, target: Vec3): number {
  const deltaX = target[0] - origin[0]
  const deltaZ = target[2] - origin[2]
  return normalizeAngle(Math.atan2(-deltaX, -deltaZ))
}

export function normalizeAngle(angle: number): number {
  let normalized = angle
  while (normalized <= -Math.PI) normalized += Math.PI * 2
  while (normalized > Math.PI) normalized -= Math.PI * 2
  return normalized
}

export function addVectors(left: Vec3, right: Vec3): Vec3 {
  return [left[0] + right[0], left[1] + right[1], left[2] + right[2]]
}

export function subtractVectors(left: Vec3, right: Vec3): Vec3 {
  return [left[0] - right[0], left[1] - right[1], left[2] - right[2]]
}

export function dotVectors(left: Vec3, right: Vec3): number {
  return left[0] * right[0] + left[1] * right[1] + left[2] * right[2]
}

export function vectorLength(vector: Vec3): number {
  return Math.hypot(vector[0], vector[1], vector[2])
}

export function normalizeVector(vector: Vec3): Vec3 {
  const length = vectorLength(vector)
  if (length < EPSILON) return [0, 0, 0]
  return [vector[0] / length, vector[1] / length, vector[2] / length]
}

export function distanceBetween(left: Vec3, right: Vec3): number {
  return vectorLength(subtractVectors(left, right))
}

export function angleBetween(left: Vec3, right: Vec3): number {
  const normalizedLeft = normalizeVector(left)
  const normalizedRight = normalizeVector(right)
  const cosine = Math.max(-1, Math.min(1, dotVectors(normalizedLeft, normalizedRight)))
  return Math.acos(cosine)
}

export function inverseTransformPoint(transform: Transform3D, worldPoint: Vec3): Vec3 {
  const deltaX = worldPoint[0] - transform.position[0]
  const deltaY = worldPoint[1] - transform.position[1]
  const deltaZ = worldPoint[2] - transform.position[2]
  const cosine = Math.cos(transform.yaw)
  const sine = Math.sin(transform.yaw)

  return [
    cosine * deltaX - sine * deltaZ,
    deltaY,
    sine * deltaX + cosine * deltaZ,
  ]
}
