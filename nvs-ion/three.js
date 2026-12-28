import { createRenderer } from './index.js'
import { SceneBatches } from './batches.js'
import { Color, LinearSRGBColorSpace, SRGBColorSpace, Scene, PerspectiveCamera } from './objects.js'
export * from './objects.js'

function projection(camera) {
  const m = camera.matrixWorld.elements
  return {
    eye: [m[12], m[13], m[14]],
    target: [m[12]-m[8], m[13]-m[9], m[14]-m[10]],
    up: [m[4], m[5], m[6]],
    fov: camera.fov, aspect: camera.aspect, near: camera.near, far: camera.far,
  }
}

export class WebGPURenderer {
  #gpu
  #batches
  #pending
  #closed = false
  #ratio = 1
  #width
  #height
  #space = SRGBColorSpace
  #shade
  #antialias
  #clear = new Color(0)
  #animation
  #generation = 0

  isWebGPURenderer = true
  info = {
    autoReset: true,
    render: { drawCalls: 0, triangles: 0 },
    reset() { this.render.drawCalls = this.render.triangles = 0 },
  }

  constructor({ canvas = document.createElement('canvas'), shade, antialias, alpha, ...options } = {}) {
    if (alpha || Object.keys(options).some(key => key !== 'powerPreference') ||
        (options.powerPreference && options.powerPreference !== 'high-performance'))
      throw new TypeError('Expected an opaque WebGPU canvas and high-performance adapter')
    this.domElement = canvas
    this.#width = canvas.width
    this.#height = canvas.height
    this.#shade = shade
    this.#antialias = antialias
  }

  get outputColorSpace() { return this.#space }
  set outputColorSpace(space) {
    if (space !== SRGBColorSpace && space !== LinearSRGBColorSpace) throw new RangeError('Unsupported color space')
    if (this.#pending && space !== this.#space) throw new Error('Set outputColorSpace before init')
    this.#space = space
  }

  async init() {
    if (this.#closed) throw new Error('Renderer disposed')
    this.#pending ??= createRenderer(this.domElement, {
      antialias: this.#antialias, instanceShade: this.#shade, srgb: this.#space === SRGBColorSpace,
      onLost: message => { this.dispose(); this.onDeviceLost?.({ message }) },
    }).then(gpu => {
      if (this.#closed) {
        gpu.destroy()
        throw new Error('Renderer disposed')
      }
      gpu.setClearColor(...this.#clear.toArray())
      this.#gpu = gpu
      this.#batches = new SceneBatches(gpu)
    }).catch(error => {
      this.#pending = undefined
      throw error
    })
    await this.#pending
    return this
  }

  setClearColor(value, alpha = 1) {
    if (alpha !== 1) throw new RangeError('Only opaque backgrounds are supported')
    this.#clear.set(value)
    this.#gpu?.setClearColor(...this.#clear.toArray())
    return this
  }

  getPixelRatio() { return this.#ratio }
  setPixelRatio(ratio) {
    if (!(Number.isFinite(ratio) && ratio > 0)) throw new RangeError('Invalid pixel ratio')
    this.#ratio = ratio
    this.setSize(this.#width,this.#height,false)
  }
  setSize(width,height,updateStyle = true) {
    const w = Math.floor(width*this.#ratio), h = Math.floor(height*this.#ratio)
    if (!(w > 0 && h > 0 && Number.isFinite(w+h))) throw new RangeError('Invalid display size')
    if (this.#gpu) this.#gpu.resize(w,h)
    else { this.domElement.width = w; this.domElement.height = h }
    this.#width = width
    this.#height = height
    if (updateStyle && this.domElement.style) {
      this.domElement.style.width = width+'px'
      this.domElement.style.height = height+'px'
    }
  }

  render(scene,camera,seconds = 0) {
    if (!this.#gpu) throw new Error('Call and await init() before rendering')
    if (!(scene instanceof Scene && camera instanceof PerspectiveCamera))
      throw new TypeError('Expected an nvs-ion Scene and PerspectiveCamera')
    if (scene.background || scene.fog || scene.overrideMaterial)
      throw new TypeError('Scene backgrounds, fog and override materials are unsupported')
    scene.updateMatrixWorld()
    camera.updateWorldMatrix(true,false)
    this.#gpu.setCamera(projection(camera))
    this.#batches.sync(scene)
    this.#gpu.render(seconds)
    if (this.info.autoReset) this.info.reset()
    const {draws,triangles} = this.meshStats()
    this.info.render.drawCalls += draws
    this.info.render.triangles += triangles
  }

  async setAnimationLoop(callback) {
    const generation = ++this.#generation
    if (this.#animation != null) cancelAnimationFrame(this.#animation)
    this.#animation = undefined
    if (!callback) return
    await this.init()
    if (generation !== this.#generation) return
    const tick = time => {
      this.#animation = requestAnimationFrame(tick)
      callback(time)
    }
    this.#animation = requestAnimationFrame(tick)
  }

  stagingBytes() { return this.#batches?.stagingBytes() ?? 0 }
  meshStats() { return this.#gpu?.meshStats() ?? {bytes:0,draws:0,triangles:0} }
  async done() { await this.#gpu?.done() }
  dispose() {
    this.#closed = true
    this.#generation++
    if (this.#animation != null) cancelAnimationFrame(this.#animation)
    this.#batches?.dispose()
    this.#gpu?.destroy()
    this.#gpu = this.#batches = undefined
  }
}
