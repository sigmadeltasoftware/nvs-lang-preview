import { depth, createPlanner, fadeTable } from './plan.js'
import { generate, terrain } from './shaders.js'

async function asset(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Failed to load ' + url.pathname)
  return response
}

function grid() {
  const indices = new Uint16Array(192*192*6)
  let i = 0
  for (let y = 0; y < 192; y++) {
    for (let x = 0; x < 192; x++) {
      const a = x + y*193, b = a + 193
      indices[i++] = a
      indices[i++] = b
      indices[i++] = a + 1
      indices[i++] = b
      indices[i++] = b + 1
      indices[i++] = a + 1
    }
  }
  return indices
}

export async function makeTerrain({ device, uniform, buffer, pipeline, group }) {
  const drawing = device.createShaderModule({ code: terrain })
  const compute = device.createShaderModule({ code: generate })
  const [planner, curve, fill, sky, hills] = await Promise.all([
    asset(new URL('./ion.wasm', import.meta.url)).then(r => r.arrayBuffer()).then(createPlanner),
    asset(new URL('./fade.plan', import.meta.url)).then(r => r.text()).then(fadeTable),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: compute, entryPoint: 'update' } }),
    pipeline(drawing, 'screen', 'sky', [], true),
    pipeline(drawing, 'hills', 'shade'),
  ])
  const fade = buffer(Uint32Array.from(curve), GPUBufferUsage.STORAGE)
  const skyGroup = group(sky)
  const indices = buffer(grid(), GPUBufferUsage.INDEX)
  let size, field, fillGroup, hillsGroup, previous

  function resize(resolution) {
    if (resolution === size) return false
    if (![384,768,1024].includes(resolution)) throw new RangeError('Unsupported terrain size')
    size = resolution
    previous = undefined
    field?.destroy()
    field = device.createBuffer({ size: size*depth, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
    fillGroup = group(fill, field, fade)
    hillsGroup = group(hills, field)
    return true
  }
  function update(commands, words, tick) {
    if (tick === previous) return 0
    const plan = planner(previous, tick)
    const rows = plan[2] + plan[3]
    words[18] = tick
    words[19] = size
    words.set(plan, 20)
    device.queue.writeBuffer(uniform, 72, words.buffer, 72, 24)
    const compute = commands.beginComputePass()
    compute.setPipeline(fill)
    compute.setBindGroup(0, fillGroup)
    compute.dispatchWorkgroups(Math.ceil(size / 256), rows)
    compute.end()
    previous = tick
    return rows * size
  }
  function record(draws) {
    draws.setPipeline(sky)
    draws.setBindGroup(0, skyGroup)
    draws.draw(3)
    draws.setPipeline(hills)
    draws.setBindGroup(0, hillsGroup)
    draws.setIndexBuffer(indices, 'uint16')
    draws.drawIndexed(indices.size / 2)
  }
  // Diagnostic only. No map, readback or CPU wait on the rendering path.
  async function readHeights() {
    const tick = previous, width = size
    if (tick === undefined) throw new Error('Render before reading terrain')
    const copy = device.createBuffer({ size: field.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
    try {
      const commands = device.createCommandEncoder()
      commands.copyBufferToBuffer(field, 0, copy, 0, field.size)
      device.queue.submit([commands.finish()])
      await copy.mapAsync(GPUMapMode.READ)
      const bytes = new Uint8Array(copy.getMappedRange())
      const heights = new Uint8Array(width*width)
      for (let i = 0; i < width; i++) {
        const start = (tick + Math.floor(i*depth/width)) % depth * width
        heights.set(bytes.subarray(start, start+width), i*width)
      }
      return heights
    } finally { copy.destroy() }
  }
  return { resize, update, record, readHeights }
}
