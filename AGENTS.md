# Working with nvs 0.3.0

- Check `nvs --version` and use `nvs skill print core` once per session. Consult `nvs skill topics`, then print just the topic you need. Use `nvs help COMMAND` for flags.
- Start with `nvs context CAPSULE FUNCTION` and `nvs impact CAPSULE FUNCTION`. Respect the scope in the result. Inspect the callers at the affected boundary. Avoid loading the entire project.
- Name the invariant before editing. Extend an existing invariant when it already covers the change. Add the smallest failing case. For a port, keep the reference answers independent of your implementation. See `nvs help port`.
- Make the smallest change that satisfies the rule. Keep checked arithmetic, effects and boundary behavior intact. Never silence a failing check by narrowing a public contract or removing a test.
- Run `nvs check CAPSULE` and `nvs test CAPSULE --digest`. Use `nvs check CAPSULE --plan` before applying suggested edits. Keep compiler-generated files machine-written.
- Run `nvs test CAPSULE --change=FUNCTION --digest` and inspect tried, noticed and skipped changes. Look at any surviving changes. Strengthen the test if it missed an observable defect. Report gaps explicitly.
- Use `nvs explain --optimizations CAPSULE FUNCTION --verify` to investigate a function as a standalone entry. Omit the name to follow the program entry. Report applied, retained and unverified counts. Measure the actual executable before claiming a speedup.
- Build executables with `nvs build CAPSULE --exe --out out`. Run the resulting program against a known input. Keep output directories separate from sources.
- For a runnable Android or iOS starter, use [mobile/new](mobile/README.md). The bare `nvs mobile init` command scaffolds the shared code and example screens. Keep the native host projects and runtime sources with the app. Check the mobile contract and run the capsule tests separately. State which platform builds and devices you actually exercised.
- For nvs-ion follow the [kernel build instructions](nvs-ion/README.md#build-the-nvs-assets). Run the Wasm tests after changing a kernel and exercise the browser demo after changing the renderer.
- Summarize the rule, the change, commands actually run and any untested target. Leave publication and deployment to the maintainer.
