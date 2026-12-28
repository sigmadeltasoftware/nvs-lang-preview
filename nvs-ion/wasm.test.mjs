import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

function compile(t,source) {
  const dir=mkdtempSync(join(tmpdir(),'ion-'))
  t.after(()=>rmSync(dir,{recursive:true}))
  const mir=join(dir,'test.mir'), wasm=join(dir,'test.wasm')
  writeFileSync(mir,source)
  execFileSync(process.execPath,[fileURLToPath(new URL('./native/wasm/emit.mjs',import.meta.url)),mir,'test',wasm],{stdio:'pipe'})
  const bytes=readFileSync(wasm)
  return {bytes,...new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports}
}

test('Wasm preserves checked and wrapping arithmetic and refuses unsupported signed operations',t=>{
  const sum=(kind,op)=>compile(t,`fn test(v0: ${kind}, v1: ${kind}) -> ${kind}
b0:
  v2 = ${op} ${kind} v0, v1
  ret v2
`).test
  const add=sum('u32','add')
  assert.equal(add(3,4),7)
  assert.throws(()=>add(4294967295,1),WebAssembly.RuntimeError)
  assert.equal(sum('u32','wrap add')(4294967295,1),0)
  assert.throws(()=>sum('i64','add'),/Unsupported signed arithmetic/)
})

test('Wasm uses the proven root under the public export and rejects unknown call depth',t=>{
  const {test:run}=compile(t,`entry test$fast
fn test$fast(v0: u64) -> u64 (no frame)
b0:
  ret v0
`)
  assert.equal(run(9n),9n)
  assert.throws(()=>compile(t,`fn test() -> u64
b0:
  v0 = sys depth()
  ret v0
`),/depth/)
})

test('Wasm keeps mixed record bits in locals across copies',t=>{
  const {test:run,memory}=compile(t,`fn test(v0: u64) -> u64
  s0: mem 8/8
  s1: mem 8/8
b0:
  v1 = addr s0
  v2 = addr s1
  store u64 at v1, v0
  copy v2, v1, 8/8
  v3 = load f64 at v2
  store f64 at v1, v3
  v4 = load u64 at v1
  ret v4
`)
  const bytes=new Uint8Array(memory.buffer).fill(85)
  for (const bits of [0x7ff0000000000001n,-1n,1n]) assert.equal(run(bits),bits)
  assert.ok(bytes.every(b=>b===85),'non-escaping fields spilled to memory')
})

test('Wasm vector copies preserve tail bits at the page boundary',t=>{
  const {test:copy,memory,bytes}=compile(t,`fn test(v0: ptr, v1: ptr) -> unit
b0:
  copy v0, v1, 24/8
  ret
`)
  assert.ok(bytes.includes(Buffer.from([0xfd,0,3,0,0xfd,11,3,0])), 'expected a v128 load and store')
  const data=new Uint8Array(memory.buffer), end=data.length-24
  for (const [dest,src] of [[5,end],[end,5],[end,end]]) {
    data.fill(123)
    const words=new DataView(data.buffer,src)
    words.setBigUint64(0,0x7ff0000000000001n,true)
    words.setBigUint64(8,3n,true)
    words.setBigUint64(16,0x8000000000000000n,true)
    const expected=data.slice().copyWithin(dest,src,src+24)
    copy(dest,src)
    assert.ok(data.every((b,i)=>b===expected[i]))
  }
})

test('Wasm preserves record addresses defined in a later printed block',t=>{
  const {test:run}=compile(t,`fn test(v0: u64) -> u64
  s0: mem 16/8
b0:
  br b2
b1:
  v2 = offset v1, 8
  store u64 at v2, v0
  v3 = load u64 at v2
  ret v3
b2:
  v1 = addr s0
  store u64 at v1, v0
  br b1
`)
  assert.equal(run(9n),9n)
})

test('checked index narrowing traps above the u32 range while casts wrap',t=>{
  const narrow=op=>compile(t,`fn test(v0: u64) -> u32
b0:
  v1 = ${op} u64 to u32 v0
  ret v1
`).test
  const checked=narrow('conv')
  assert.equal(checked(0n),0)
  assert.equal(checked(0xffffffffn)>>>0,4294967295)
  assert.throws(()=>checked(0x100000000n),WebAssembly.RuntimeError)
  assert.throws(()=>checked(-1n),WebAssembly.RuntimeError)
  assert.equal(narrow('cast')(0x100000001n),1)
})
