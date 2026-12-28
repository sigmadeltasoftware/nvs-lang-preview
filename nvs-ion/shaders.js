import { depth } from './plan.js'

const frame = /* wgsl */ `
struct Frame {
  clip: mat4x4f,
  pixels: vec2f,
  tick: u32,
  size: u32,
  rows: vec4u,
}
@group(0) @binding(0) var<uniform> f: Frame;
const DEPTH = ${depth}u;
`

// A work item owns one whole word. All seven octaves reduce in registers,
// four adjacent bytes per store and no intermediate textures or atomics.
export const generate = frame + /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> field: array<u32>;
@group(0) @binding(2) var<storage, read> curve: array<u32>;

fn lattice(x: u32, z: u32) -> u32 {
  let h = (x*374761393u) ^ (z*668265263u);
  let v = (h ^ (h>>13u))*1274126177u;
  return (v ^ (v>>16u)) & 255u;
}
fn octave(x: u32, z: u32) -> u32 {
  let a = x>>8u;
  let b = z>>8u;
  let u = curve[x & 255u];
  let v = curve[z & 255u];
  let north = lattice(a,b)*(256u-u) + lattice(a+1u,b)*u;
  let south = lattice(a,b+1u)*(256u-u) + lattice(a+1u,b+1u)*u;
  return (north*(256u-v) + south*v)>>16u;
}
@compute @workgroup_size(64)
fn update(@builtin(global_invocation_id) id: vec3u) {
  let width = f.size / 4u;
  if (id.x >= width) { return; }
  let z = f.rows.x + id.y;
  let slot = select(id.y - f.rows.z, f.rows.y + id.y, id.y < f.rows.z);
  var packed = 0u;
  for (var i = 0u; i < 4u; i++) {
    let x = (((id.x*4u+i)*(3072u/f.size)) >> 1u) + 735u;
    var sum = 0u;
    for (var k = 0u; k < 7u; k++) {
      sum += octave(x<<k,z<<k)>>k;
    }
    packed |= (sum>>1u) << (8u*i);
  }
  field[slot*width + id.x] = packed;
}
`

export const terrain = frame + /* wgsl */ `
@group(0) @binding(1) var<storage, read> field: array<u32>;

fn samplePair(xs: vec2u, y: u32, t: f32) -> f32 {
  let row = (f.tick + y*DEPTH/f.size) % DEPTH;
  let start = row*(f.size/4u);
  let data = vec2u(field[start+xs.x/4u], field[start+xs.y/4u]);
  let h = vec2f((data >> ((xs % vec2u(4u))*8u)) & vec2u(255u));
  return mix(h.x,h.y,t);
}
// Clamp before mapping to the ring. At 1024 the logical row stride is 1.5.
fn height(st: vec2f) -> f32 {
  let end = vec2u(f.size-1u);
  let p = clamp(st*f32(f.size)-0.5, vec2f(0), vec2f(end));
  let a = vec2u(p);
  let b = min(a+1u,end);
  let xs = vec2u(a.x,b.x);
  return mix(samplePair(xs,a.y,fract(p.x)),samplePair(xs,b.y,fract(p.x)),fract(p.y))/255.;
}

struct Surface {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
}
@vertex fn hills(@builtin(vertex_index) i: u32) -> Surface {
  let uv = vec2f(f32(i%193u), f32(192u-i/193u))/192.;
  let x = uv.x*6.-3.;
  let bank = smoothstep(.05,1.9,abs(x));
  let relief = (height(uv)-.48)*1.95 + .24;
  let world = vec3f(x,relief*(.19+bank)+bank*.25,3.-uv.y*6.);
  return Surface(f.clip*vec4f(world,1.),world,uv);
}
@fragment fn shade(s: Surface) -> @location(0) vec4f {
  let n = normalize(cross(dpdy(s.world),dpdx(s.world)));
  let sun = max(0.,dot(n,normalize(vec3f(.6,.4,-.8))));
  let h = height(s.uv);
  let ground = mix(vec3f(.008,.015,.066),vec3f(.08,.14,.67),sun);
  var ink = mix(vec3f(.16,.29,1.),vec3f(.24,1.,.74),smoothstep(.32,.68,h));
  ink = mix(ink,vec3f(.94,1.,.36),smoothstep(.64,.8,h));
  let grid = vec2f(s.uv.x,s.uv.y+f32(f.tick)/f32(DEPTH))*65.;
  let width = max(fwidth(grid),vec2f(.0001));
  let lines = 1.-smoothstep(vec2f(.22),vec2f(1.05),abs(fract(grid-.5)-.5)/width);
  let contour = abs(fract(18.*h)-.5)/max(fwidth(h*18.),.001);
  let light = max(lines.y,lines.x*.5);
  let col = ground + ink*(light*(.63+.37*sun)+.19*(1.-smoothstep(.0,.9,contour)));
  return vec4f(mix(col,vec3f(.24,.59,.99),pow(s.uv.y,3.)*.8),1.);
}

@vertex fn screen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i&1u)*4.-1.,f32(i>>1u)*4.-1.,1.,1.);
}
@fragment fn sky(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let coord = vec2f(pos.x,f.pixels.y-pos.y);
  let p = (coord - f.pixels * vec2f(.5,.635)) / f.pixels.y;
  let r = length(p);
  var color = mix(vec3f(.015,.01,.095),vec3f(.23,.16,.98),exp(-abs(p.y+.15)*6.));
  color += vec3f(.12,.65,.62)*exp(-abs(p.y+.16)*10.);
  let cell = floor(coord/2.);
  let star = fract(sin(dot(cell,vec2f(12.9898,78.233)))*43758.5453);
  color += step(.996,star)*smoothstep(.1,.45,r)*.6;
  color += vec3f(.5,.43,.09)*exp(-8.*abs(r-.185));
  let stripe = step(clamp(.18-2.8*p.y,0.,.86),fract(p.y*32.));
  color = mix(color,mix(vec3f(1.,.51,.19),vec3f(.96,1.,.41),smoothstep(-.17,.09,p.y)),
              (1.-smoothstep(.183,.187,r))*stripe);
  return vec4f(color,1.);
}
`

// Keep the default unlit path free of world-space fragment inputs.
export function mesh(shade) {
  return frame + /* wgsl */ `
struct Vertex {
  @builtin(position) clip: vec4f,
  @location(0) color: vec3f,
  ${shade ? '@location(1) world: vec3f,' : ''}
}
fn place(world: vec3f, rgb: vec3f) -> Vertex {
  return Vertex(f.clip * vec4f(world,1.), rgb${shade ? ', world' : ''});
}
@vertex fn project(@location(0) pos: vec3f, @location(1) rgb: vec3f) -> Vertex {
  return place(pos,rgb);
}
@vertex fn instance(@location(0) pos: vec3f, @location(1) rgb: vec3f,
                    @location(2) x: vec4f, @location(3) y: vec4f, @location(4) z: vec4f) -> Vertex {
  let p = vec4f(pos,1.);
  return place(vec3f(dot(x,p),dot(y,p),dot(z,p)),rgb);
}
@vertex fn uniformScale(@location(0) pos: vec3f, @location(1) rgb: vec3f, @location(2) pose: vec4f) -> Vertex {
  return place(pos*pose.w + pose.xyz,rgb);
}
@vertex fn verticalScale(@location(0) pos: vec3f, @location(1) rgb: vec3f, @location(2) pose: vec4f) -> Vertex {
  return place(pos*vec3f(1.,pose.w,1.) + pose.xyz,rgb);
}
@fragment fn color(v: Vertex) -> @location(0) vec4f {
  return vec4f(v.color,1.);
}
` + (shade ? shade + /* wgsl */ `
@fragment fn paint(v: Vertex) -> @location(0) vec4f {
  let eyeTime = bitcast<vec4f>(f.rows);
  return vec4f(shade(v.world,v.color,eyeTime.xyz,eyeTime.w),1.);
}
` : '')
}
