// Fixed-length, uniquely owned nvs lists in one private Wasm instance.
// MIR layout is [pointer, length, capacity] in eight-byte slots, with the
// owner count immediately before the payload. Body views stay live across ticks.
async function instantiate(wasm) {
  if (!wasm) {
    const response=await fetch(new URL('./physics.wasm',import.meta.url))
    if (!response.ok) throw new Error('Cannot load nvs-ion physics')
    wasm=await response.arrayBuffer()
  }
  const result=await WebAssembly.instantiate(wasm)
  return (result.instance ?? result).exports
}
function vector(data,size,name) {
  if (data?.length!==size || !Array.from(data).every(Number.isFinite))
    throw new RangeError('Invalid '+name)
  return data
}

export async function createPhysicsWorld(boxes,{wasm,timestep=1/60,gravity=-9.81}={}) {
  const count=boxes.length
  if (count<2 || count>16384) throw new RangeError('Expected a floor and up to 16383 dynamic boxes')
  if (!(timestep>0 && timestep<=.017) || !Number.isFinite(timestep)) throw new RangeError('Invalid timestep')
  if (!Number.isFinite(gravity) || gravity>0) throw new RangeError('Expected nonpositive gravity')
  const host=await instantiate(wasm)
  const base=Number(host.base), pairs=Math.max(256,8*count)
  // Unversioned modules use the original 64-bit index layout. Never
  // reserve the smaller buffers for an older module passed by a caller.
  const abi=Number(host.abi??1)
  if (abi!==1 && abi!==2) throw new RangeError('Unsupported nvs-ion physics ABI')
  const index=abi===2 ? 4 : 8
  const layout=[[count,136],[count,224],[pairs,abi===2?64:80],[Math.max(1024,28*count),80],
    [2*pairs,abi===2?40:48],[2*count,index],[Math.max(512,32*count),2*index],[65536,index],
    [count,index],[count,40],[pairs,index],[24,24],[12,32]]
  // Each owned list starts with an eight-byte reference count, including
  // the list after an odd number of four-byte indices.
  let required=base+layout.length*24+32
  const starts=layout.map(([length,stride])=>{
    const start=required+8
    required=start+Math.ceil(length*stride/8)*8
    return start
  })
  host.memory.grow(Math.max(0,Math.ceil((required-host.memory.buffer.byteLength)/65536)))
  const buffer=host.memory.buffer, words=new DataView(buffer)
  starts.forEach((start,i)=>{
    const field=base+i*24, length=layout[i][0]
    words.setBigUint64(start-8,1n,true)
    words.setUint32(field,start,true)
    words.setBigUint64(field+8,BigInt(length),true)
    words.setBigUint64(field+16,BigInt(length),true)
  })
  const offset=starts[0]
  const bodies=boxes.map(({position,halfExtents,mass,rotation=[0,0,0,1],velocity=[0,0,0],angularVelocity=[0,0,0]},i)=>{
    vector(position,3,'position')
    vector(halfExtents,3,'halfExtents')
    vector(rotation,4,'rotation')
    vector(velocity,3,'velocity')
    vector(angularVelocity,3,'angularVelocity')
    if (!Number.isFinite(mass) || (i===0 ? mass!==0 : mass<=0)) throw new RangeError('Invalid mass')
    if (halfExtents.some(h=>h<=0)) throw new RangeError('Invalid halfExtents')
    if (Math.abs(Math.hypot(...rotation)-1)>.00001) throw new RangeError('Expected unit rotation')
    if (!i && (rotation[3]!==1 || [...rotation.slice(0,3),...velocity,...angularVelocity].some(x=>x!==0)))
      throw new RangeError('Floor must be level and fixed')
    const row=new Float64Array(buffer,offset+136*i,17)
    row.set([...position,...rotation,...halfExtents,mass,...velocity,...angularVelocity])
    return {position:row.subarray(0,3),rotation:row.subarray(3,7),
      velocity:row.subarray(11,14),angularVelocity:row.subarray(14,17)}
  })
  return {bodies,bytes:buffer.byteLength,step:()=>Number(host.step(base,timestep,gravity))}
}
