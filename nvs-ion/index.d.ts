type Vector = [number, number, number]
export interface Camera {
  eye?: Vector
  target?: Vector
  up?: Vector
  /** Projection aspect ratio. Defaults to the canvas aspect when rendering. */
  aspect?: number
  fov?: number
  near?: number
  far?: number
}
export interface InstanceOptions {
  /** Three affine rows, or xyz translation plus uniform or Y-only scale. */
  layout?: 'affine' | 'uniform' | 'vertical'
  /** Defaults to the number of records in transforms. */
  count?: number
  /** Defaults to double sided. Front faces wind counterclockwise. */
  side?: 'front' | 'double'
}
export interface Renderer {
  resize(width: number, height: number): void
  setClearColor(r: number, g: number, b: number): void
  setCamera(options: Camera): void
  addPacked(model: {
    vertices: Uint8Array; indices: Uint16Array; groups: number[]; bounds?: number[]; capacity: number
  }): (poses: Float32Array, count: number, eye: number[]) => void
  addMesh(vertices: Float32Array, indices: Uint16Array | Uint32Array): () => void
  addInstances(vertices: Float32Array, indices: Uint16Array | Uint32Array, transforms: Float32Array, options?: InstanceOptions): {
    /** Supply count to update just the active prefix within the original capacity. */
    update(data: Float32Array, count?: number): void
    remove(): void
  }
  /** Bytes cover mesh vertex, index, instance and frame buffers only.
   * Packed instances count each submitted pose once across face groups. */
  meshStats(): { draws: number; triangles: number; bytes: number; packedInstances?: number }
  setTerrain(size: number): void
  /** Submit the frame and return the number of newly generated height samples. */
  render(tick?: number): number
  done(): Promise<void>
  readHeights(): Promise<Uint8Array>
  destroy(): void
}
export function perspective(options?: Camera, aspect?: number): Float32Array
export function createRenderer(canvas: HTMLCanvasElement | OffscreenCanvas, options?: {
  terrain?: number
  shade?: string
  /** WGSL shade(world, tint, eye, seconds) for instance batches. render supplies seconds. */
  instanceShade?: string
  /** Encode linear fragment colors for sRGB display. Defaults to false. */
  srgb?: boolean
  antialias?: boolean
  onLost?: (message: string) => void
}): Promise<Renderer>
