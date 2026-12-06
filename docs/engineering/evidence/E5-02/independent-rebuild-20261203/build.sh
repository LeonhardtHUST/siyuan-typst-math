#!/bin/bash
set -eEuo pipefail
set -o noclobber
run=$(dirname -- "$(realpath -- "$0")")
[[ "$run" == /root/Projects/GitHub/siyuan-typst-plugin/tmp/e502-matching-source-rebuild ]]
[[ "$HOME" == "$run/home" && "$TMPDIR" == "$run/temp" && "$XDG_CACHE_HOME" == "$run/cache" && "$CARGO_HOME" == "$run/cargo-home" && "$CARGO_TARGET_DIR" == "$run/target" ]]
[[ "$CARGO_INCREMENTAL" == 0 && "$CARGO_NET_OFFLINE" == true ]]
old=${run%/*}/e502-wasm-range-resume
rust=$old/installed
bindgen=$old/archives/wasm-bindgen-0.2.100-x86_64-unknown-linux-musl/wasm-bindgen-0.2.100-x86_64-unknown-linux-musl/wasm-bindgen
opt=$old/archives/binaryen-version_123-x86_64-linux/binaryen-version_123/bin/wasm-opt
node=/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node
src=$run/source/typst.ts-6b489ea8-corresponding-source/src/typst.ts
base=$run/inputs/e502-task17-raw-compiler-source-LOCAL-ONLY-task55-v1/task17
out=$run/artifact
name=typst_ts_web_compiler
wasm=${name}_bg.wasm
stage=preflight
mark() { printf '%s: %s\n' "$stage" "$*" | tee -a "$run/checkpoints.log"; }
trap 'status=$?; printf "FAIL stage=%s line=%s exit=%s command=%s\n" "$stage" "$LINENO" "$status" "$BASH_COMMAND" | tee -a "$run/checkpoints.log"; exit "$status"' ERR
[[ -z $(ls -A -- "$CARGO_TARGET_DIR") && -z $(ls -A -- "$out") && $(ls -A -- "$CARGO_HOME") == config.toml ]]
export PATH="$rust/bin:/usr/bin:/bin" RUSTC="$rust/bin/rustc"
/usr/bin/sha256sum --check --strict "$old/tool-binaries.sha256"
lock_hash=37534dbca0d1d08e8fa4662678047e1fd94316d463b7fa7a00e30935568ea0c9
printf '%s  %s\n' "$lock_hash" "$src/Cargo.lock" | sha256sum --check --strict
cmp -- "$src/packages/tools/wasm-debundle.mjs" "$old/archives/source/typst.ts-6b489ea8-corresponding-source/src/typst.ts/packages/tools/wasm-debundle.mjs"
mark 'empty target/output and config-only Cargo home; reviewed debundle script confirmed; pinned binary fingerprints rechecked'

stage=cargo-build
cd "$src"
set -x
"$rust/bin/cargo" --config "$CARGO_HOME/config.toml" build --manifest-path "$src/Cargo.toml" -p typst-ts-web-compiler --release --target wasm32-unknown-unknown --no-default-features --features web,misc --locked --offline --jobs 4
set +x
cp -- "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/$name.wasm" "$out/$name.wasm"
sha256sum "$out/$name.wasm" | tee -a "$out/outputs.sha256"
printf '%s  %s\n' "$lock_hash" "$src/Cargo.lock" | sha256sum --check --strict
mark 'raw WASM staged; lockfile still byte-exact'

stage=bindgen
set -x
mkdir -p -- "$out/pipeline/pkg" "$out/bindgen-web"
"$bindgen" --target web --out-name "$name" --out-dir "$out/pipeline/pkg" "$out/$name.wasm"
cp -- "$out/pipeline/pkg/"* "$out/bindgen-web/"
set +x
sha256sum "$out/bindgen-web/"* | tee -a "$out/outputs.sha256"
mark 'bindgen WASM, web JS, and declarations staged'

stage=wasm-opt
set -x
BINARYEN_CORES=4 "$opt" -O --enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int "$out/bindgen-web/$wasm" -o "$out/pipeline/pkg/$wasm"
set +x
sha256sum "$out/pipeline/pkg/$wasm" | tee -a "$out/outputs.sha256"
mark 'optimized WASM staged'

stage=debundle
set -x
(cd "$out/pipeline"; "$node" "$src/packages/tools/wasm-debundle.mjs")
set +x
[[ -s "$out/pipeline/pkg/$name.mjs" && -s "$out/pipeline/pkg/wasm-pack-shim.mjs" && -s "$out/pipeline/pkg/wasm-pack-shim.d.mts" ]]
for type in "$out/bindgen-web/"*.d.ts; do cmp -- "$type" "$out/pipeline/pkg/${type##*/}"; done
sha256sum "$out/pipeline/pkg/"*.{mjs,d.ts,d.mts} | tee -a "$out/outputs.sha256"
mark 'debundled glue plus unchanged generated declarations staged'
