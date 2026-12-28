// Matrix4 is column-major. A draw can use just one shader, so an arbitrary
// mix of the two compact families must retain all three affine rows.
export function transformLayout(m, count, previous) {
  let uniform = true, vertical = true
  for (let i = 0; i < count * 16; i += 16) {
    if (m[i+3] !== 0 || m[i+7] !== 0 || m[i+11] !== 0 || m[i+15] !== 1)
      throw new RangeError('Expected affine instance matrices')
    // Float32 components cannot overflow a double when added.
    if (!Number.isFinite(m[i]+m[i+1]+m[i+2]+m[i+4]+m[i+5]+m[i+6]+m[i+8]+m[i+9]+m[i+10]+m[i+12]+m[i+13]+m[i+14]))
      throw new RangeError('Expected finite instance matrices')
    const rotated = m[i+1] || m[i+2] || m[i+4] || m[i+6] || m[i+8] || m[i+9]
    if (rotated) uniform = vertical = false
    if (m[i] !== m[i+5] || m[i+10] !== m[i+5]) uniform = false
    if (m[i] !== 1 || m[i+10] !== 1) vertical = false
  }
  if (vertical && previous === 'vertical') return 'vertical'
  return uniform ? 'uniform' : vertical ? 'vertical' : 'affine'
}

export function writeTransforms(m, count, layout, out) {
  if (layout !== 'affine') {
    for (let i = 0, j = 0; i < count * 16; i += 16, j += 4) {
      out[j] = m[i+12]
      out[j+1] = m[i+13]
      out[j+2] = m[i+14]
      out[j+3] = m[i+5]
    }
    return
  }
  for (let i = 0, j = 0; i < count * 16; i += 16) {
    for (let row = i; row < i + 3; row++) {
      out[j++] = m[row]
      out[j++] = m[row+4]
      out[j++] = m[row+8]
      out[j++] = m[row+12]
    }
  }
}

function geometryData(position, color, index, tint, mirrored) {
  if (position?.itemSize !== 3 || !(position.array instanceof Float32Array))
    throw new TypeError('Expected Float32 xyz positions')
  const n = position.count
  if (color && (color.count !== n || ![3,4].includes(color.itemSize) ||
      !(color.array instanceof Float32Array || (color.array instanceof Uint8Array && color.normalized))))
    throw new TypeError('Expected RGB or RGBA float or normalized byte colors')
  const vertices = new Float32Array(n*6)
  const scale = color?.normalized && color.array instanceof Uint8Array ? 1/255 : 1
  const rgb = [tint.r,tint.g,tint.b]
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) {
      vertices[i*6+j] = position.array[i*3+j]
      vertices[i*6+j+3] = rgb[j] * (color ? color.array[i*color.itemSize+j]*scale : 1)
    }
  }
  let indices
  if (index === null) {
    indices = n > 65535 ? new Uint32Array(n) : new Uint16Array(n)
    for (let i = 0; i < n; i++) indices[i] = i
  } else indices = index.array
  if (mirrored) {
    indices = indices.slice()
    for (let i = 0; i < indices.length; i += 3) {
      const first = indices[i]
      indices[i] = indices[i+1]
      indices[i+1] = first
    }
  }
  return { vertices, indices }
}

function reflected(m) {
  return m[0]*(m[5]*m[10]-m[6]*m[9]) - m[4]*(m[1]*m[10]-m[2]*m[9]) + m[8]*(m[1]*m[6]-m[2]*m[5]) < 0
}

const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]

// Keep the public instance matrix as the source whenever possible. A parent
// transform needs a scratch array, but never changes the caller's matrices.
function instanceWorld(batch, mesh, count) {
  const local = mesh.instanceMatrix.array
  const world = mesh.matrixWorld
  if (identity.every((v,i) => world.elements[i] === v)) return local
  if (!batch.world || batch.world.length < count*16) batch.world = new Float32Array(count*16)
  const temp = batch.temp ??= world.clone()
  for (let i = 0; i < count*16; i += 16) {
    temp.fromArray(local,i).premultiply(world).toArray(batch.world,i)
  }
  return batch.world
}

function syncBatch(cache, batch) {
  const { mesh, mirrored, members } = batch
  const attribute = mesh.instanceMatrix
  const count = attribute ? mesh.count : members.length
  if (!Number.isInteger(count) || count < 0 || (attribute && count > attribute.count))
    throw new RangeError('Invalid instance count')
  const { geometry, material } = mesh
  if (!material?.isMeshBasicMaterial || ![0,2].includes(material.side) || material.transparent ||
      material.map || material.wireframe || material.opacity < 1)
    throw new TypeError('Expected opaque MeshBasicMaterial with FrontSide or DoubleSide')
  const { position, color } = geometry.attributes
  const colors = material.vertexColors ? color : null
  const index = geometry.getIndex()
  const tint = material.color
  const signature = [geometry,material,position,position?.version,colors,colors?.version,index,index?.version,
    geometry.disposeVersion,material.disposeVersion,mesh.disposeVersion,material.side,mirrored,tint.r,tint.g,tint.b]
  const rebuild = !batch.handle || signature.some((v,i) => batch.signature[i] !== v)
  if (!batch.visible || !count) {
    if (rebuild) {
      batch.handle?.remove()
      batch.handle = undefined
      batch.signature = undefined
    } else if (batch.count) batch.handle.update(empty,0)
    batch.count = 0
    return
  }
  let dirty = rebuild || batch.retry || batch.count !== count
  let matrices
  if (attribute) {
    const world = mesh.matrixWorld.elements
    dirty ||= batch.attribute !== attribute || batch.version !== attribute.version ||
      world.some((v,i) => batch.parent[i] !== v)
    if (!dirty) return
    matrices = instanceWorld(batch,mesh,count)
  } else {
    if (!batch.world || batch.world.length < count*16) batch.world = new Float32Array(count*16)
    matrices = batch.world
    for (let i = 0; i < count; i++) {
      const e = members[i].matrixWorld.elements
      for (let j = 0; j < 16; j++) {
        const value = Math.fround(e[j])
        if (matrices[i*16+j] !== value) dirty = true
        matrices[i*16+j] = value
      }
    }
    if (!dirty) return
  }

  // Ordinary objects write into the cached matrix array before validation.
  // An invalid frame must be rechecked even if the caller resubmits it unchanged.
  batch.retry = true
  const layout = transformLayout(matrices,count,batch.layout)
  const capacity = attribute ? attribute.count : matrices.length/16
  const replace = rebuild || layout !== batch.layout || capacity !== batch.capacity
  // Both mapped initial uploads and queue.writeBuffer copy before returning.
  // One scratch buffer can serve every batch without retaining copies per mesh.
  const length = capacity * (layout === 'affine' ? 12 : 4)
  if (cache.staging.length < length) cache.staging = new Float32Array(length)
  const data = cache.staging.length === length ? cache.staging : cache.staging.subarray(0,length)
  writeTransforms(matrices,count,layout,data)
  if (replace) {
    const { vertices, indices } = geometryData(position,colors,index,tint,mirrored)
    const side = material.side === 2 ? 'double' : 'front'
    const handle = cache.renderer.addInstances(vertices,indices,data,{ layout, count, side })
    position.clearUpdateRanges()
    colors?.clearUpdateRanges()
    index?.clearUpdateRanges()
    batch.handle?.remove()
    Object.assign(batch,{ handle, signature, capacity, layout })
  } else {
    batch.handle.update(data,count)
  }
  batch.retry = false
  batch.count = count
  if (attribute) {
    batch.attribute = attribute
    batch.version = attribute.version
    batch.parent = mesh.matrixWorld.elements.slice()
    attribute.clearUpdateRanges()
  }
}

const empty = new Float32Array(0)

export class SceneBatches {
  constructor(renderer) {
    this.staging = empty
    this.renderer = renderer
    this.batches = new Map()
    this.groups = new WeakMap()
  }

  // Group ordinary opaque meshes by resource identity and front-face winding.
  key(mesh, mirrored) {
    if (mesh.isInstancedMesh) return mesh
    let materials = this.groups.get(mesh.geometry)
    if (!materials) this.groups.set(mesh.geometry, materials = new WeakMap())
    let keys = materials.get(mesh.material)
    if (!keys) materials.set(mesh.material, keys = [{},{}])
    return keys[Number(mirrored)]
  }

  sync(scene) {
    for (const batch of this.batches.values()) {
      batch.members.length = 0
      batch.mesh = undefined
    }
    const visit = (node, parentVisible) => {
      const visible = parentVisible && node.visible
      if (node.isMesh) {
        if (!node.material?.isMeshBasicMaterial || !node.geometry?.isBufferGeometry)
          throw new TypeError('Expected BufferGeometry and a single MeshBasicMaterial')
        const mirrored = reflected(node.matrixWorld.elements)
        const key = this.key(node,mirrored)
        let batch = this.batches.get(key)
        if (!batch) this.batches.set(key, batch = { members: [] })
        if (visible && node.material.visible && !node.isInstancedMesh) batch.members.push(node)
        batch.mesh = node
        batch.mirrored = mirrored
        batch.visible = node.isInstancedMesh ? visible && node.material.visible : batch.members.length > 0
      }
      for (const child of node.children) visit(child,visible)
    }
    visit(scene,true)
    for (const [key,batch] of this.batches) {
      if (batch.mesh) syncBatch(this,batch)
      else {
        batch.handle?.remove()
        this.batches.delete(key)
      }
    }
  }

  stagingBytes() { return this.staging.byteLength }

  dispose() {
    this.staging = empty
    for (const batch of this.batches.values()) batch.handle?.remove()
    this.batches.clear()
  }
}
