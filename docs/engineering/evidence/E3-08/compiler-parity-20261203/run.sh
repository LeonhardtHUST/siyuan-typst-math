#!/bin/bash
set -eu
# Invoke from the repository root; each run name must be new.
root="$(pwd -P)"
out="$root/tmp/e308-compiler-parity-20261203"
node24="${NODE24:-/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node}"
mods="$root/node_modules/@myriaddreamin"
pkg="$root/tmp/e502-wasm-range-resume/artifact/pipeline/pkg"
exec /usr/bin/env -i HOME="$out" TMPDIR="$out" TZ=UTC LANG=C "$node24" --permission \
  --allow-fs-read="$root/package.json" --allow-fs-read="$root/package-lock.json" \
  --allow-fs-read="$out/audit.mjs" --allow-fs-write="$out/" \
  --allow-fs-read="$root/scripts/assets-lock.json" \
  --allow-fs-read="$root/public/wasm/" --allow-fs-read="$root/public/fonts/" \
  --allow-fs-read="$pkg/typst_ts_web_compiler.mjs" --allow-fs-read="$pkg/typst_ts_web_compiler_bg.wasm" \
  --allow-fs-read="$mods/typst.ts/package.json" --allow-fs-read="$mods/typst-all-in-one.ts/package.json" \
  --allow-fs-read="$mods/typst-ts-web-compiler/package.json" --allow-fs-read="$mods/typst-ts-web-compiler/pkg/typst_ts_web_compiler.mjs" \
  --allow-fs-read="$mods/typst-ts-renderer/package.json" --allow-fs-read="$mods/typst-ts-renderer/pkg/typst_ts_renderer.mjs" \
  "$out/audit.mjs" "${1:?pass a fresh run name}"
