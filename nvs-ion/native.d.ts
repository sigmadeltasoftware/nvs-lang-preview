import type { Camera, Renderer } from './index.js'

export interface NativeScene {
  camera: Camera & { eye: [number, number, number] }
  shade: string
  models: Array<Parameters<Renderer['addPacked']>[0] & { poses: Float32Array; count: number }>
}

export function createNativeRenderer(
  canvas: HTMLCanvasElement | OffscreenCanvas, scene: NativeScene, options?: { onLost?: (message: string) => void },
): Promise<{
  draw(seconds: number): void
  done: Renderer['done']
  stats: Renderer['meshStats']
  destroy: Renderer['destroy']
}>
