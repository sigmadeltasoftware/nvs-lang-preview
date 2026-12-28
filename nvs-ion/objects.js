// CPU scene data for the unlit triangle subset. Angles are in radians except camera fov.
export const FrontSide = 0, DoubleSide = 2
export const StaticDrawUsage = 35044, DynamicDrawUsage = 35048
export const LinearSRGBColorSpace = 'srgb-linear', SRGBColorSpace = 'srgb'

export class Vector3 {
  isVector3 = true
  constructor(x = 0, y = 0, z = 0) { this.set(x,y,z) }
  set(x,y,z = this.z) { this.x = x; this.y = y; this.z = z; return this }
  setScalar(s) { return this.set(s,s,s) }
  copy(v) { return this.set(v.x,v.y,v.z) }
  clone() { return new Vector3().copy(this) }
  add(v) { return this.set(this.x+v.x,this.y+v.y,this.z+v.z) }
  sub(v) { return this.set(this.x-v.x,this.y-v.y,this.z-v.z) }
  multiplyScalar(s) { return this.set(this.x*s,this.y*s,this.z*s) }
  length() { return Math.hypot(this.x,this.y,this.z) }
  normalize() { return this.multiplyScalar(1/(this.length() || 1)) }
  crossVectors(a,b) { return this.set(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x) }
  fromArray(a,i = 0) { return this.set(a[i],a[i+1],a[i+2]) }
  toArray(a = [],i = 0) { a[i] = this.x; a[i+1] = this.y; a[i+2] = this.z; return a }
}

// The first three entries select axes. The last is the handedness of that permutation.
const axes = {
  XYZ: [0,1,2,1], YZX: [1,2,0,1], ZXY: [2,0,1,1],
  XZY: [0,2,1,-1], YXZ: [1,0,2,-1], ZYX: [2,1,0,-1],
}

export class Euler {
  isEuler = true
  constructor(x = 0, y = 0, z = 0, order = 'XYZ') { this.set(x,y,z,order) }
  get x() { return this._x }
  get y() { return this._y }
  get z() { return this._z }
  get order() { return this._order }
  set x(x) { this.set(x,this.y,this.z) }
  set y(y) { this.set(this.x,y,this.z) }
  set z(z) { this.set(this.x,this.y,z) }
  set order(order) { this.set(this.x,this.y,this.z,order) }
  set(x,y,z,order = this.order,notify = true) {
    if (!Object.hasOwn(axes,order)) throw new RangeError('Unsupported rotation order')
    this._x = x; this._y = y; this._z = z; this._order = order
    if (notify) this._changed?.()
    return this
  }
  copy(e) { return this.set(e.x,e.y,e.z,e.order) }
  clone() { return new Euler().copy(this) }
  setFromQuaternion(q,order = this.order,notify = true) {
    const [i,j,k,sign] = axes[order]
    const m = rotationMatrix.makeRotationFromQuaternion(q).elements
    const sine = sign*m[4*k+i]
    const singular = Math.abs(sine) >= .9999999
    const angles = []
    angles[i] = singular ? Math.atan2(sign*m[4*j+k],m[4*j+j]) : Math.atan2(-sign*m[4*k+j],m[4*k+k])
    angles[j] = Math.asin(Math.max(-1,Math.min(1,sine)))
    angles[k] = singular ? 0 : Math.atan2(-sign*m[4*j+i],m[4*i+i])
    return this.set(angles[0],angles[1],angles[2],order,notify)
  }
}

export class Quaternion {
  isQuaternion = true
  constructor(x = 0, y = 0, z = 0, w = 1) { this.set(x,y,z,w) }
  get x() { return this._x }
  get y() { return this._y }
  get z() { return this._z }
  get w() { return this._w }
  set x(x) { this.set(x,this.y,this.z,this.w) }
  set y(y) { this.set(this.x,y,this.z,this.w) }
  set z(z) { this.set(this.x,this.y,z,this.w) }
  set w(w) { this.set(this.x,this.y,this.z,w) }
  set(x,y,z,w,notify = true) {
    this._x = x; this._y = y; this._z = z; this._w = w
    if (notify) this._changed?.()
    return this
  }
  copy(q) { return this.set(q.x,q.y,q.z,q.w) }
  clone() { return new Quaternion().copy(this) }
  identity() { return this.set(0,0,0,1) }
  normalize() {
    const n = Math.hypot(this.x,this.y,this.z,this.w)
    return n ? this.set(this.x/n,this.y/n,this.z/n,this.w/n) : this.identity()
  }
  setFromAxisAngle(axis,angle) {
    const s = Math.sin(angle/2)
    return this.set(s*axis.x,s*axis.y,s*axis.z,Math.cos(angle/2))
  }
  setFromEuler(e,notify = true) {
    const [i,j,k,sign] = axes[e.order]
    const angles = [e.x/2,e.y/2,e.z/2]
    const a = angles[i], b = angles[j], c = angles[k]
    const ca = Math.cos(a), cb = Math.cos(b), cc = Math.cos(c)
    const sa = Math.sin(a), sb = Math.sin(b), sc = Math.sin(c)
    // Hamilton product of the three axis quaternions in the requested order.
    const q = []
    q[i] = sa*cb*cc + sign*ca*sb*sc
    q[j] = ca*sb*cc - sign*sa*cb*sc
    q[k] = ca*cb*sc + sign*sa*sb*cc
    return this.set(q[0],q[1],q[2],ca*cb*cc - sign*sa*sb*sc,notify)
  }
  setFromRotationMatrix(matrix) {
    const m = matrix.elements
    const trace = m[0]+m[5]+m[10]
    if (trace > 0) {
      const d = 2*Math.sqrt(1+trace)
      return this.set((m[6]-m[9])/d,(m[8]-m[2])/d,(m[1]-m[4])/d,d/4)
    }
    // Use the largest diagonal when w is near zero.
    const i = m[0] > m[5] && m[0] > m[10] ? 0 : m[5] > m[10] ? 1 : 2
    const j = (i+1)%3, k = (i+2)%3
    const d = 2*Math.sqrt(1+2*m[5*i]-trace)
    const q = []
    q[i] = d/4
    q[j] = (m[4*i+j]+m[4*j+i])/d
    q[k] = (m[4*i+k]+m[4*k+i])/d
    return this.set(q[0],q[1],q[2],(m[4*j+k]-m[4*k+j])/d)
  }
}

export class Matrix4 {
  isMatrix4 = true
  elements = []
  constructor(...values) { if (values.length) this.set(...values); else this.identity() }
  // Accept rows at the API boundary, store columns for instanceMatrix.
  set(a,b,c,d, e,f,g,h, i,j,k,l, m,n,o,p) {
    const t = this.elements
    t[0] = a; t[4] = b; t[8] = c; t[12] = d
    t[1] = e; t[5] = f; t[9] = g; t[13] = h
    t[2] = i; t[6] = j; t[10] = k; t[14] = l
    t[3] = m; t[7] = n; t[11] = o; t[15] = p
    return this
  }
  identity() { return this.set(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1) }
  copy(m) { return this.fromArray(m.elements) }
  clone() { return new Matrix4().copy(this) }
  fromArray(a,offset = 0) {
    for (let i=0; i<16; i++) this.elements[i] = a[offset+i]
    return this
  }
  toArray(a = [],offset = 0) {
    for (let i=0; i<16; i++) a[offset+i] = this.elements[i]
    return a
  }
  setPosition(x,y,z) {
    if (x?.isVector3) return this.setPosition(x.x,x.y,x.z)
    this.elements[12] = x; this.elements[13] = y; this.elements[14] = z
    return this
  }
  makeTranslation(x,y,z) { return this.identity().setPosition(x,y,z) }
  makeScale(x,y,z) { return this.set(x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1) }
  makeRotationX(angle) {
    const s = Math.sin(angle), c = Math.cos(angle)
    return this.set(1,0,0,0, 0,c,-s,0, 0,s,c,0, 0,0,0,1)
  }
  makeRotationY(angle) {
    const s = Math.sin(angle), c = Math.cos(angle)
    return this.set(c,0,s,0, 0,1,0,0, -s,0,c,0, 0,0,0,1)
  }
  makeRotationZ(angle) {
    const s = Math.sin(angle), c = Math.cos(angle)
    return this.set(c,-s,0,0, s,c,0,0, 0,0,1,0, 0,0,0,1)
  }
  makeRotationFromQuaternion(q) { return this.compose(origin,q,unitScale) }
  makeRotationFromEuler(e) { return this.makeRotationFromQuaternion(new Quaternion().setFromEuler(e)) }
  compose(position,q,scale) {
    const { x,y,z,w } = q
    const a = scale.x, b = scale.y, c = scale.z
    return this.set(
      a*(1-2*(y*y+z*z)), b*2*(x*y-z*w), c*2*(x*z+y*w), position.x,
      a*2*(x*y+z*w), b*(1-2*(x*x+z*z)), c*2*(y*z-x*w), position.y,
      a*2*(x*z-y*w), b*2*(y*z+x*w), c*(1-2*(x*x+y*y)), position.z,
      0,0,0,1,
    )
  }
  multiply(m) { return this.multiplyMatrices(this,m) }
  premultiply(m) { return this.multiplyMatrices(m,this) }
  multiplyMatrices(a,b) {
    const left = this === a ? a.elements.slice() : a.elements
    const right = b.elements
    for (let j=0; j<16; j+=4) {
      const x = right[j], y = right[j+1], z = right[j+2], w = right[j+3]
      for (let i=0; i<4; i++) {
        this.elements[j+i] = left[i]*x + left[4+i]*y + left[8+i]*z + left[12+i]*w
      }
    }
    return this
  }
}

const origin = new Vector3(), unitScale = new Vector3(1,1,1), rotationMatrix = new Matrix4()

function updateWorldTransform(object) {
  if (object.matrixAutoUpdate) object.updateMatrix()
  if (object.parent) object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix)
  else object.matrixWorld.copy(object.matrix)
  object.matrixWorldNeedsUpdate = false
}

export class Object3D {
  isObject3D = true
  name = ''
  parent = null
  children = []
  visible = true
  frustumCulled = true
  position = new Vector3()
  up = new Vector3(0,1,0)
  scale = new Vector3(1,1,1)
  rotation = new Euler()
  quaternion = new Quaternion()
  matrix = new Matrix4()
  matrixWorld = new Matrix4()
  matrixAutoUpdate = true
  matrixWorldNeedsUpdate = false
  constructor() {
    this.rotation._changed = () => this.quaternion.setFromEuler(this.rotation,false)
    this.quaternion._changed = () => this.rotation.setFromQuaternion(this.quaternion,this.rotation.order,false)
  }
  add(...nodes) {
    for (const node of nodes) {
      if (!(node instanceof Object3D)) throw new TypeError('Expected an Object3D')
      for (let p = this; p; p = p.parent) {
        if (p === node) throw new Error('Scene graph cycle')
      }
      node.removeFromParent()
      node.parent = this
      this.children.push(node)
    }
    return this
  }
  remove(...nodes) {
    for (const node of nodes) {
      const index = this.children.indexOf(node)
      if (index < 0) continue
      this.children.splice(index,1)
      node.parent = null
    }
    return this
  }
  removeFromParent() { this.parent?.remove(this); return this }
  clear() {
    for (const child of this.children) child.parent = null
    this.children.length = 0
    return this
  }
  traverse(callback) {
    callback(this)
    for (const child of this.children) child.traverse(callback)
  }
  traverseVisible(callback) {
    if (!this.visible) return
    callback(this)
    for (const child of this.children) child.traverseVisible(callback)
  }
  updateMatrix() {
    this.matrix.compose(this.position,this.quaternion,this.scale)
    this.matrixWorldNeedsUpdate = true
  }
  updateMatrixWorld(force = false) {
    const changed = force || this.matrixAutoUpdate || this.matrixWorldNeedsUpdate
    if (changed) updateWorldTransform(this)
    for (const child of this.children) child.updateMatrixWorld(changed)
  }
  updateWorldMatrix(updateParents,updateChildren) {
    if (updateParents) this.parent?.updateWorldMatrix(true,false)
    updateWorldTransform(this)
    if (updateChildren) for (const child of this.children) child.updateWorldMatrix(false,true)
  }
  lookAt(x,y,z) {
    const target = x?.isVector3 ? x : new Vector3(x,y,z)
    this.updateWorldMatrix(true,false)
    const forward = new Vector3().fromArray(this.matrixWorld.elements,12).sub(target)
    if (!this.isCamera) forward.multiplyScalar(-1)
    if (!forward.length()) forward.z = 1
    forward.normalize()
    const right = new Vector3().crossVectors(this.up,forward)
    if (!right.length()) {
      // Break ties at a pole using the same small tilt as the reference camera.
      if (Math.abs(this.up.z) === 1) forward.x += .0001
      else forward.z += .0001
      forward.normalize()
      right.crossVectors(this.up,forward)
    }
    right.normalize()
    const top = new Vector3().crossVectors(forward,right)
    const basis = new Matrix4().set(
      right.x,top.x,forward.x,0, right.y,top.y,forward.y,0, right.z,top.z,forward.z,0, 0,0,0,1,
    )
    if (this.parent) {
      // Convert the target orientation back into parent space. As in Three,
      // lookAt requires an orthogonal parent basis with uniform scale.
      const m = this.parent.matrixWorld.elements
      const a = new Vector3().fromArray(m).normalize()
      const b = new Vector3().fromArray(m,4).normalize()
      const c = new Vector3().fromArray(m,8).normalize()
      basis.premultiply(new Matrix4().set(a.x,a.y,a.z,0, b.x,b.y,b.z,0, c.x,c.y,c.z,0, 0,0,0,1))
    }
    this.quaternion.setFromRotationMatrix(basis)
  }
}

export class Group extends Object3D { isGroup = true }
export class Scene extends Object3D { isScene = true }

export class PerspectiveCamera extends Object3D {
  isCamera = true
  isPerspectiveCamera = true
  projectionMatrix = new Matrix4()
  constructor(fov = 50, aspect = 1, near = .1, far = 2000) {
    super()
    this.fov = fov; this.aspect = aspect; this.near = near; this.far = far
    this.updateProjectionMatrix()
  }
  updateProjectionMatrix() {
    // Default camera clip convention. The GPU path derives its own 0..1 depth from these parameters.
    const { near, far, fov, aspect } = this
    const y = 1/Math.tan(fov*Math.PI/360)
    this.projectionMatrix.set(y/aspect,0,0,0, 0,y,0,0, 0,0,(far+near)/(near-far),2*near*far/(near-far), 0,0,-1,0)
  }
}

export class BufferAttribute {
  isBufferAttribute = true
  usage = StaticDrawUsage
  version = 0
  updateRanges = []
  constructor(array,itemSize,normalized = false) {
    if (!ArrayBuffer.isView(array) || !Number.isInteger(itemSize) || itemSize < 1 || array.length%itemSize !== 0)
      throw new TypeError('Expected a typed array of complete attribute items')
    this.array = array
    this.itemSize = itemSize
    this.count = array.length/itemSize
    this.normalized = normalized
  }
  set needsUpdate(value) { if (value) this.version++ }
  setUsage(usage) { this.usage = usage; return this }
  addUpdateRange(start,count) { this.updateRanges.push({ start,count }) }
  clearUpdateRanges() { this.updateRanges.length = 0 }
}

export class Float32BufferAttribute extends BufferAttribute {
  constructor(array,itemSize,normalized) { super(new Float32Array(array),itemSize,normalized) }
}

function checkedIndex(index) {
  if (index !== null && (!(index instanceof BufferAttribute) || index.itemSize !== 1 ||
      !(index.array instanceof Uint16Array || index.array instanceof Uint32Array) || index.count !== index.array.length))
    throw new TypeError('Expected a scalar Uint16 or Uint32 index attribute')
  return index
}

export class BufferGeometry {
  isBufferGeometry = true
  attributes = {}
  index = null
  disposeVersion = 0
  dispose() { this.disposeVersion++ }
  setAttribute(name,attribute) { this.attributes[name] = attribute; return this }
  getAttribute(name) { return this.attributes[name] }
  deleteAttribute(name) { delete this.attributes[name]; return this }
  getIndex() { return checkedIndex(this.index) }
  setIndex(index) {
    if (Array.isArray(index)) {
      if (index.some(i => !Number.isInteger(i) || i < 0 || i > 0xffffffff)) throw new RangeError('Invalid index')
      const Type = index.some(i => i >= 65535) ? Uint32Array : Uint16Array
      index = new Type(index)
    }
    if (index instanceof Uint16Array || index instanceof Uint32Array) index = new BufferAttribute(index,1)
    this.index = checkedIndex(index)
    return this
  }
}

// Each unlit face stores the upper edge first, then the lower edge.
function faces(geometry,positions,segments) {
  if (segments.some(n => n !== 1)) throw new RangeError('Only one segment per axis is supported')
  const index = []
  for (let i=0; i<positions.length/3; i+=4) index.push(i,i+2,i+1,i+2,i+3,i+1)
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3)).setIndex(index)
}

export class BoxGeometry extends BufferGeometry {
  constructor(width = 1,height = 1,depth = 1,...segments) {
    super()
    const x = width/2, y = height/2, z = depth/2
    faces(this,[
       x, y, z,  x, y,-z,  x,-y, z,  x,-y,-z,
      -x, y,-z, -x, y, z, -x,-y,-z, -x,-y, z,
      -x, y,-z,  x, y,-z, -x, y, z,  x, y, z,
      -x,-y, z,  x,-y, z, -x,-y,-z,  x,-y,-z,
      -x, y, z,  x, y, z, -x,-y, z,  x,-y, z,
       x, y,-z, -x, y,-z,  x,-y,-z, -x,-y,-z,
    ],segments)
  }
}

export class PlaneGeometry extends BufferGeometry {
  constructor(width = 1,height = 1,...segments) {
    super()
    const x = width/2, y = height/2
    faces(this,[-x,y,0, x,y,0, -x,-y,0, x,-y,0],segments)
  }
}

function linear(byte) {
  const v = byte/255
  return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4
}

export class Color {
  isColor = true
  constructor(r = 0xffffff,g,b) { this.set(r,g,b) }
  set(r,g,b) {
    if (r?.isColor) return this.copy(r)
    if (g !== undefined && b !== undefined) return this.setRGB(r,g,b)
    if (typeof r === 'string' && /^#[0-9a-f]{6}$/i.test(r)) r = parseInt(r.slice(1),16)
    return this.setHex(r)
  }
  setHex(rgb) {
    if (!Number.isInteger(rgb) || rgb < 0 || rgb > 0xffffff) throw new TypeError('Expected a 24-bit RGB color')
    return this.setRGB(linear(rgb >> 16),linear((rgb >> 8)&255),linear(rgb&255))
  }
  setRGB(r,g,b) { this.r = r; this.g = g; this.b = b; return this }
  copy(c) { return this.setRGB(c.r,c.g,c.b) }
  clone() { return new Color(this) }
  toArray(a = [],i = 0) { a[i] = this.r; a[i+1] = this.g; a[i+2] = this.b; return a }
}

export class MeshBasicMaterial {
  isMaterial = true
  isMeshBasicMaterial = true
  disposeVersion = 0
  constructor({color,vertexColors = false,side = FrontSide,visible = true,...options} = {}) {
    for (const key of Object.keys(options)) throw new TypeError('Unsupported material option ' + key)
    if (side !== FrontSide && side !== DoubleSide) throw new TypeError('Unsupported material side')
    this.color = new Color(color)
    this.vertexColors = vertexColors
    this.side = side
    this.visible = visible
  }
  dispose() { this.disposeVersion++ }
}

export class Mesh extends Object3D {
  isMesh = true
  constructor(geometry = new BufferGeometry(),material = new MeshBasicMaterial()) {
    super()
    this.geometry = geometry
    this.material = material
  }
}

export class InstancedMesh extends Mesh {
  isInstancedMesh = true
  disposeVersion = 0
  constructor(geometry,material,count) {
    super(geometry,material)
    if (!Number.isSafeInteger(count) || count < 0) throw new RangeError('Invalid instance count')
    this.count = count
    const array = new Float32Array(count*16)
    for (let i=0; i<array.length; i+=16) array[i] = array[i+5] = array[i+10] = array[i+15] = 1
    this.instanceMatrix = new BufferAttribute(array,16)
  }
  setMatrixAt(index,matrix) { matrix.toArray(this.instanceMatrix.array,index*16) }
  getMatrixAt(index,matrix) { matrix.fromArray(this.instanceMatrix.array,index*16) }
  dispose() { this.disposeVersion++ }
}
