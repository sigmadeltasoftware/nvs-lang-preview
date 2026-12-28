import type { Renderer } from './index.js'
import type { ColorRepresentation, Scene, PerspectiveCamera, SRGBColorSpace, LinearSRGBColorSpace } from './objects.js'
export * from './objects.js'

export interface WebGPURendererParameters {
  canvas?: HTMLCanvasElement | OffscreenCanvas
  powerPreference?: 'high-performance'
  antialias?: boolean
  alpha?: false
  /** Optional nvs-ion WGSL function shared by all batches. */
  shade?: string
}

export class WebGPURenderer {
  constructor(options?: WebGPURendererParameters)
  readonly isWebGPURenderer: true
  readonly domElement: HTMLCanvasElement | OffscreenCanvas
  outputColorSpace: typeof SRGBColorSpace | typeof LinearSRGBColorSpace
  onDeviceLost?: (info: { message: string }) => void
  readonly info: {
    autoReset: boolean
    render: { drawCalls: number; triangles: number }
    reset(): void
  }
  init(): Promise<this>
  setClearColor(color: ColorRepresentation, alpha?: 1): this
  setSize(width: number, height: number, updateStyle?: boolean): void
  getPixelRatio(): number
  setPixelRatio(ratio: number): void
  render(scene: Scene, camera: PerspectiveCamera, seconds?: number): void
  setAnimationLoop(callback: ((time: number) => void) | null): Promise<void>
  /** Shared CPU packing scratch only. Excludes source matrices and scene storage. */
  stagingBytes(): number
  meshStats(): ReturnType<Renderer['meshStats']>
  done(): Promise<void>
  dispose(): void
}
