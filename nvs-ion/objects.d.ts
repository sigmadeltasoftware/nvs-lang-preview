export const FrontSide: 0
export const DoubleSide: 2
export const StaticDrawUsage: 35044
export const DynamicDrawUsage: 35048
export const LinearSRGBColorSpace: 'srgb-linear'
export const SRGBColorSpace: 'srgb'

type NumberArray = number[] | Float32Array | Float64Array
type TypedArray = Float32Array | Float64Array | Uint8Array | Uint8ClampedArray | Int8Array |
  Uint16Array | Int16Array | Uint32Array | Int32Array

export class Vector3 {
  readonly isVector3: true
  constructor(x?: number, y?: number, z?: number)
  x: number
  y: number
  z: number
  set(x: number, y: number, z?: number): this
  setScalar(s: number): this
  copy(v: Vector3): this
  clone(): Vector3
  add(v: Vector3): this
  sub(v: Vector3): this
  multiplyScalar(s: number): this
  length(): number
  normalize(): this
  crossVectors(a: Vector3, b: Vector3): this
  fromArray(array: ArrayLike<number>, offset?: number): this
  toArray(): [number, number, number]
  toArray<T extends NumberArray>(array: T, offset?: number): T
}

export type EulerOrder = 'XYZ' | 'YZX' | 'ZXY' | 'XZY' | 'YXZ' | 'ZYX'
export class Euler {
  readonly isEuler: true
  constructor(x?: number, y?: number, z?: number, order?: EulerOrder)
  x: number
  y: number
  z: number
  order: EulerOrder
  set(x: number, y: number, z: number, order?: EulerOrder): this
  copy(e: Euler): this
  clone(): Euler
  setFromQuaternion(q: Quaternion, order?: EulerOrder): this
}

export class Quaternion {
  readonly isQuaternion: true
  constructor(x?: number, y?: number, z?: number, w?: number)
  x: number
  y: number
  z: number
  w: number
  set(x: number, y: number, z: number, w: number): this
  copy(q: Quaternion): this
  clone(): Quaternion
  identity(): this
  normalize(): this
  setFromAxisAngle(axis: Vector3, angle: number): this
  setFromEuler(e: Euler): this
  setFromRotationMatrix(matrix: Matrix4): this
}

type MatrixRows = [
  number, number, number, number, number, number, number, number,
  number, number, number, number, number, number, number, number,
]
export class Matrix4 {
  readonly isMatrix4: true
  /** Column-major storage. Constructor and set() accept rows. */
  elements: number[]
  constructor()
  constructor(...values: MatrixRows)
  set(...values: MatrixRows): this
  identity(): this
  copy(m: Matrix4): this
  clone(): Matrix4
  fromArray(array: ArrayLike<number>, offset?: number): this
  toArray(): number[]
  toArray<T extends NumberArray>(array: T, offset?: number): T
  setPosition(position: Vector3): this
  setPosition(x: number, y: number, z: number): this
  makeTranslation(position: Vector3): this
  makeTranslation(x: number, y: number, z: number): this
  makeScale(x: number, y: number, z: number): this
  makeRotationX(angle: number): this
  makeRotationY(angle: number): this
  makeRotationZ(angle: number): this
  makeRotationFromQuaternion(q: Quaternion): this
  makeRotationFromEuler(e: Euler): this
  compose(position: Vector3, quaternion: Quaternion, scale: Vector3): this
  multiply(m: Matrix4): this
  premultiply(m: Matrix4): this
  multiplyMatrices(a: Matrix4, b: Matrix4): this
}

export class Object3D {
  readonly isObject3D: true
  name: string
  parent: Object3D | null
  children: Object3D[]
  visible: boolean
  frustumCulled: boolean
  readonly position: Vector3
  up: Vector3
  readonly scale: Vector3
  readonly rotation: Euler
  readonly quaternion: Quaternion
  matrix: Matrix4
  matrixWorld: Matrix4
  matrixAutoUpdate: boolean
  matrixWorldNeedsUpdate: boolean
  add(...nodes: Object3D[]): this
  remove(...nodes: Object3D[]): this
  removeFromParent(): this
  clear(): this
  traverse(callback: (node: Object3D) => void): void
  traverseVisible(callback: (node: Object3D) => void): void
  updateMatrix(): void
  updateMatrixWorld(force?: boolean): void
  updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void
  /** World-space target. Parent transforms must use uniform scale. */
  lookAt(target: Vector3): void
  lookAt(x: number, y: number, z: number): void
}

export class Group extends Object3D { readonly isGroup: true }
export class Scene extends Object3D { readonly isScene: true }
export class PerspectiveCamera extends Object3D {
  readonly isCamera: true
  readonly isPerspectiveCamera: true
  constructor(fov?: number, aspect?: number, near?: number, far?: number)
  fov: number
  aspect: number
  near: number
  far: number
  projectionMatrix: Matrix4
  updateProjectionMatrix(): void
}

export class BufferAttribute<T extends TypedArray = TypedArray> {
  readonly isBufferAttribute: true
  constructor(array: T, itemSize: number, normalized?: boolean)
  array: T
  itemSize: number
  readonly count: number
  normalized: boolean
  usage: number
  readonly version: number
  updateRanges: { start: number, count: number }[]
  set needsUpdate(value: boolean)
  setUsage(usage: number): this
  addUpdateRange(start: number, count: number): void
  clearUpdateRanges(): void
}

export class Float32BufferAttribute extends BufferAttribute<Float32Array> {
  constructor(array: ArrayLike<number>, itemSize: number, normalized?: boolean)
}

type IndexArray = Uint16Array | Uint32Array
export class BufferGeometry {
  readonly isBufferGeometry: true
  attributes: Record<string, BufferAttribute>
  index: BufferAttribute<IndexArray> | null
  setAttribute(name: string, attribute: BufferAttribute): this
  getAttribute(name: string): BufferAttribute
  deleteAttribute(name: string): this
  getIndex(): BufferAttribute<IndexArray> | null
  setIndex(index: BufferAttribute<IndexArray> | IndexArray | number[] | null): this
  dispose(): void
}

/** Unlit positions and triangle indices. One segment per axis. */
export class BoxGeometry extends BufferGeometry {
  constructor(width?: number, height?: number, depth?: number, widthSegments?: 1, heightSegments?: 1, depthSegments?: 1)
}
export class PlaneGeometry extends BufferGeometry {
  constructor(width?: number, height?: number, widthSegments?: 1, heightSegments?: 1)
}

/** A 24-bit sRGB number, a string in #RRGGBB form, or a linear Color. */
export type ColorRepresentation = number | string | Color
export class Color {
  readonly isColor: true
  constructor(color?: ColorRepresentation)
  constructor(r: number, g: number, b: number)
  r: number
  g: number
  b: number
  set(color: ColorRepresentation): this
  set(r: number, g: number, b: number): this
  setHex(rgb: number): this
  setRGB(r: number, g: number, b: number): this
  copy(c: Color): this
  clone(): Color
  toArray(): [number, number, number]
  toArray<T extends NumberArray>(array: T, offset?: number): T
}

export type Side = typeof FrontSide | typeof DoubleSide
export interface MeshBasicMaterialParameters {
  color?: ColorRepresentation
  vertexColors?: boolean
  side?: Side
  visible?: boolean
}
export class MeshBasicMaterial {
  readonly isMaterial: true
  readonly isMeshBasicMaterial: true
  constructor(options?: MeshBasicMaterialParameters)
  color: Color
  vertexColors: boolean
  side: Side
  visible: boolean
  dispose(): void
}

export class Mesh extends Object3D {
  readonly isMesh: true
  constructor(geometry?: BufferGeometry, material?: MeshBasicMaterial)
  geometry: BufferGeometry
  material: MeshBasicMaterial
}
export class InstancedMesh extends Mesh {
  readonly isInstancedMesh: true
  constructor(geometry: BufferGeometry, material: MeshBasicMaterial, count: number)
  /** Active prefix of instanceMatrix. */
  count: number
  /** Set needsUpdate after writing array or calling setMatrixAt. */
  instanceMatrix: BufferAttribute<Float32Array>
  setMatrixAt(index: number, matrix: Matrix4): void
  getMatrixAt(index: number, matrix: Matrix4): void
  dispose(): void
}
