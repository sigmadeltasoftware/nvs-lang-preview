#!/usr/bin/env bash
# Emit the WebAssembly binary from optimized nvs MIR, without a C or LLVM stage.
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -r "$out"' EXIT
NVS=${NVS:-nvs}
"$NVS" dist plan > "$out/plan.json"
backend=(native/wasm/{frontend.nvs,tool.mjs,ionmir.sha256,emit.mjs} build.sh)
node native/wasm/tool.mjs "$out"
compile() {
  "$out/compiler" "$out/$1.nvs" "$2" > "$out/$2.mir"
  node native/wasm/emit.mjs "$out/$2.mir" "$2" "$out/$2.wasm" "${@:3}"
}
"$NVS" test native/physics --digest >&2
cat native/physics/{capsule,geometry,world}.nvs > "$out/physics.nvs"
compile physics step 2
if [[ ${1:-} == --test ]]; then
  RIGID_WASM="$out/step.wasm" node --test --test-reporter=tap --test-name-pattern="$2" physics.test.mjs
  exit
fi
"$NVS" test native/ion --digest >&2
cat native/ion/{capsule,fade}.nvs > "$out/ion.nvs"
compile ion update
compile ion fade
node --input-type=module - "$out/fade.wasm" > "$out/fade.plan" <<'JS'
import {readFileSync} from 'node:fs'
const {instance:{exports:{fade}}}=await WebAssembly.instantiate(readFileSync(process.argv[2]))
console.log('NVSC1 1 0 0 0 0',...Array.from({length:256},(_,i)=>fade(i)))
JS
if command -v sha256sum >/dev/null; then
  sum256() { sha256sum "$@"; }
else
  sum256() { shasum -a 256 "$@"; }
fi
install -m 644 "$out/step.wasm" physics.wasm
install -m 644 "$out/update.wasm" ion.wasm
install -m 644 "$out/fade.plan" fade.plan
sum256 "${backend[@]}" native/ion/{capsule.nvs,capsule.toml,fade.nvs} ion.wasm fade.plan > native/ion.sha256
sum256 "${backend[@]}" native/physics/{capsule.nvs,capsule.toml,geometry.nvs,world.nvs} physics.wasm > native/physics.sha256
