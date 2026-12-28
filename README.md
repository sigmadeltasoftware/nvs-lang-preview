![North Star — Can we give the stochastic parrot a deterministic exoskeleton?](assets/nvs-north-star.png)

# nvs 0.3.0 · Developer preview

nvs (pronounced *envious*) is a self-hosted language for code that agents write and people review. Put a rule, the functions it governs and the tests that exercise it together in a **capsule**. The compiler can then tell your agent what a change touches, run the tests without building an executable and explain which checks it can safely remove.

**The nvs language and compiler will be open-sourced soon.** We’re sharing this preview while we clean up the source repository and collect a first round of feedback. You can try the compiler binaries today and explore the [nvs-ion source](nvs-ion/).

**Mirage will be available for testing soon.** It will always remain proprietary and closed-source. It’s separate from this preview and its open-source license.

[Download 0.3.0](https://github.com/sigmadeltasoftware/nvs-lang-preview/releases/tag/v0.3.0) · [Install](#install) · [Build a mobile app](mobile/README.md) · [Guide for agents](#guide-for-agents) · [Try nvs-ion](#try-nvs-ion) · [Tutorial](docs/tutorial.md) · [Preview limits](docs/0.3.0.md#what-the-checks-establish)

## Install

| System | Architecture | Release target |
| --- | --- | --- |
| macOS | Apple Silicon | `aarch64-apple-darwin` |
| Linux | ARM64 | `aarch64-unknown-linux-gnu` |
| Linux | x86-64 | `x86_64-unknown-linux-gnu` |

There is no native Windows build in this preview. On Windows x86-64, the Linux build under WSL2 is an experimental option.

Clone the preview to get the examples and mobile starter. The installer uses curl to download the compiler for your machine. No GitHub account is required. If you already cloned the repository, start at `sh install.sh` in its root.

```sh
git clone https://github.com/sigmadeltasoftware/nvs-lang-preview.git
cd nvs-lang-preview
sh install.sh
export PATH="$HOME/.local/bin:$PATH"
nvs --version
```

For just the compiler, follow the [standalone install instructions](docs/0.3.0.md#try-it). The macOS build has an ad hoc signature and has not been notarized. The Linux builds were tested in QEMU.

Already have the release files? Use `sh install.sh --from /path/to/release`. The installer checks the archive and executable digests and updates `$HOME/.local/bin/nvs`. Add `--no-link` to keep your current default. Keep the executable, its data files and the standard library together.

## Compile the checkout example

The [checkout calculator](examples/checkout/main.nvs) adds 500 cents for shipping on orders below 5,000 cents. Its [invariant and tests](examples/checkout/main_tests.nvs) cover both sides of that threshold and the exact boundary.

From the repository root, try the same input in the evaluator and in a compiled executable.

```sh
nvs test examples/checkout --digest
nvs run examples/checkout -- 4999
nvs build examples/checkout --exe --out out
./out/checkout 4999
./out/checkout 5000
```

The first two runs print `Total due: 5499 cents`. At 5,000 cents shipping is free. Change `<` to `<=` in `total_due` and run the tests again. The test named `exactly_at_threshold` should fail. Restore `<` before rebuilding.

## Generate a mobile app

Create a counter app with a shared nvs core, a Jetpack Compose screen and a SwiftUI screen. From the preview repository’s `develop` branch, run the following after installing nvs 0.3.0.

```sh
./mobile/new MyApp com.example.myapp
cd MyApp
```

Run `./build android` for a debug APK or `./build ios` for an Apple Silicon simulator build. The [mobile setup guide](mobile/README.md) covers the platform tools, running on a Pixel and adding another feature.

## Guide for agents

Give your agent [AGENTS.md](AGENTS.md). Start with the guide embedded in the installed compiler. Load individual topics as needed.

```sh
nvs skill print core
nvs skill topics
nvs skill print rules-that-differ-from-rust
```

### Run one change from start to finish

Run these commands in a scratch directory. The starter capsule contains a score function named `add_bonus`.

```sh
nvs new hello
nvs context hello add_bonus
nvs impact hello add_bonus
nvs check hello
nvs test hello --digest
nvs test hello --change=add_bonus --digest
nvs run hello
nvs build hello --exe --out out
./out/hello
```

1. **Read before editing.** Check the signature, effects and governing invariants in `context`. Read the scope of `impact` before assuming you found every caller.
2. **State the rule and its smallest counterexample.** Add a test that fails for the expected reason. Fix the function, run the capsule tests and check the counts. Use `--change` to see whether tests notice small changes. Inspect any survivors.
3. **Keep the loop short.** Use `check` and `test` while editing. Use `check --plan` to preview suggested repairs. Build once the capsule passes, then exercise the executable against a known answer.

### See semantic propagation at work

From the preview root, run the [worked example](docs/native-backend.md).

```sh
nvs explain --optimizations docs/verify-optimizations.nvs --verify
```

The compiler can prove the loop index stays inside the list. An arbitrary caller-supplied index still needs a check. On 0.3.0 the example reports **two verified removals and two retained checks**.

The invariant tells your agent what must hold. The compiler needs facts it can establish about the program before removing a check. A passing test covers the inputs it ran. `--verify` checks supported transformations in the intermediate representation. Read the counts, since a successful command can also mean zero transformations applied.

## Try nvs-ion

[![The nvs-ion terrain demo in Chrome, a wireframe mountain range at sunset](assets/nvs-ion-terrain.png)](nvs-ion/demo.html)

[nvs-ion](nvs-ion/README.md) is a WebGPU renderer with nvs kernels compiled to WebAssembly. Both examples include their assets. Use a WebGPU-capable browser.

```sh
python3 -m http.server 4621 --bind 127.0.0.1 --directory nvs-ion
```

- [Fly over the terrain](http://127.0.0.1:4621/demo.html) to see the Wasm planner and WebGPU renderer working together.
- [Animate 576 instances](http://127.0.0.1:4621/scene.html) to see an instanced mesh drawn in one call. [View the scene source](nvs-ion/scene.html).

To try an existing unlit scene, run `npm install /path/to/nvs-lang-preview/nvs-ion` in your app and switch the scene’s `three/webgpu` import to `nvs-ion/three`. Create the renderer, camera, geometry and materials from that same module. You can also install the source package from the release with `npm install /path/to/nvs-ion-0.1.0.tgz`.

```js
import * as THREE from 'nvs-ion/three'
```

The adapter supports a [subset of the scene API](nvs-ion/README.md#what-carries-over). Start with basic meshes or instancing. Textures, lighting, shadows, loaders, controls and WebGL fallback are outside this preview. To change the nvs code, [rebuild the kernels](nvs-ion/README.md#build-the-nvs-assets) with the matching `ionmir` build tool.

## Send feedback

[Open an issue](https://github.com/sigmadeltasoftware/nvs-lang-preview/issues) with your OS and CPU, `nvs --version`, the smallest capsule that reproduces the problem, the exact command and the expected and actual output. For an agent mistake, include the guide topic it used. Remove private data first.

## License

Copyright © 2026 Sigma Delta BV. The preview includes the [MIT license](LICENSE). Keep the copyright and permission notices with copies or substantial portions of the software. Mirage is excluded.
