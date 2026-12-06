#!/usr/bin/env bash
# Linux Electron gate (E1-02 cache by default); stages current artifacts, never builds them.
# Usage: bash <this script> /tmp/typst-linux-electron-3812.WUyWJE [nonroot-user] [--scheduler|--scan-pressure|--worker-lifecycle|--worker-init-timeout|--stock-unload|--stock-height|--stock-export|--stock-windows|--stock-document-mode|--stock-draft]
set -euo pipefail
script_dir=$(dirname "$(realpath -- "${BASH_SOURCE[0]}")")
repo=$(realpath -- "$script_dir/../../..")
stage=$(realpath -- "${1:?Pass the frozen E1-01 staging directory}")
shift
user=ubuntu
if [[ $# -gt 0 && $1 != --* ]]; then user=${1:-ubuntu}; shift; fi
probe=probe-e1-02-cache.js
limit=280s
runner_args=()
case "${1:-}" in
  --scheduler) probe=probe-e1-03-scheduler.js; limit=380s; runner_args=(--scheduler); shift ;;
  --scan-pressure) probe=probe-e1-03-scan-pressure.js; limit=380s; runner_args=(--scan-pressure); shift ;;
  --worker-lifecycle|--worker-init-timeout) probe=probe-e1-04-worker-lifecycle.js; limit=450s; runner_args=("$1"); shift ;;
  --stock-unload) probe=probe-e1-06-stock-unload.js; limit=420s; runner_args=("$1"); shift ;;
  --stock-height) probe=probe-e1-06-height.js; limit=300s; runner_args=("$1"); shift ;;
  --stock-export) probe=probe-e1-07-stock-export.js; limit=420s; runner_args=("$1"); shift ;;
  --stock-draft) probe=probe-e2-02-stock-draft.js; limit=300s; runner_args=("$1"); shift ;;
  --stock-document-mode) probe=probe-e2-01-stock-mode.js; limit=420s; runner_args=("$1"); shift ;;
  --stock-windows) probe=probe-e1-08-stock-windows.js; limit=330s; runner_args=("$1"); shift ;;
esac
if [[ $# -ne 0 ]]; then
  printf 'Usage: bash %s STAGING_DIR [nonroot-user] [--scheduler|--scan-pressure|--worker-lifecycle|--worker-init-timeout|--stock-unload|--stock-height|--stock-export|--stock-windows|--stock-document-mode|--stock-draft]\n' "$0" >&2
  exit 2
fi
artifacts=$repo
stock_windows_docs=false
stock_draft_current_prefix=
if [[ ${runner_args[0]:-} == --stock-draft ]]; then
  requested=${TYPST_HOST_CANDIDATE_ROOT:-}
  case "$requested" in
    tmp/e202-draft-stage-r167-b|"$repo/tmp/e202-draft-stage-r167-b")
      relative=tmp/e202-draft-stage-r167-b
      archive_expected=0390ba80e2eb3f6ce9e15cc1bf5f74e4188991d43b01546f08073dcb00e659d9
      entry_expected=d743a1f263591ee4077d50b7f2c2dd91d3cec8d9111a5e750679596237630fec ;;
    tmp/e108-ci-r173-readonly|"$repo/tmp/e108-ci-r173-readonly")
      relative=tmp/e108-ci-r173-readonly
      archive_expected=747bc0469e8c3c2b50bb4ddc66ce86d9b209b876f0f034c2173759afae4f41de
      entry_expected=ae546f5af2dd412c25e21c5b10fc43cc13516c910e5b0922add6649f4faa9a46
      stock_draft_current_prefix=e202-stock-draft-r177
      runner_args+=(--r173-readonly) ;;
    tmp/e108-ci-r178-ime-b|"$repo/tmp/e108-ci-r178-ime-b")
      relative=tmp/e108-ci-r178-ime-b
      archive_expected=3288468d08bdc582a9f29ee369c5b1b342c22a99e575e83b9f7964eebafb8065
      entry_expected=bcd413c2790828f2264f59f2ad91fe3c93e2a2992aaa00377572331b08f64e94
      stock_draft_current_prefix=e203-stock-r178
      runner_args+=(--r178-ime-b) ;;
    tmp/e108-ci-r179-highlight-b|"$repo/tmp/e108-ci-r179-highlight-b")
      relative=tmp/e108-ci-r179-highlight-b
      archive_expected=6cd95e9ac6b35171bce6c785e7e34c4f19245f350a1fdb9fdc061debefa43811
      entry_expected=0c004e021fd3adac6c5147b0e85504e46ec9215dd9ac5eada7c1831e3c85c219
      stock_draft_current_prefix=e203-stock-highlight-r179
      runner_args+=(--r179-highlight-b) ;;
    tmp/e108-ci-r179-highlight-c|"$repo/tmp/e108-ci-r179-highlight-c")
      relative=tmp/e108-ci-r179-highlight-c
      archive_expected=8b75d895e1490bdf13c327fed4427bbc8f4a0ec9f2fe5d9791f2892f2808a986
      entry_expected=99e0b183b2c33115e30373fddc13e76cb0b4b8fa559898d4e8db08e0bbd43445
      stock_draft_current_prefix=e203-stock-highlight-r179-c
      runner_args+=(--r179-highlight-c) ;;
    tmp/e108-ci-r180-completion|"$repo/tmp/e108-ci-r180-completion")
      relative=tmp/e108-ci-r180-completion
      archive_expected=3aa738273316946d3ff411c5bde29be51fa35dc28ace0d3c591e114ec7f77903
      entry_expected=d34a91c2bd142225be5f02d4e66150c2b1796cd77895ae66590f88b24dad83af
      stock_draft_current_prefix=e204-stock-r180
      runner_args+=(--r180-completion) ;;
    tmp/e108-ci-r181-snippets|"$repo/tmp/e108-ci-r181-snippets")
      relative=tmp/e108-ci-r181-snippets
      archive_expected=5e7d54092b986ee66c8f47b24f5db0bb3f240ef588ee642eb5913b1a39912590
      entry_expected=6d27d78647f552bdcfbbdb61a3a44f512340d62b744189a5232d538470262dba
      stock_draft_current_prefix=e205-stock-r181
      runner_args+=(--r181-snippets) ;;
    tmp/e108-ci-r182-snippet-preferences-b|"$repo/tmp/e108-ci-r182-snippet-preferences-b")
      relative=tmp/e108-ci-r182-snippet-preferences-b
      archive_expected=276c3350a26088a3cfd420e4c29746048b70e13ace151417e300cd7b82a61a73
      entry_expected=a22fd20576a5b2a763c12918ccedf46b4141714ee119ecfd8cb99a78e8fd0a95
      stock_draft_current_prefix=e205-stock-preferences-r182
      runner_args+=(--r182-snippet-preferences-b) ;;
    *) printf 'E2-02 stock draft requires an exact pinned staged path.\n' >&2; exit 2 ;;
  esac
  artifacts="$repo/$relative"
  [[ -d "$artifacts" && $(realpath -e -- "$artifacts") == "$artifacts" && ! -L "$repo/tmp" && ! -L "$artifacts" ]]
  draft_metadata=$artifacts
  if [[ -n $stock_draft_current_prefix ]]; then draft_metadata=$repo; fi
  [[ -d "$artifacts/dist" && ! -L "$artifacts/dist" ]]
  for dir in scripts src src/typst src/features src/features/resources; do
    [[ -d "$draft_metadata/$dir" && ! -L "$draft_metadata/$dir" ]]
  done
  for file in package.zip dist/index.js dist/typst-worker.mjs dist/plugin.json; do
    [[ -f "$artifacts/$file" && ! -L "$artifacts/$file" ]]
  done
  for file in package.json bun.lock scripts/assets-lock.json; do
    [[ -f "$draft_metadata/$file" && ! -L "$draft_metadata/$file" ]]
  done
  printf '%s  %s\n' "$archive_expected" "$artifacts/package.zip" "$entry_expected" "$artifacts/dist/index.js" | sha256sum --check --strict -
elif [[ ${runner_args[0]:-} == --stock-document-mode ]]; then
  requested=${TYPST_HOST_CANDIDATE_ROOT:-}
  case "$requested" in
    tmp/e201-r164/candidate-a|"$repo/tmp/e201-r164/candidate-a")
      relative=tmp/e201-r164/candidate-a
      archive_expected=9feb5b555e5065e44dbe3aadca585d6e4d8301e1d1205a335815fc548a8afffb
      entry_expected=c7a6a4c53ef94e3d906213c5725784aa17573bb771beb56760be9b270750c936
      runner_args+=(candidate-a) ;;
    tmp/e201-r164/candidate-b|"$repo/tmp/e201-r164/candidate-b")
      relative=tmp/e201-r164/candidate-b
      archive_expected=72b3cbce182e6e74c782943e8bd392929173aba2292d7846706d2aed9c54b95a
      entry_expected=22c06248673523cf8806dc47be18a7daae3c4a044bc37833a62d9b5fa0b65973
      runner_args+=(candidate-b) ;;
    tmp/e201-r164/candidate-c|"$repo/tmp/e201-r164/candidate-c")
      relative=tmp/e201-r164/candidate-c
      archive_expected=635443495684660a527e31f6156ca9e941b2b8ad0894c45142050c7b39252beb
      entry_expected=6ae9ad9c77d930bce90e0b0d34bf3cc085a1fb4691f2f6fd12aab28c7716737b
      runner_args+=(candidate-c) ;;
    tmp/e201-r164/candidate-d-final|"$repo/tmp/e201-r164/candidate-d-final")
      relative=tmp/e201-r164/candidate-d-final
      archive_expected=c2b07cd6ceb831e8e961547708895b15b6ced809c9abfd2d68a9b177cfc8b2c5
      entry_expected=e2efe307d5ed9cf51025e2c63b9cc7f8856645c0db0873e3480a542e4d3e5f6b
      runner_args+=(candidate-d-final) ;;
    tmp/e201-r164/candidate-e-final|"$repo/tmp/e201-r164/candidate-e-final")
      relative=tmp/e201-r164/candidate-e-final
      archive_expected=930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c
      entry_expected=85f01c5b3e7b3e2258c099cf30a96bfce6485e4f217def2e7fcf4c3f6267c8ea
      runner_args+=(candidate-e-final) ;;
    *) printf 'E2-01 stock document mode requires a pinned staged candidate path.\n' >&2; exit 2 ;;
  esac
  artifacts="$repo/$relative"
  [[ -d "$artifacts" && $(realpath -e -- "$artifacts") == "$artifacts" && ! -L "$repo/tmp" && ! -L "$repo/tmp/e201-r164" && ! -L "$artifacts" ]]
  for dir in dist scripts src src/typst src/features src/features/resources src/features/document-mode; do
    [[ -d "$artifacts/$dir" && ! -L "$artifacts/$dir" ]]
  done
  for file in package.zip dist/index.js dist/typst-worker.mjs dist/plugin.json package.json bun.lock scripts/assets-lock.json; do
    [[ -f "$artifacts/$file" && ! -L "$artifacts/$file" ]]
  done
  printf '%s  %s\n' "$archive_expected" "$artifacts/package.zip" "$entry_expected" "$artifacts/dist/index.js" | sha256sum --check --strict -
elif [[ ${runner_args[0]:-} == --stock-windows && -n ${TYPST_HOST_CANDIDATE_ROOT:-} ]]; then
  # The only stock-window opt-in is the exact E1-08 README-only staged artifact.
  relative=tmp/e108-ci-r163-doc-candidate
  pinned="$repo/$relative"
  requested=$TYPST_HOST_CANDIDATE_ROOT
  if [[ "$requested" == "$relative" ]]; then requested="$repo/$requested"; fi
  if [[ "$requested" != "$pinned" || ! -d "$pinned" || ! -d "$pinned/dist" ||
    -L "$repo/tmp" || -L "$pinned" || -L "$pinned/dist" || $(realpath -e -- "$pinned") != "$pinned" ]]; then
    printf 'The E1-08 stock window gate accepts only the non-symlink staged path %s.\n' "$pinned" >&2
    exit 2
  fi
  for file in package.zip dist/index.js dist/typst-worker.mjs dist/plugin.json; do
    if [[ ! -f "$pinned/$file" || -L "$pinned/$file" ]]; then
      printf 'The E1-08 staged artifact must be a regular non-symlink file: %s\n' "$file" >&2
      exit 2
    fi
  done
  printf '%s  %s\n' \
    0e12a5c4ef7be7fb5145347d617fb4d69d523349bc03232e42f28574d3a58ecc "$pinned/package.zip" \
    2b63bc2855a97ee2b115f564e0b4b592a2ee1946ab2181be80b84ac539ff5eb1 "$pinned/dist/index.js" \
    39a424cff4ab83e2142c87f4033c773fee92c9009ab41edaf91e986bbe047e9f "$pinned/dist/typst-worker.mjs" \
    854bb0f620b107dca8e8ec4072235029600172e0318c485824e0a6d2f8a0b218 "$pinned/dist/plugin.json" | sha256sum --check --strict -
  artifacts=$pinned
  stock_windows_docs=true
  runner_args+=(--e108-r163-doc-candidate)
elif [[ -n ${TYPST_HOST_CANDIDATE_ROOT:-} ]]; then
  artifacts=$(realpath -- "$TYPST_HOST_CANDIDATE_ROOT")
  [[ $(dirname -- "$artifacts") == "$repo/tmp" && -d "$artifacts" ]]
  case $(basename -- "$artifacts") in
    e105-plugin-candidate-*|e106-patched-mode-candidate-*) [[ ${runner_args[0]:-} != --stock-export ]] ;;
    e107-patched-candidate-*) [[ ${runner_args[0]:-} == --stock-export ]] ;;
    *) exit 2 ;;
  esac
fi
[[ "$stage" == /tmp/typst-linux-electron-3812.WUyWJE && -d "$stage" ]]
[[ $(id -u) -eq 0 && $(id -u "$user") -ne 0 ]]
for program in bwrap xvfb-run xauth runuser timeout unzip; do command -v "$program" >/dev/null; done
archive="$stage/siyuan-3.8.12-linux.tar.gz"
app="$stage/desktop/siyuan-3.8.12-linux"
node="$stage/desktop-test-node"
archive_sha=a60bbba4f90d9bfc79a350bcfa2e1ecf422d5d423465efa62b4f18dd9a31f2f4
printf '%s  %s\n' \
  "$archive_sha" "$archive" \
  25ab04dfd586b5061ff2250fcb5f587764e0327f263e34111e14733f5b4fd149 "$app/siyuan" \
  444d1444d0b1d5cd653fcbd1f5266365ce48e42ac27f48b5ee30ace99d3f7e31 "$app/resources/kernel/SiYuan-Kernel" \
  a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01 "$node" | sha256sum -c -
run_prefix=cache
if [[ ${runner_args[0]:-} == --stock-export ]]; then run_prefix=e107-stock; fi
if [[ ${runner_args[0]:-} == --stock-windows ]]; then run_prefix=e108-stock; fi
if [[ ${runner_args[0]:-} == --stock-document-mode ]]; then run_prefix=e201-stock; fi
if [[ ${runner_args[0]:-} == --stock-draft ]]; then run_prefix=e202-stock-draft; fi
metadata=$artifacts
if [[ -n $stock_draft_current_prefix ]]; then
  run_prefix=$stock_draft_current_prefix
  # CI staged ZIP/dist only; the isolated driver verifies the checkout's build lock hashes.
  metadata=$draft_metadata
fi
if $stock_windows_docs; then
  run_prefix=e108-stock-doc
  # This staged build has only ZIP/dist; locks and diagnostic source hashes come from the checkout.
  metadata=$repo
fi
run=$(mktemp -d "$stage/$run_prefix.XXXXXX")
chmod 0755 "$run"
mkdir -m 0755 "$run/gate" "$run/fixture"
install -m 0644 "$script_dir/siyuan-electron-cache-gate.sh" "$script_dir/siyuan-electron-cache-gate.mjs" \
  "$script_dir/$probe" "$artifacts/package.zip" "$metadata/bun.lock" "$metadata/package.json" \
  "$metadata/scripts/assets-lock.json" "$run/gate/"
mkdir -m 0755 "$run/gate/dist"
install -m 0644 "$artifacts/dist/index.js" "$artifacts/dist/typst-worker.mjs" "$artifacts/dist/plugin.json" "$run/gate/dist/"
# Capture source fingerprints without mounting any source or user data into Electron.
(
  cd "$metadata"
  sources=(src/index.ts src/typst/worker-runtime.ts src/typst/worker-service.ts src/features/resources/paths.ts)
  if [[ "${runner_args[0]:-}" == --scan-pressure ]]; then sources+=(src/renderer/scan-admission.ts); fi
  if [[ "${runner_args[0]:-}" == --worker-* || "${runner_args[0]:-}" == --stock-unload || "${runner_args[0]:-}" == --stock-export ]]; then sources+=(src/typst/worker-client.ts src/typst/worker-protocol.ts src/typst/runtime-assets.ts); fi
  if [[ "${runner_args[0]:-}" == --stock-export ]]; then sources+=(src/features/formula-export/*.ts); fi
  if [[ "${runner_args[0]:-}" == --stock-document-mode ]]; then sources+=(src/features/document-mode/*.ts); fi
  sha256sum "${sources[@]}"
) > "$run/gate/source-sha256.txt"
chmod 0644 "$run/gate/source-sha256.txt"
printf '%s\n' "$archive_sha" > "$run/gate/host-archive-sha256.txt"
chmod 0644 "$run/gate/host-archive-sha256.txt"
chown -- "$user:$(id -gn "$user")" "$run/fixture"
chmod 0700 "$run/fixture"
install -d -m 0700 -o "$user" -g "$(id -gn "$user")" "$run/fixture/tmp"
printf 'Run: %s\nReport: %s\n' "$run" "$run/fixture/report.json"
# Fresh (including network/PID/mount) namespaces; host/Windows profiles and X11/D-Bus are not mounted.
timeout --kill-after=10s "$limit" runuser -u "$user" -- bwrap --unshare-all --die-with-parent --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /bin /bin \
  --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/alternatives /etc/alternatives \
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp \
  --ro-bind "$app" /opt/siyuan --ro-bind "$node" /opt/node \
  --ro-bind "$run/gate" /gate --bind "$run/fixture" /fixture --chdir /fixture \
  --setenv PATH /usr/bin:/bin --setenv HOME /fixture/home --setenv XDG_CONFIG_HOME /fixture/config \
  --setenv XDG_CACHE_HOME /fixture/cache --setenv XDG_DATA_HOME /fixture/data \
  --setenv XDG_STATE_HOME /fixture/state --setenv XDG_RUNTIME_DIR /fixture/runtime --setenv TMPDIR /fixture/tmp \
  /usr/bin/xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp' /opt/node /gate/siyuan-electron-cache-gate.mjs "${runner_args[@]}"
