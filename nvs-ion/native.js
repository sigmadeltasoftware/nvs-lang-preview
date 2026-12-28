import { createRenderer } from './index.js'

// Bind the fixed topology once. Read each live pose view at draw time so a
// simulation may replace it after WebAssembly.Memory grows.
export async function createNativeRenderer(canvas, scene, { onLost } = {}) {
  const renderer = await createRenderer(canvas, { shade: scene.shade, onLost })
  try {
    const updates = scene.models.map(model => renderer.addPacked(model))
    return {
      draw(seconds) {
        renderer.setCamera(scene.camera)
        for (let i = 0; i < updates.length; i++) {
          const model = scene.models[i]
          if (!Number.isInteger(model.count) || model.count < 0) throw new RangeError('Invalid instance count')
          updates[i](model.poses, model.count, scene.camera.eye)
        }
        renderer.render(seconds)
      },
      done: renderer.done,
      stats: renderer.meshStats,
      destroy: renderer.destroy,
    }
  } catch (error) {
    renderer.destroy()
    throw error
  }
}
