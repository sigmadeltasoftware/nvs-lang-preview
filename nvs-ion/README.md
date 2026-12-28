# nvs-ion

A standalone WebGPU renderer. The ES module has no runtime dependencies. It owns the device, canvas, perspective camera, depth buffer, pipelines and indexed meshes. Optional terrain uses an nvs planner compiled to WebAssembly and a WGSL compute pass. The browser selects the graphics driver.

Run `python3 -m http.server 4621 --bind 127.0.0.1` here. Open the [terrain flight](http://127.0.0.1:4621/demo.html) or the [instanced scene](http://127.0.0.1:4621/scene.html) in a browser with WebGPU enabled. Both demos work offline. The terrain example loads the included Wasm and fade table. The scene uses the Three.js-style API directly. Serve your app over HTTPS or localhost.

## Choose an entry point

| Import | Use it for |
| --- | --- |
| `nvs-ion` or `nvs-ion/core` | Direct vertex, index and instance buffers |
| `nvs-ion/three` | A standalone subset of the Three.js WebGPU scene API |
| `nvs-ion/native` | A fixed set of packed models with live pose arrays, updated per frame |
| `nvs-ion/physics` | Fixed-step rigid body dynamics for cuboids |

The three rendering entry points share the same WebGPU device and pipeline implementation. Only the scene entry point loads scene objects. From this repository, install the package in another project with `npm install /path/to/nvs-lang-preview/nvs-ion`. Serve your application over HTTPS or localhost.

## Port an unlit scene

For a scene within the supported subset, change the import from `three/webgpu` to `nvs-ion/three`. Create every object with the same module. This example runs with either import.

```js
import * as T from 'nvs-ion/three'

const canvas = document.querySelector('canvas')
const renderer = new T.WebGPURenderer({ canvas })
renderer.setSize(960, 540)
await renderer.init()
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100)
camera.position.z = 5
const boxes = new T.InstancedMesh(
  new T.BoxGeometry(0.7, 0.7, 0.7),
  new T.MeshBasicMaterial({ color: 0x6699ff }),
  5,
)
const matrix = new T.Matrix4()
scene.add(boxes)
await renderer.setAnimationLoop(time => {
  for (let i = 0; i < boxes.count; i++) {
    matrix.makeTranslation(i - 2, Math.sin(time / 500 + i), 0)
    boxes.setMatrixAt(i, matrix)
  }
  boxes.instanceMatrix.needsUpdate = true
  renderer.render(scene, camera)
})
```

To stop, call `await renderer.setAnimationLoop(null)` and `renderer.dispose()`. For a one-off measurement, `await renderer.done()` waits for GPU completion. `renderer.meshStats()` reports draws, triangles and tracked GPU buffer bytes. `renderer.stagingBytes()` reports the shared CPU packing array.

### What carries over

- Scene, Group, Object3D, perspective cameras, position, XYZ scale, Euler rotation, quaternion, lookAt, visibility, parenting, manual matrices, Mesh and InstancedMesh. Use uniform parent scales for lookAt. Mirrored ordinary meshes reverse winding. Avoid negative per-instance scales.
- BoxGeometry and PlaneGeometry with one segment per axis. BufferGeometry accepts Float32 xyz positions, optional RGB or RGBA float or normalized byte colors, and optional Uint16 or Uint32 triangle indices. Mark edited attributes with `needsUpdate`. Remove unused objects and render once to release their GPU batches.
- Opaque MeshBasicMaterial with linear RGB or sRGB hex colors, vertex colors, FrontSide or DoubleSide. Alpha is ignored. The default output is sRGB. Set `outputColorSpace` before `init()` for linear output. The renderer accepts an HTML canvas or OffscreenCanvas. Use `antialias: true` for four samples per pixel and `setClearColor(color)` for an opaque background. The defaults are one sample and black.
- The API has no WebGL fallback, loaders, textures, depth sorting, lighting system, shadow maps, TSL or third-party controls. The adapter draws the visible scene graph without CPU frustum culling. Supply visible instances in the active prefix for large worlds. Update ranges are accepted, and a dirty attribute uploads its whole active prefix.

### What the GPU receives

Ordinary meshes sharing geometry, material and winding share one draw. Each InstancedMesh keeps its public column-major matrix array (64 bytes per slot). After a change, the renderer inspects the active world transforms and selects one lossless layout for the draw.

| Transform family | GPU bytes per slot |
| --- | ---: |
| Translation and uniform scale | 16 |
| Translation and vertical scale | 16 |
| Rotation, shear, other affine transforms or mixed families | 48 |

A later rotation switches the batch to three affine rows. Unchanged transforms skip uploads. Smaller active counts reuse allocated capacity. The selection happens at runtime. It requires no compiler annotation. Actual speed depends on upload volume, CPU work, shading and geometry.

## Bind a native scene

`createNativeRenderer(canvas, scene)` from `nvs-ion/native` binds a stable array of packed models once. Each model has the fields described under “Draw packed instances” plus `poses` and `count`. Supply `scene.camera` including `eye`, and `scene.shade`. Update the simulation before `gpu.draw(seconds)`. If Wasm memory grows, replace the pose views before the next draw. Use `gpu.stats()`, `await gpu.done()` and `gpu.destroy()` for measurement and cleanup. The site worker uses this exact binding. The packed scene reports `packedInstances` in its stats. A pose submitted in several face draws counts once.

## Render a mesh

```js
import { createRenderer } from './index.js'

const canvas = document.querySelector('canvas')
const renderer = await createRenderer(canvas)
renderer.resize(1280, 720)
renderer.setCamera({ eye: [0, 0, 3], target: [0, 0, 0], fov: 55 })
const remove = renderer.addMesh(new Float32Array([
  -1, -1, 0,  1, 0, 0,
   1, -1, 0,  0, 1, 0,
   0,  1, 0,  0, 0, 1,
]), new Uint16Array([0, 1, 2]))
renderer.render()
```

Positions and RGB values are interleaved. Triangle indices can be 16 or 32 bits. Call `remove()` to release this mesh. The next render records a new draw bundle. Call `renderer.destroy()` to close the device. A mesh-only renderer loads no terrain assets.

## Fly the terrain

Create the renderer with `{ terrain: 1024 }` and call `render(tick)` with a nonnegative integer below 1,048,576. Switch resolutions with `setTerrain(384)`, `setTerrain(768)` or `setTerrain(1024)`. Use `onLost` in the creation options to handle device loss.

- nvs computes the overlap of two 1,536-row windows. Each row represents one integer world coordinate. The extra rows preserve fractional sampling strides at 1024. The first draw and a resolution change fill the whole window.
- A moving frame writes 24 bytes of parameters. One dispatch evaluates seven octaves per new sample and packs four heights per word. A repeated tick skips both the write and dispatch.
- The render pass reuses a bundle containing a fullscreen sky triangle, an indexed 192 × 192 terrain grid and any user meshes. The vertex shader reconstructs grid positions from vertex indices. The height field stays on the GPU.
- `render` returns the number of samples rebuilt. Use `done()` only when you need queue completion. `readHeights()` copies the logical map back for diagnostics. Neither call is required to animate.

## Rigid box physics

`nvs-ion/physics` runs independently of the renderer. It loads a separate CPU Wasm module on demand. A browser can fetch `physics.wasm` next to `physics.js`. For Node or a custom bundler, pass the bytes or a compiled `WebAssembly.Module` in the `wasm` option. The binary is exported as `nvs-ion/physics.wasm`.

```js
import { createPhysicsWorld } from 'nvs-ion/physics'

const world = await createPhysicsWorld([
  { position: [0, -0.1, 0], halfExtents: [50, 0.1, 50], mass: 0 },
  { position: [0, 3, 0], halfExtents: [0.5, 0.5, 0.5], mass: 1 },
])
const box = world.bodies[1]
world.step()
console.log(box.position[1], box.rotation, world.bytes)
```

Advance once per simulation tick. The default step is 1/60 s and gravity is −9.81 m/s². Positions, unit quaternions in xyzw order, velocities and angular velocities are live views. Keep the floor fixed. The rest of the bodies are dynamic. `step()` returns the number of contact points. The state belongs to one Wasm instance per world and becomes collectible when you release its references.

The grid emits each moving body's contacts together. On the next tick the solver searches only that body's previous range for matching impulses. It keeps the moving body's velocity in one record during each pass and writes it back before the next body can use it.

The bundled module exports layout version 2 in `abi`. It uses checked 32-bit grid and contact indices while preserving 64-bit floating-point body state. If you supply an older unversioned module through `wasm`, the loader reserves the original 64-bit index layout. `world.bytes` reports the Wasm linear memory capacity in bytes.

This solver handles one level floor, up to 16,383 moving cuboids, friction 0.5 and inelastic contacts. Storage is fixed at creation. Contact density and the number of swept grid cells can exhaust capacity before the body limit. A Wasm trap invalidates that world. It has no joints, sleeping or full rotational continuous collision detection.

## Build the nvs assets

The browser assets are included. To change the nvs code, install nvs 0.3.0 and use Bash and Node.js 22 or later. From the preview repository root, download the build adapter for your machine once. The build checks its digest before use.

```sh
mkdir -p .tools
adapter="ionmir-0.3.0-$(sh install.sh --print-target).gz"
curl -fsSL "https://github.com/sigmadeltasoftware/nvs-lang-preview/releases/download/v0.3.0/$adapter" -o ".tools/$adapter"
cd nvs-ion
NVS_ION_TOOLS="$PWD/../.tools" bash build.sh
node --test physics.test.mjs wasm.test.mjs
```

For offline use, set `NVS_ION_TOOLS` to an absolute directory containing the matching compressed adapter. Set `NVS` to select a specific compiler. The script runs both capsules' tests and checks the adapter against the [pinned digest](native/wasm/ionmir.sha256) before executing it. No C compiler or private checkout is needed to rebuild the browser assets.

The [adapter](native/wasm/frontend.nvs) uses the compiler's internal libraries. The preview ships it as a separate build tool while those libraries remain private. Editing that adapter itself requires rebuilding it against the compiler sources. The [JavaScript emitter](native/wasm/emit.mjs) turns its optimized intermediate representation into Wasm. Edit the renderer and shaders directly in the JavaScript modules.

### What the compiler can establish

1. The [physics capsule](native/physics/capsule.nvs) states contact and rotation rules with executable examples. [Geometry](native/physics/geometry.nvs) computes oriented contacts. The [world](native/physics/world.nvs) owns the grid, constraints, cached impulses and tick order. Tests provide examples and catch regressions. The compiler decides which checks it can remove using program facts.
2. The frontend checks the code with `source_core`. The shared nvs library pass `mir_entered` finds the entry and its reachable functions. Each host call starts at depth one, so the compiler can eliminate unnecessary frame checks in the acyclic graph.
3. After the portable `mopt_program_from` pipeline, the nvs inliner exposes record operations across helper calls. Shared passes reuse dominating reads, eliminate copies and unused values, and split eligible records into scalars. A second inlining pass runs on the reachable functions. `mopt_sound` checks the resulting MIR structure before emission.
4. The build-time JavaScript emitter turns reducible control flow into structured Wasm blocks and loops. It keeps non-escaping 64-bit fields in locals and preserves their bit patterns. Bounded memory copies use 16-byte SIMD transfers with an eight-byte scalar tail when needed. Checked unsigned arithmetic keeps overflow traps. The browser handles final machine code generation.
5. The backend supports a subset of MIR with unique fixed lists, disjoint scratch frames and an acyclic call graph. It relies on the current MIR text format and layout. Physics requires a Wasm SIMD runtime. WebGPU handles drawing, while Wasm handles physics and terrain planning.

To inspect decisions for a particular function, run `nvs explain --optimizations native/physics contacts --verify --json`. This checks the reported transformations in the compiler. Exercise the generated Wasm with the Node tests as well.

## Draw repeated geometry

`renderer.addInstances(vertices, indices, transforms)` creates an indexed batch. Supply one row-major 3 × 4 affine transform (12 consecutive floats) per instance. The implicit last row is `[0, 0, 0, 1]`. Call `batch.update(transforms)` before rendering to replace all transforms in place. The default call keeps the count fixed. An optional fourth argument accepts `layout` (`affine`, `uniform` or `vertical`), `side` (`double` or `front`) and an initial active `count`. Compact records are translation XYZ followed by scale. Call `batch.update(data, count)` to change the active prefix within the original capacity. Call `batch.remove()` to release the geometry and instance data.

`renderer.meshStats()` counts draws, triangles and the allocated bytes in mesh vertex, index, instance and frame buffers. It excludes the terrain, textures, depth attachment, pipelines and host memory.

## Draw packed instances

For models that only translate and scale vertically, pass a WGSL `shade(world: vec3f, tint: vec3f, eye: vec3f, seconds: f32) -> vec3f` function as the renderer’s `shade` option. Use `render(seconds)` to animate it. This pipeline uses back-face culling and cannot be combined with terrain.

`renderer.addPacked({ vertices, indices, groups, capacity, bounds })` allocates a batch. Each 12-byte vertex holds four signed 16-bit integers (XYZ in 1/128 units, then padding) followed by RGBA8. Use counterclockwise triangles and unsigned 16-bit indices. Groups give index counts for mixed faces followed by +X, −X, +Y, −Y, +Z and −Z. For an unsorted mesh, put every index in the first group and omit bounds.

For grouped geometry, supply bounds as `[halfWidth, height, halfDepth]` with the base at local Y zero. The renderer can then skip groups that face away from the camera for the entire bounding box. Call the returned update function with `(poses, count, eye)` before rendering. Each instance uses four floats for XYZ translation and a positive Y scale. The eye must match the current camera.
