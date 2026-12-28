import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createPhysicsWorld} from 'nvs-ion/physics'

const floor = {position:[0,-.1,0],halfExtents:[50,.1,50],mass:0}
const cube = (x,y,velocity=[0,0,0])=>({position:[x,y,0],halfExtents:[.5,.5,.5],mass:1,velocity})
const wasm = readFileSync(process.env.RIGID_WASM ?? new URL('./physics.wasm',import.meta.url))
async function run(bodies,count) {
  const world = await createPhysicsWorld([floor,...bodies],{wasm})
  for (let i=0;i<count;i++) world.step()
  return world.bodies.map(({position:[x,y,z],rotation:q})=>({x,y,z,q}))
}

test('gravity and contact impulses preserve supports and transfer motion',async()=>{
  const [ground,drop] = await run([cube(0,10)],60)
  assert.ok(Math.abs(ground.y+.1)<1e-6)
  assert.ok(Math.abs(drop.y-5.095)<.1)
  const stack = await run(Array.from({length:10},(_,i)=>cube(0,i+.5)),120)
  for (let i=1;i<=10;i++) assert.ok(Math.abs(stack[i].y-(i-.5))<.08)
  const [,shot,target] = await run([cube(-2,5.25,[58,0,0]),cube(0,5)],6)
  assert.ok(target.x>1 && shot.x<target.x)
  assert.ok(Math.abs(target.q[2])>.01)
  const [,slide] = await run([cube(0,.5,[2,0,0])],60)
  assert.ok(slide.x>.1 && slide.x<1)
})

test('a fast secondary impact cannot drive a box through the finite floor',async()=>{
  const top = {...cube(0,1.55,[0,-120,0]),mass:50}
  const [,bottom,,outside] = await run([cube(0,.5),top,cube(52,.5,[0,-120,0])],1)
  assert.ok(bottom.y>0)
  assert.ok(outside.y<0)
})

test('world instances isolate state and reject invalid cuboids',async()=>{
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(wasm)),[])
  const pair=[floor,cube(0,10)]
  const a=await createPhysicsWorld(pair,{wasm}), b=await createPhysicsWorld(pair,{wasm,gravity:0})
  const p=a.bodies[1].position
  a.step()
  b.step()
  assert.ok(p[1]<10)
  assert.equal(b.bodies[1].position[1],10)
  await assert.rejects(createPhysicsWorld([floor,{...cube(0,0),mass:0}],{wasm}),/mass/)
  await assert.rejects(createPhysicsWorld([floor,cube(NaN,1)],{wasm}),/position/)
  await assert.rejects(createPhysicsWorld(pair,{wasm,timestep:0}),/timestep/)
})

test('compact indices keep 512 supported boxes below 2.5 MiB with all contacts',async()=>{
  const boxes=Array.from({length:512},(_,i)=>({
    ...cube(0,.5),position:[(i%32-16)*2,.5,(Math.floor(i/32)-8)*2],
  }))
  const world=await createPhysicsWorld([floor,...boxes],{wasm:new WebAssembly.Module(wasm)})
  assert.ok(world.bytes<2.5*1024*1024)
  for(let i=0;i<3;i++) assert.equal(world.step(),4*boxes.length)
  for(const body of world.bodies.slice(1)) assert.ok(Math.abs(body.velocity[1])<.001)
})

test('warm starts belong to the same body across empty contact ranges',async()=>{
  const world=await createPhysicsWorld([floor,cube(-3,.5),{...cube(0,10),mass:10},{...cube(3,.5),mass:100}],{wasm})
  assert.equal(world.step(),8)
  const [,left,middle,right]=world.bodies
  middle.position[1]=.5
  middle.velocity[1]=0
  assert.equal(world.step(),12)
  // Only the two resting bodies have a supporting impulse from the last tick.
  for(const body of [left,right]) assert.ok(Math.abs(body.velocity[1])<.1*Math.abs(middle.velocity[1]))
})
