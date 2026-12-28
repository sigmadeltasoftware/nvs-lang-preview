// Direct Wasm backend for ion's fixed-storage kernels. The nvs frontend
// supplies checked, optimized MIR. No source parsing or host runtime.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const [input,exportName,output,abi]=process.argv.slice(2)
let entry=exportName
const functions=new Map()
let fn,block
for (const line of readFileSync(input,'utf8').trim().split('\n')) {
  // The checked root can have a different name from the public ABI.
  if (line.startsWith('entry ')) {entry=line.slice(6);continue}
  const match=line.match(/^fn (.+?)\((.*)\) -> (.+?)(?: \(no frame\))?$/)
  if (match) {
    const [,name,params,ret]=match
    fn={name,ret,params:params ? params.split(', ').map(p=>p.split(': ')[1]):[],
      slots:new Map(),blocks:new Map(),size:ret.startsWith('mem ')?parseInt(ret.slice(4)):0}
    functions.set(name,fn)
  } else if (line.startsWith('b')) {
    block={id:line.slice(0,-1),code:[],pred:[]}
    fn.blocks.set(block.id,block)
  } else if (/^  s\d+:/.test(line)) fn.slots.set(...line.trim().split(': '))
  else if (line.trim()) block.code.push(line.trim())
}

// The call graph is closed, nonrecursive and single-threaded. Assign each
// function a disjoint scratch frame, so calls need no dynamic stack checks.
const active=new Set(), path=new Set()
function visit(name) {
  assert.ok(!path.has(name),'Recursive kernel '+name)
  if (active.has(name)) return
  const f=functions.get(name)
  assert.ok(f,'Missing MIR function '+name)
  active.add(name)
  path.add(name)
  for (const b of f.blocks.values()) for (const line of b.code) {
    const call=line.match(/\bcall (?:\w+ )?([^ (]+)\(/)
    if (call) visit(call[1])
  }
  path.delete(name)
}
visit(entry)
const names=[...active]

// Collapse natural loops into regions. Each region is a DAG, so a forward
// edge becomes a branch to a block end and a back edge targets a Wasm loop.
function regions(f) {
  const blocks=f.blocks, loops=new Map(), seen=new Set(), stack=new Set()
  for (const b of blocks.values()) {
    b.term=b.code.pop()
    b.next=(b.term.match(/\bb\d+/g)||[]).map(id=>blocks.get(id))
    for (const dest of b.next) dest.pred.push(b)
  }
  function walk(b) {
    if (seen.has(b)) return
    seen.add(b); stack.add(b)
    for (const dest of b.next) {
      if (stack.has(dest)) {
        const loop=loops.get(dest) ?? new Set([dest])
        const todo=[b]
        while (todo.length) {
          const n=todo.pop()
          if (!loop.has(n)) {loop.add(n); todo.push(...n.pred)}
        }
        loops.set(dest,loop)
      } else walk(dest)
    }
    stack.delete(b)
  }
  walk(blocks.get('b0'))
  function group(nodes,header) {
    const owner=new Map([...nodes].map(b=>[b,b]))
    const children=new Map()
    for (const [head,body] of [...loops].sort((a,b)=>a[1].size-b[1].size)) {
      if (head===header || !nodes.has(head) || body.size>=nodes.size && header) continue
      children.set(head,body)
      for (const b of body) owner.set(b,head)
    }
    const incoming=new Map([...new Set(owner.values())].map(b=>[b,new Set()]))
    for (const b of nodes) for (const dest of b.next) {
      if (nodes.has(dest) && owner.get(b)!==owner.get(dest) && dest!==header)
        incoming.get(owner.get(dest)).add(owner.get(b))
    }
    const result=[]
    while (incoming.size) {
      const row=[...incoming].find(([,pred])=>!pred.size)
      assert.ok(row,'Irreducible control flow in '+f.name)
      const [b]=row
      incoming.delete(b)
      for (const pred of incoming.values()) pred.delete(b)
      result.push({b,loop:children.has(b)?group(children.get(b),b):null})
    }
    assert.equal(result[0].b,header||blocks.get('b0'))
    return result
  }
  return group(seen,null)
}

// A statically addressed record that never escapes can live entirely in
// Wasm locals. A dynamic address, partial store or call keeps the whole slot
// in memory. Preserve every bit when an eight-byte field crosses a copy.
function promote(f) {
  const aliases=new Map(), unsafe=new Set()
  for (const b of f.blocks.values()) for (const line of b.code) {
    const m=line.match(/^(v\d+) = (addr|offset) ([sv]\d+)(?:, (\d+))?$/)
    if (!m) continue
    const [,dst,op,key,delta]=m
    if (op==='addr') aliases.set(dst,{slot:key,offset:0})
    else if (aliases.has(key)) {
      const {slot,offset}=aliases.get(key)
      if (Number(delta)%8) unsafe.add(slot)
      aliases.set(dst,{slot,offset:offset+Number(delta)})
    }
  }
  for (const b of f.blocks.values()) for (const line of b.code) {
    // A dominating block can be printed after its users. If the first
    // pass missed a derived address, keep its parent slot in memory.
    const address=line.match(/^(v\d+) = (?:addr|offset) /)
    if ((address && aliases.has(address[1])) ||
        /^(v\d+ = load|store) (?:f64|u64|i64) at /.test(line) ||
        /^copy v\d+, v\d+, \d+\/8$/.test(line)) continue
    for (const v of line.match(/\bv\d+\b/g)??[]) if (aliases.has(v)) unsafe.add(aliases.get(v).slot)
  }
  for (const [key,{slot}] of aliases)
    if (unsafe.has(slot)) aliases.delete(key)
  return aliases
}

function leb(value,signed=false) {
  let n=BigInt(value)
  const out=[]
  do {
    const b=Number(n & 127n)
    n>>=7n
    const more=signed ? n!==((b&64)?-1n:0n):n!==0n
    out.push(b|(more?128:0))
    if (!more) return out
  } while (out.length<10)
  throw Error('Integer out of range')
}
const vector=bytes=>[...leb(bytes.length),...bytes]
const list=rows=>[...leb(rows.length),...rows.flat()]
const string=s=>vector([...Buffer.from(s)])
const I32=0x7f,I64=0x7e,F64=0x7c
function type(t) {
  if (t==='f64') return F64
  if (t==='u64'||t==='i64') return I64
  if (['ptr','bool','u8','u32'].includes(t) || /^(agg|&mut|&) /.test(t)) return I32
  throw Error('Unsupported MIR type '+t)
}
const comparison={eq:0,ne:1,lt:2,gt:3,le:4,ge:5}
const arithmetic={add:0,sub:1,mul:2,div:4,rem:6,and:7,or:8,xor:9,shl:10,shr:12}
const memory={bool:[0x2d,0x3a,0],u8:[0x2d,0x3a,0],u32:[0x28,0x36,2],ptr:[0x28,0x36,2],
  u64:[0x29,0x37,3],i64:[0x29,0x37,3],f64:[0x2b,0x39,3]}
let scratch=16
function compile(f) {
  const params=f.params.map(type), results=f.ret==='unit'||f.size ? []:[type(f.ret)]
  const locals=new Map(), types=[], code=[], targets=[]
  function local(id,t) {
    if (locals.has(id)) return locals.get(id)
    const index=types.length
    types.push(t); locals.set(id,index)
    return index
  }
  params.forEach((t,i)=>local('v'+i,t))
  if (f.size) {params.push(I32);local('out',I32)}
  const addresses=new Map(), aliases=promote(f)
  const promoted=new Set([...aliases.values()].map(({slot})=>slot))
  for (const [id,t] of f.slots) {
    if (t.startsWith('mem ')) {
      if (promoted.has(id)) continue
      addresses.set(id,scratch)
      scratch+=Math.ceil(parseInt(t.slice(4))/8)*8
    } else local(id,type(t))
  }
  const emit=(...args)=>code.push(...args)
  function get(id) {
    assert.ok(locals.has(id),'Unknown '+id+' in '+f.name)
    emit(0x20,...leb(locals.get(id)))
  }
  const set=(id,t)=>emit(0x21,...leb(local(id,t)))
  const num=n=>emit(0x41,...leb(n,true))
  const trapIf=()=>emit(0x04,0x40,0,0x0b)
  const copy=()=>emit(0xfc,10,0,0)
  function field(key,offset=0) {
    const pointer=aliases.get(key)
    if (!pointer) return
    const id=pointer.slot+'.'+(pointer.offset+offset)
    local(id,F64)
    return id
  }
  function transfer(dest,src,n) {
    if (!aliases.has(dest) && !aliases.has(src) && (n>128 || n%8)) {
      get(dest);get(src);num(n);copy()
      return
    }
    assert.equal(n%8,0)
    let i=0
    // MIR copy permits disjoint or identical ranges. Keep scalar access
    // for the last eight bytes and for fields held in Wasm locals.
    if (!aliases.has(dest) && !aliases.has(src)) {
      for (;i+16<=n;i+=16) {
        get(dest);get(src)
        emit(0xfd,0,3,...leb(i),0xfd,11,3,...leb(i))
      }
    }
    for (;i<n;i+=8) {
      const a=field(src,i), b=field(dest,i)
      if (!b) get(dest)
      if (a) get(a)
      else {get(src);emit(0x2b,3,...leb(i))}
      if (b) set(b,F64)
      else emit(0x39,3,...leb(i))
    }
  }
  function instruction(line) {
    const [,dst,body]=line.match(/^(?:(v\d+) = )?(.+)$/)
    const parts=body.split(/[, ()]+/).filter(Boolean)
    const mode=['exact','wrap'].includes(parts[0]) ? parts.shift():'checked'
    const [op,t,a,b]=parts
    function put(kind) {assert.ok(dst); set(dst,kind)}
    if (aliases.has(dst)) return
    if (op==='const') {
      const k=type(t)
      if (k===F64) {
        const bytes=Buffer.alloc(8)
        bytes.writeBigUInt64LE(BigInt(a))
        emit(0x44,...bytes)
      } else emit(k===I64?0x42:0x41,...leb(BigInt.asIntN(k===I64?64:32,BigInt(a)),true))
      put(k)
    } else if (op==='addr') {
      assert.ok(addresses.has(t),'Expected aggregate '+t)
      num(addresses.get(t)); put(I32)
    } else if (op==='offset' || op==='index') {
      get(t)
      if (op==='index') {get(a); emit(0xa7); num(b); emit(0x6c)}
      else num(a)
      emit(0x6a); put(I32)
    } else if (op==='load' || op==='store') {
      if (a==='at') {
        const slot=field(b)
        if (slot) {
          if (op==='load') {
            get(slot)
            if (t!=='f64') emit(0xbd)  // i64.reinterpret_f64
            put(type(t))
          } else {
            get(parts[4])
            if (t!=='f64') emit(0xbf)  // f64.reinterpret_i64
            set(slot,F64)
          }
          return
        }
        const [read,write,align]=memory[t]
        get(b)
        if (op==='load') {emit(read,align,0);put(type(t))}
        else {get(parts[4]);emit(write,align,0)}
      } else {
        const k=type(f.slots.get(t))
        if (op==='load') {get(t);put(k)}
        else {get(a);set(t,k)}
      }
    } else if (op==='copy') {
      transfer(t,a,parseInt(b))
    } else if (op==='call') {
      const [,callee,args,out]=body.match(/^call (?:\w+ )?([^ (]+)\((.*?)\)(?: into (v\d+))?$/)
      if (args) args.split(', ').forEach(get)
      if (out) get(out)
      emit(0x10,...leb(names.indexOf(callee)))
      if (dst) put(type(functions.get(callee).ret))
    } else if (op==='math') {
      get(a);emit({abs:0x99,floor:0x9c,sqrt:0x9f}[t]);put(F64)
    } else if (op==='sys') {
      // Only uniquely owned fixed lists cross the ABI. A resize is an error.
      if (t==='alloc') {emit(0);put(I32)}
      else if (t==='move' || t==='fill') {
        get(a);get(b);get(parts[4]);emit(0xa7)
        if (t==='move') copy()
        else emit(0xfc,11,0)
      } else throw Error('Unsupported MIR system operation '+body)
    } else if (op==='cast' || op==='conv') {
      const v=parts[4]
      if (op==='conv' && t==='i64' && b==='u64') {get(v);emit(0x42,0,0x53);trapIf()}
      if (op==='conv' && b==='u32' && type(t)===I64) {
        get(v);emit(0x42,...leb(4294967295n,true),0x56);trapIf()
      }
      if (op==='conv' && b==='u8') {get(v);num(255);emit(0x4b);trapIf()}
      get(v)
      if (t==='f64' && b==='i64') emit(0xb0)
      else if (b==='f64') emit(t==='i64'?0xb9:0xba)
      else if (type(t)!==type(b)) emit(type(t)===I64?0xa7:0xad)
      put(type(b))
    } else if (op==='not' && t==='bool') {get(a);emit(0x45);put(I32)}
    else if (op==='neg' && t==='f64') {get(a);emit(0x9a);put(F64)}
    else if (op in comparison) {
      const k=type(t), c=comparison[op]
      get(a);get(b)
      emit(k===F64 ? 0x61+c : (k===I64?0x51:0x46)+(c<2?c:2*c-2+(t==='i64'?0:1)))
      put(I32)
    } else if (op in arithmetic) {
      const k=type(t),wide=k===I64
      if (t==='i64' && (mode==='checked' || !['add','sub','mul'].includes(op)))
        throw Error('Unsupported signed arithmetic '+body)
      if (t==='u8' || (wide && (op==='shr' || op==='shl'))) throw Error('Unsupported width '+body)
      get(a);get(b)
      emit(k===F64 ? {add:0xa0,sub:0xa1,mul:0xa2,div:0xa3}[op] : (wide?0x7c:0x6a)+arithmetic[op])
      put(k)
      // Preserve source traps. 'exact' operations have already been proved by nvs.
      if (mode==='checked' && k!==F64) {
        if (op==='add'||op==='sub') {
          get(op==='add'?dst:a);get(op==='add'?a:b);emit(wide?0x54:0x49);trapIf()
        } else if (op==='mul') {
          get(b);emit(wide?0x50:0x45,0x04,0x40,0x05)
          get(dst);get(b);emit(wide?0x80:0x6e);get(a);emit(wide?0x52:0x47);trapIf();emit(0x0b)
        } else if (op==='shr'||op==='shl') {get(b);num(32);emit(0x4f);trapIf()}
      }
    } else if (op==='trap') emit(0)
    else throw Error('Unsupported MIR instruction '+line)
  }
  function br(id,conditional) {
    const pos=targets.lastIndexOf(id)
    assert.ok(pos>=0,'Invalid branch in '+f.name+' to '+id)
    emit(conditional?0x0d:0x0c,...leb(targets.length-1-pos))
  }
  function body({b}) {
    for (const line of b.code) instruction(line)
    const term=b.term
    if (term.startsWith('br ')) {
      if (b.next.length===2) {
        get(term.split(/[ ,]/)[1])
        br(b.next[0].id,true)
      }
      br(b.next.at(-1).id,false)
    } else if (term.startsWith('switch ')) {
      for (const [,value,dest] of term.matchAll(/(\d+): (b\d+)/g)) {
        get(term.split(' ')[1]);num(value);emit(0x46);br(dest,true)
      }
      br(b.next.at(-1).id,false)
    } else if (term==='unreachable') emit(0)
    else if (term.startsWith('ret')) {
      if (f.size) {transfer('out',term.slice(7),f.size)}
      else if (term!=='ret') get(term.slice(4))
      emit(0x0f)
    } else throw Error('Unsupported terminator '+term)
  }
  function region(nodes) {
    for (let i=nodes.length-1;i>0;i--) {
      emit(0x02,0x40);targets.push(nodes[i].b.id)
    }
    nodes.forEach((node,i)=>{
      if (i) {emit(0x0b);targets.pop()}
      if (node.loop) {
        emit(0x03,0x40);targets.push(node.b.id)
        region(node.loop)
        emit(0x0b);targets.pop()
      } else body(node)
    })
  }
  region(regions(f))
  emit(0,0x0b)
  assert.ok(code.every(Number.isInteger),'Invalid opcode in '+f.name)
  const declarations=types.slice(params.length).map(t=>[1,t])
  return {signature:[0x60,...vector(params),...vector(results)],body:vector([...list(declarations),...code])}
}
const compiled=names.map(n=>compile(functions.get(n)))
const section=(id,bytes)=>[id,...vector(bytes)]
const heap=Math.ceil(scratch/16)*16
const globals=[[I32,0,0x41,...leb(heap,true),0x0b]]
const exports=[[...string(exportName),0,0],[...string('memory'),2,0],[...string('base'),3,0]]
if (abi!==undefined) {
  globals.push([I32,0,0x41,...leb(abi,true),0x0b])
  exports.push([...string('abi'),3,1])
}
const bytes=Uint8Array.from([0,97,115,109,1,0,0,0,
  ...section(1,list(compiled.map(f=>f.signature))),
  ...section(3,list(compiled.map((_,i)=>leb(i)))),
  ...section(5,list([[0,...leb(Math.ceil((heap+16)/65536))]])),
  ...section(6,list(globals)),
  ...section(7,list(exports)),
  ...section(10,list(compiled.map(f=>f.body)))])
const module=new WebAssembly.Module(bytes)
assert.deepEqual(WebAssembly.Module.imports(module),[])
writeFileSync(output,bytes)
