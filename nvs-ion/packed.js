// Axis groups are ordered mixed, +X, -X, +Y, -Y, +Z, -Z. Cull an entire
// group only when the eye is behind every possible plane in the bounds.
export function visibleFaces(eye, transform, bounds, i = 0) {
  const x = eye[0]-transform[i], y = eye[1]-transform[i+1], z = eye[2]-transform[i+2]
  return 1 | (x >= -bounds[0] ? 2 : 0) | (x <= bounds[0] ? 4 : 0) |
    (y >= 0 ? 8 : 0) | (y <= bounds[1]*transform[i+3] ? 16 : 0) |
    (z >= -bounds[2] ? 32 : 0) | (z <= bounds[2] ? 64 : 0)
}

// Fixed-point positions, RGB8 diffuse and translation + positive Y scale.
// The caller supplies one WGSL shade(world, diffuse, eye, seconds) function.
export async function makePacked({ device, buffer, pipeline, group, shade }) {
  const module = device.createShaderModule({ code: /* wgsl */ `
struct Frame { clip: mat4x4f, pixels: vec2f, tick: u32, size: u32, eyeTime: vec4f }
@group(0) @binding(0) var<uniform> frame: Frame;
struct Vertex {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) tint: vec3f,
}
@vertex fn place(@location(0) xyz: vec4i, @location(1) tint: vec4f,
                 @location(2) pose: vec4f) -> Vertex {
  let world = vec3f(xyz.xyz)*(vec3f(1.,pose.w,1.)/128.) + pose.xyz;
  return Vertex(frame.clip*vec4f(world,1.),world,tint.rgb);
}
${shade}
@fragment fn paint(input: Vertex) -> @location(0) vec4f {
  return vec4f(shade(input.world,input.tint,frame.eyeTime.xyz,frame.eyeTime.w),1.);
}
` })
  const info = await module.getCompilationInfo()
  const error = info.messages.find(m => m.type === "error")
  if (error) throw new Error("Packed shader line " + error.lineNum + " " + error.message)
  const pipe = await pipeline(module,'place','paint',[
    { arrayStride:12, attributes:[
      { shaderLocation:0, offset:0, format:'sint16x4' },
      { shaderLocation:1, offset:8, format:'unorm8x4' },
    ] },
    { arrayStride:16, stepMode:'instance', attributes:[{ shaderLocation:2, offset:0, format:'float32x4' }] },
  ],false,'back')
  const bindings = group(pipe)
  const batches = []
  let draws = 0, triangles = 0, packedInstances = 0, bytes = 0
  function add({ vertices, indices, groups, bounds, capacity }) {
    if (vertices.length%12 || indices.length%3 || groups.reduce((a,b)=>a+b,0)!==indices.length ||
        groups.length!==7 || !Number.isInteger(capacity) || capacity<1) throw new RangeError('Invalid packed batch')
    const v = buffer(vertices,GPUBufferUsage.VERTEX)
    const ix = buffer(indices,GPUBufferUsage.INDEX)
    const transforms = device.createBuffer({ size:capacity*16, usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST })
    bytes += v.size + ix.size + transforms.size
    const sorted = bounds && new Float32Array(capacity*4)
    const counts = new Uint32Array(128), offsets = counts.slice()
    const masks = bounds && new Uint8Array(capacity)
    let size = 0
    function update(poses, count, eye) {
      if (count > capacity || count*4 > poses.length) throw new RangeError('Too many instances')
      size = count
      if (!count) return
      if (!bounds) {
        device.queue.writeBuffer(transforms,0,poses,0,count*4)
        return
      }
      counts.fill(0)
      for (let i=0; i<count; i++) {
        const mask = visibleFaces(eye,poses,bounds,i*4)
        masks[i] = mask
        counts[mask]++
      }
      let start = 0
      for (let i=0; i<128; i++) {
        offsets[i] = start
        start += counts[i]
      }
      for (let i=0; i<count; i++) {
        const to = 4*offsets[masks[i]]++
        for (let k=0; k<4; k++) sorted[to+k] = poses[i*4+k]
      }
      device.queue.writeBuffer(transforms,0,sorted,0,count*4)
    }
    function draw(pass) {
      if (!size) return
      pass.setVertexBuffer(0,v)
      pass.setVertexBuffer(1,transforms)
      pass.setIndexBuffer(ix,'uint16')
      if (!bounds) {
        pass.drawIndexed(indices.length,size)
        packedInstances += size
        triangles += indices.length/3*size
        draws++
        return
      }
      for (let m=1; m<128; m++) {
        const count = counts[m]
        if (!count) continue
        const previousDraws = draws
        let first = 0, length = 0
        for (let face=0; face<=7; face++) {
          if (m & (1<<face)) length += groups[face]
          else {
            if (length) {
              pass.drawIndexed(length,count,first,0,offsets[m]-count)
              triangles += length/3*count
              draws++
            }
            first += length + (groups[face] ?? 0)
            length = 0
          }
        }
        // A mask can issue several disjoint face draws for the same poses.
        if (draws !== previousDraws) packedInstances += count
      }
    }
    batches.push(draw)
    return update
  }
  function draw(pass) {
    draws = triangles = packedInstances = 0
    pass.setPipeline(pipe)
    pass.setBindGroup(0,bindings)
    for (const submit of batches) submit(pass)
  }
  return { add, draw, stats: () => ({ bytes, draws, triangles, packedInstances }) }
}
