#!/bin/bash
set -euo pipefail
# Start from the repository root. No network commands, external runtime setup, or legacy launcher.
root="$(pwd -P)"
out="$root/tmp/e308-universe-pair-regression"
[[ "$(realpath -e -- "$out")" == "$out" && -f "$out/audit.mjs" ]] || exit 1
node24="${NODE24:-/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node}"
[[ "$node24" == /* && -f "$node24" && -x "$node24" ]] || { printf '%s\n' 'Existing local Node 24 required; aborting.' >&2; exit 1; }
run="${1:?pass a fresh run name}"
[[ $# == 1 && "$run" =~ ^[a-z][a-z0-9-]*$ ]] || exit 1
reads=(
  tmp/e308-universe-pair-regression/audit.mjs
  scripts/assets-lock.json scripts/test/universe-examples-gate.mjs
  docs/engineering/evidence/E3-07/locked-universe-examples-r222.json
  docs/engineering/evidence/E3-08/compiler-parity-20261203/REPORT.md
  examples/universe/{packages.lock.json,geometry.typ,flow.typ,curve.typ,measurements.csv}
  tmp/e307-universe-r222/{oxifmt-0.2.1,cetz-0.3.4,fletcher-0.5.8,tiptoe-0.3.0,zero-0.3.3,lilaq-0.3.0}.tar.gz
  src/features/packages/{install,validate,dependencies,memory-vfs,bounded-stream,manager,manifest,download,extract,archive,limits}.ts
  src/features/resources/paths.ts
  public/fonts/ public/wasm/{typst_ts_web_compiler,typst_ts_renderer}_bg.wasm
  node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler.mjs
  node_modules/@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer.mjs
  tmp/e502-wasm-range-resume/artifact/pipeline/pkg/typst_ts_web_compiler{.mjs,_bg.wasm}
)
args=()
for path in "${reads[@]}"; do args+=("--allow-fs-read=$root/$path"); done
exec /usr/bin/env -i HOME="$out" TMPDIR="$out" TZ=UTC LANG=C "$node24" --permission \
  "${args[@]}" "--allow-fs-write=$out/" "$out/audit.mjs" "$run"
