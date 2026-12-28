export type Vector3 = readonly [number, number, number]
export interface Box {
  position: Vector3
  halfExtents: Vector3
  /** Zero for the fixed floor, positive for every other body. */
  mass: number
  /** Unit quaternion in xyzw order. */
  rotation?: readonly [number, number, number, number]
  velocity?: Vector3
  angularVelocity?: Vector3
}
export interface PhysicsOptions {
  /** Seconds per step, defaults to 1/60. */
  timestep?: number
  /** Vertical acceleration in metres per second squared. Defaults to -9.81. */
  gravity?: number
  wasm?: ArrayBuffer | Uint8Array | WebAssembly.Module
}
export interface BoxState {
  readonly position: Float64Array
  readonly rotation: Float64Array
  readonly velocity: Float64Array
  readonly angularVelocity: Float64Array
}
export interface PhysicsWorld {
  /** Live views into the instance, in the same order as the input. */
  readonly bodies: readonly BoxState[]
  readonly bytes: number
  /** Advance the simulation once and return the contact point count. */
  step(): number
}
export function createPhysicsWorld(boxes: readonly Box[], options?: PhysicsOptions): Promise<PhysicsWorld>
