import { makePacked } from './packed.js'
import { mesh } from './shaders.js'
import { makeTerrain } from './terrain.js'

function unit(v) {
  const length = Math.hypot(...v)
  if (!Number.isFinite(length) || !length) throw new RangeError('Degenerate camera')
  return v.map(x => x / length)
}
function cross([x,y,z], [a,b,c]) {
  return [y*c-z*b, z*a-x*c, x*b-y*a]
}
function dot([x,y,z], [a,b,c]) {
  return x*a + y*b + z*c
}

// Column-major, right handed, depth 0 at the near plane and 1 at the far plane.
export function perspective({
  eye = [0,.66,3], target = [0,.05,-2], up = [0,1,0],
  fov = 55, near = .05, far = 14, aspect: cameraAspect = 1,
} = {}, aspect = cameraAspect) {
  if (!(aspect > 0 && near > 0 && far > near && fov > 0 && fov < 180) ||
      !Number.isFinite(aspect + far)) throw new RangeError('Invalid projection')
  const z = unit(eye.map((value, i) => value - target[i]))
  const x = unit(cross(up,z))
  const y = cross(z,x)
  const sy = 1 / Math.tan(fov * Math.PI / 360)
  const sx = sy / aspect
  const sz = far / (near - far)
  return new Float32Array([
    sx*x[0], sy*y[0], sz*z[0], -z[0],
    sx*x[1], sy*y[1], sz*z[1], -z[1],
    sx*x[2], sy*y[2], sz*z[2], -z[2],
    -sx*dot(x,eye), -sy*dot(y,eye), sz*(near-dot(z,eye)), dot(z,eye),
  ])
}

const depthFormat = 'depth24plus'
const layout = [{ arrayStride: 24, attributes: [
  { shaderLocation: 0, offset: 0, format: 'float32x3' },
  { shaderLocation: 1, offset: 12, format: 'float32x3' },
] }]

// A 3x4 affine matrix, written in row order. No fourth row to upload.
const instanced = [...layout, { arrayStride: 48, stepMode: 'instance',
  attributes: [0,1,2].map(i => ({ shaderLocation: i+2, offset: i*16, format: 'float32x4' })),
}]

// A translation and a single scale, applied to all axes or just Y.
const compact = [...layout, { arrayStride: 16, stepMode: 'instance',
  attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x4' }],
}]

export async function createRenderer(canvas, { terrain = 0, onLost, shade, instanceShade, srgb = false, antialias = false } = {}) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  const context = canvas.getContext('webgpu')
  if (!adapter || !context) throw new Error('WebGPU unavailable')
  const device = await adapter.requestDevice()
  const canvasFormat = navigator.gpu.getPreferredCanvasFormat()
  const format = srgb ? canvasFormat + '-srgb' : canvasFormat
  const view = srgb ? { format } : undefined
  const { queue } = device
  const sampleCount = antialias ? 4 : 1
  let multisample
  let closed = false, surface, depth, camera, bundle, geometry, packed, module
  const variants = new Map()
  const fragment = instanceShade ? 'paint' : 'color'
  const meshes = new Set()
  const frame = new ArrayBuffer(96)
  const floats = new Float32Array(frame)
  const words = new Uint32Array(frame)
  const uniform = device.createBuffer({ size: frame.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const color = { view: null, clearValue: [0,0,0,1], loadOp: 'clear', storeOp: 'store' }
  const z = { view: null, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' }
  const pass = { colorAttachments: [color], depthStencilAttachment: z }
  device.lost.then(info => { if (!closed) { destroy(); onLost?.(info.message) } })

  function buffer(data, usage, length = data.length) {
    const gpu = device.createBuffer({ size: Math.ceil(data.byteLength / 4)*4, usage, mappedAtCreation: true })
    new data.constructor(gpu.getMappedRange(), 0, length).set(length === data.length ? data : data.subarray(0,length))
    gpu.unmap()
    return gpu
  }
  function descriptor(module, vertex, fragment, buffers = [], background = false, cullMode = 'none') {
    return {
      layout: 'auto', primitive: { cullMode }, multisample: { count: sampleCount },
      vertex: { module, entryPoint: vertex, buffers },
      fragment: { module, entryPoint: fragment, targets: [{ format }] },
      depthStencil: { format: depthFormat, depthWriteEnabled: !background, depthCompare: background ? 'always' : 'less' },
    }
  }
  function pipeline(...args) {
    return device.createRenderPipelineAsync(descriptor(...args))
  }
  function group(pipeline, ...resources) {
    return device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [uniform,...resources].map((buffer,binding) => ({ binding, resource: { buffer } })),
    })
  }
  function bind(pipe) {
    return { pipe, bindings: group(pipe) }
  }
  function variant(layout, side) {
    const key = layout + '-' + side
    if (!variants.has(key)) {
      const vertex = layout === 'affine' ? 'instance' : layout + 'Scale'
      const buffers = layout === 'affine' ? instanced : compact
      const cull = side === 'front' ? 'back' : 'none'
      variants.set(key, bind(device.createRenderPipeline(descriptor(module,vertex,fragment,buffers,false,cull))))
    }
    return variants.get(key)
  }
  function setCamera(options) {
    const clip = perspective(options, options?.aspect ?? canvas.width / canvas.height)
    camera = options
    floats.set(clip)
    floats[16] = canvas.width
    floats[17] = canvas.height
    queue.writeBuffer(uniform, 0, frame, 0, 72)
  }
  function setClearColor(r,g,b) {
    color.clearValue = [r,g,b,1]
  }
  function resize(width, height) {
    if (depth && width === canvas.width && height === canvas.height) return
    if (![width,height].every(x => Number.isInteger(x) && x > 0 && x <= device.limits.maxTextureDimension2D))
      throw new RangeError('Invalid display size')
    canvas.width = width
    canvas.height = height
    depth?.destroy()
    const attachment = { size: [width,height], sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT }
    depth = device.createTexture({ ...attachment, format: depthFormat })
    if (sampleCount > 1) {
      multisample?.destroy()
      multisample = device.createTexture({ ...attachment, format })
      color.view = multisample.createView()
      color.storeOp = 'discard'
    }
    z.view = depth.createView()
    setCamera(camera)
  }
  function register(vertices, indices, style, transforms, instances = 1, length) {
    if (!(vertices instanceof Float32Array && vertices.length && vertices.length % 6 === 0 &&
          (indices instanceof Uint16Array || indices instanceof Uint32Array) && indices.length &&
          indices.length % 3 === 0 && !indices.some(i => i >= vertices.length / 6)))
      throw new RangeError('Expected interleaved xyz/rgb vertices and triangle indices')
    const item = {
      style, instances,
      vertices: buffer(vertices, GPUBufferUsage.VERTEX),
      indices: buffer(indices, GPUBufferUsage.INDEX),
      type: indices.BYTES_PER_ELEMENT === 2 ? 'uint16' : 'uint32',
      count: indices.length,
      transforms: transforms && buffer(transforms, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, length),
    }
    meshes.add(item)
    bundle = undefined
    function remove() {
      if (!meshes.delete(item)) return
      item.vertices.destroy()
      item.indices.destroy()
      item.transforms?.destroy()
      bundle = undefined
    }
    return { item, remove }
  }
  function addMesh(vertices, indices) {
    return register(vertices, indices, geometry).remove
  }
  function addInstances(vertices, indices, transforms, { layout = 'affine', side = 'double', count } = {}) {
    if (!['uniform','vertical','affine'].includes(layout) || !['front','double'].includes(side))
      throw new RangeError('Invalid instance layout or side')
    const stride = layout === 'affine' ? 12 : 4
    if (!(transforms instanceof Float32Array && transforms.length && transforms.length % stride === 0))
      throw new RangeError('Expected complete instance transforms')
    const capacity = transforms.length / stride
    function checkCount(n) {
      if (!Number.isInteger(n) || n < 0 || n > capacity) throw new RangeError('Invalid instance count')
    }
    if (count === undefined) count = capacity
    checkCount(count)
    const { item, remove } = register(vertices, indices, variant(layout,side), transforms, count, count*stride)
    function update(data, count) {
      if (!meshes.has(item)) throw new Error('Removed batch')
      if (!(data instanceof Float32Array) || data.length % stride ||
          (count === undefined && data.byteLength !== item.transforms.size))
        throw new RangeError('Expected complete instance transforms')
      if (count === undefined) count = item.instances
      checkCount(count)
      if (count*stride > data.length) throw new RangeError('Too few instance transforms')
      if (count) queue.writeBuffer(item.transforms, 0, data, 0, count*stride)
      if (item.instances !== count) {
        item.instances = count
        bundle = undefined
      }
    }
    return { update, remove }
  }
  function meshStats() {
    const extra = packed?.stats()
    let draws = extra?.draws ?? 0, triangles = extra?.triangles ?? 0, bytes = uniform.size + (extra?.bytes ?? 0)
    for (const item of meshes) {
      bytes += item.vertices.size + item.indices.size + (item.transforms?.size ?? 0)
      if (item.instances) draws++
      triangles += item.count / 3 * item.instances
    }
    const stats = { draws, triangles, bytes }
    if (extra) stats.packedInstances = extra.packedInstances
    return stats
  }
  function record() {
    const draws = device.createRenderBundleEncoder({ sampleCount, colorFormats: [format], depthStencilFormat: depthFormat })
    surface?.record(draws)
    for (const item of meshes) {
      if (!item.instances) continue
      draws.setPipeline(item.style.pipe)
      draws.setBindGroup(0, item.style.bindings)
      draws.setVertexBuffer(0, item.vertices)
      if (item.transforms) draws.setVertexBuffer(1, item.transforms)
      draws.setIndexBuffer(item.indices, item.type)
      draws.drawIndexed(item.count, item.instances)
    }
    return [draws.finish()]
  }
  function setTerrain(size) {
    if (!surface) throw new Error('Create the renderer with a terrain resolution first')
    if (surface.resize(size)) bundle = undefined
  }
  function render(tick = 0) {
    if (closed) throw new Error('Renderer closed')
    if (packed || instanceShade) {
      floats.set(camera?.eye ?? [0,.66,3],20)
      floats[23] = tick
      queue.writeBuffer(uniform,80,frame,80,16)
    }
    const commands = device.createCommandEncoder()
    const samples = surface ? surface.update(commands, words, tick) : 0
    if (!bundle) bundle = record()
    const image = context.getCurrentTexture().createView(view)
    if (multisample) color.resolveTarget = image
    else color.view = image
    const draw = commands.beginRenderPass(pass)
    if (meshes.size || surface) draw.executeBundles(bundle)
    packed?.draw(draw)
    draw.end()
    queue.submit([commands.finish()])
    return samples
  }
  function destroy() {
    if (closed) return
    closed = true
    meshes.clear()
    context.unconfigure()
    device.destroy()
  }
  try {
    context.configure({ device, format: canvasFormat, viewFormats: srgb ? [format] : [], alphaMode: 'opaque' })
    device.pushErrorScope('validation')
    if ((shade || instanceShade) && terrain) throw new Error('Custom shading and terrain need separate frame layouts')
    if (shade) packed = await makePacked({ device, buffer, pipeline, group, shade })
    module = device.createShaderModule({ code: mesh(instanceShade) })
    const [plain, instances, landscape] = await Promise.all([
      pipeline(module,'project','color',layout),
      pipeline(module,'instance',fragment,instanced),
      terrain ? makeTerrain({ device, uniform, buffer, pipeline, group }) : undefined,
    ])
    variants.set('affine-double', bind(instances))
    geometry = bind(plain)
    surface = landscape
    resize(canvas.width, canvas.height)
    if (surface) setTerrain(terrain)
    const error = await device.popErrorScope()
    if (error) throw new Error(error.message)
    return {
      resize, setCamera, setClearColor, addMesh, addInstances, meshStats, setTerrain, render, destroy,
      addPacked(model) {
        if (!packed) throw new Error('Provide a WGSL shade function')
        return packed.add(model)
      },
      done: () => queue.onSubmittedWorkDone(),
      readHeights: async () => {
        if (!surface) throw new Error('No terrain')
        return surface.readHeights()
      },
    }
  } catch (error) {
    destroy()
    throw error
  }
}
