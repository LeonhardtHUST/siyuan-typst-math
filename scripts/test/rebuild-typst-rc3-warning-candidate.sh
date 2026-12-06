#!/usr/bin/env bash
# Isolated Linux build, never writes public/, dist/, node_modules or the input archive.
set -euo pipefail
if [[ $# != 6 ]]; then
  echo "usage: $0 <frozen-source.tar.gz> <rust-1.88-prefix> <wasm-bindgen> <wasm-opt> <node24> <run-directory>" >&2
  exit 2
fi
here=$(dirname -- "$(realpath -- "$0")")
repo=$(realpath -- "$here/../..")
archive=$(realpath -- "$1"); rust=$(realpath -- "$2")
bindgen=$(realpath -- "$3"); optimizer=$(realpath -- "$4"); node=$(realpath -- "$5")
# Require a newly named Linux-native scratch run. Refuse a symlink/alias as the final directory.
run=$(realpath -m -- "$6")
[[ "$run" == "$6" && "$run" == /tmp/e105-compiler-* && "$(dirname "$run")" == /tmp && ! -e "$run" && ! -L "$run" ]] || exit 2
patch="$repo/patches/typst-ts-web-compiler-0.6.1-rc3-success-warnings.patch"
rootname=typst.ts-6b489ea8-corresponding-source
printf '%s  %s\n' f98ecc24faff4a80f165df3924e98744ffe9d29c0436a8ee5f972307326c75e0 "$archive" | sha256sum --check --strict
printf '%s  %s\n' c87f76df06b9ca0dbb7f2d54cc76c998d6f2f6eb2335875cdc9689a04f11c06c "$patch" | sha256sum --check --strict
[[ "$("$rust/bin/rustc" --version)" == 'rustc 1.88.0 (6b00bc388 2025-06-23)' ]]
[[ "$("$bindgen" --version)" == 'wasm-bindgen 0.2.100' ]]
[[ "$("$optimizer" --version)" == 'wasm-opt version 123 (version_123)' ]]
[[ "$("$node" --version)" == 'v24.22.3' ]]
unshare -n -- true
mkdir -m 700 -- "$run"
mkdir -p -- "$run"/{home,temp,cargo-home,target,baseline/pipeline/pkg,patched/pipeline/pkg}
exec > >(tee "$run/build.log") 2>&1
printf 'Isolated run: %s\n' "$run"
sha256sum "$archive" "$patch" "$0" "$rust/bin/rustc" "$rust/bin/cargo" "$bindgen" "$optimizer" "$node" > "$run/inputs.sha256"
set -x
tar --extract --gzip --file "$archive" --directory "$run" --no-same-owner --no-same-permissions "$rootname/src/typst.ts" "$rootname/vendor" "$rootname/MANIFEST"
source="$run/$rootname/src/typst.ts"
lock="$source/Cargo.lock"
printf '%s  %s\n' 37534dbca0d1d08e8fa4662678047e1fd94316d463b7fa7a00e30935568ea0c9 "$lock" | sha256sum --check --strict
awk -v vendor="$run/$rootname/vendor" '$0 == "directory = \"vendor\"" {$0 = "directory = \"" vendor "\""} {print}' "$run/$rootname/MANIFEST/vendor-config.toml" > "$run/cargo-home/config.toml"
# git apply matches the LF Git blob; normalize only the compiler file in the isolated tree before both builds.
"$node" --input-type=module - "$source/packages/compiler/src/lib.rs" <<'JS'
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const file=process.argv[2];
const exact=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
assert.equal(createHash('sha256').update(exact).digest('hex'),'537e38aa1bbffc294c3bbcab7eb275fa12657e64e6cacdf442b8317258e81d41');
fs.writeFileSync(file,exact);
JS
(cd "$source"; git apply --check "$patch")
compile() {
  local output="$run/$1" name=typst_ts_web_compiler
  cp -- "$source/packages/compiler/src/lib.rs" "$output/compiler-lib.rs"
  (
    cd "$source"
    unshare -n -- env -i PATH="$rust/bin:/usr/bin:/bin" HOME="$run/home" TMPDIR="$run/temp" LANG=C.UTF-8 \
      CARGO_INCREMENTAL=0 CARGO_HOME="$run/cargo-home" CARGO_TARGET_DIR="$run/target" RUSTC="$rust/bin/rustc" \
      "$rust/bin/cargo" build --manifest-path "$source/Cargo.toml" -p typst-ts-web-compiler --release \
      --target wasm32-unknown-unknown --no-default-features --features web,misc --locked --offline --jobs 4
  )
  cp -- "$run/target/wasm32-unknown-unknown/release/$name.wasm" "$output/$name.wasm"
  unshare -n -- "$bindgen" --target web --out-name "$name" --out-dir "$output/pipeline/pkg" "$output/$name.wasm"
  local pkg="$output/pipeline/pkg" wasm="${name}_bg.wasm"
  cp -- "$pkg/$wasm" "$output/unoptimized-$wasm"
  unshare -n -- "$optimizer" -O --enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int "$output/unoptimized-$wasm" -o "$pkg/$wasm"
  (cd "$output/pipeline"; unshare -n -- "$node" "$source/packages/tools/wasm-debundle.mjs")
  [[ -s "$pkg/$name.mjs" && -s "$pkg/wasm-pack-shim.mjs" && -s "$pkg/$wasm" ]]
  sha256sum "$output/compiler-lib.rs" "$output/$name.wasm" "$output/unoptimized-$wasm" "$pkg/$name.mjs" "$pkg/wasm-pack-shim.mjs" "$pkg/$wasm" > "$output/outputs.sha256"
}
compile baseline
(cd "$source"; git apply "$patch")
compile patched
printf '%s  %s\n' 37534dbca0d1d08e8fa4662678047e1fd94316d463b7fa7a00e30935568ea0c9 "$lock" | sha256sum --check --strict
printf 'Completed independent compiler artifacts in %s\n' "$run"
