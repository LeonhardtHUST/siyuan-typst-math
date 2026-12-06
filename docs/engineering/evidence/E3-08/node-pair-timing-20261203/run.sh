#!/bin/bash
# From the repository root: /bin/bash tmp/e308-engine-performance-pair/run.sh run01
set -euo pipefail
umask 077
set -o noclobber
root=$(pwd -P)
base="$root/tmp/e308-engine-performance-pair"
[[ "$(realpath "$base")" == "$base" ]]
[[ "$(realpath "$base/home")" == "$base/home" && "$(realpath "$base/tmp")" == "$base/tmp" ]]
node24=/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node
[[ "$($node24 --version)" == v24.22.3 ]]

if [[ $# == 1 && $1 =~ ^[a-z][a-z0-9-]{0,30}$ ]]; then
  mkdir "$base/$1"
  exec /usr/bin/timeout --signal=TERM --kill-after=2s 75s /bin/bash "$base/run.sh" "$1" --series
fi
[[ $# == 2 && $1 =~ ^[a-z][a-z0-9-]{0,30}$ && $2 == --series ]]
run="$base/$1"
[[ "$(realpath "$run")" == "$run" && -d "$run" ]]
exec 3> "$run/order.tsv"
printf 'block\tside\texit\n' >&3
mods="$root/node_modules/@myriaddreamin"
pkg="$root/tmp/e502-wasm-range-resume/artifact/pipeline/pkg"
comp=typst_ts_web_compiler
rend=typst_ts_renderer
for block in 01 02 03 04 05 06; do
  if (( 10#$block % 2 )); then sides=(old new); else sides=(new old); fi
  for side in "${sides[@]}"; do
    if [[ $side == old ]]; then
      glue="$mods/typst-ts-web-compiler/pkg/$comp.mjs"
      wasm="$root/public/wasm/${comp}_bg.wasm"
    else
      glue="$pkg/$comp.mjs"
      wasm="$pkg/${comp}_bg.wasm"
    fi
    status=0
    /usr/bin/timeout --foreground --signal=TERM --kill-after=1s 12s \
      /usr/bin/prlimit --cpu=8:9 --core=0 --data=1610612736 --as=2199023255552 --fsize=1048576 -- \
      /usr/bin/env -i HOME="$base/home" TMPDIR="$base/tmp" TZ=UTC LANG=C \
      "$node24" --max-old-space-size=256 --permission \
      --allow-fs-read="$base/measure.mjs" \
      --allow-fs-read="$root/scripts/assets-lock.json" \
      --allow-fs-read="$root/docs/engineering/evidence/E3-08/compiler-parity-20261203/audit2-matrix.json" \
      --allow-fs-read="$root/docs/engineering/evidence/E5-02/wasm-range-abi-20261203/build/outputs.sha256" \
      --allow-fs-read="$root/public/fonts/" \
      --allow-fs-read="$glue" --allow-fs-read="$wasm" \
      --allow-fs-read="$mods/typst-ts-renderer/pkg/$rend.mjs" \
      --allow-fs-read="$root/public/wasm/${rend}_bg.wasm" \
      "$base/measure.mjs" "$block" "$side" > "$run/$block-$side.json" 2> "$run/$block-$side.stderr" || status=$?
    printf '%s\t%s\t%s\n' "$block" "$side" "$status" >&3
    printf 'block %s %s exit=%s\n' "$block" "$side" "$status"
    (( status == 0 )) || exit "$status"
  done
done
