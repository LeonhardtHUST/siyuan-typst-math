#!/usr/bin/env bash
# Linux E1-01 desktop gate. Invocation: bash <this script> <verified staging dir> [existing test user]
set -euo pipefail
script_dir=$(dirname "$(realpath -- "${BASH_SOURCE[0]}")")
repo=$(realpath -- "$script_dir/../../..")
artifacts=$repo
runner_args=()
if [[ -n ${TYPST_HOST_CANDIDATE_ROOT:-} ]]; then
  artifacts=$(realpath -- "$TYPST_HOST_CANDIDATE_ROOT")
  [[ $(dirname -- "$artifacts") == "$repo/tmp" && $(basename -- "$artifacts") == e106-patched-mode-candidate-* && -d "$artifacts" ]]
fi
stage=$(realpath -- "${1:?Pass the staging directory created for the official Linux 3.8.12 tarball}")
shift
user=ubuntu
if [[ $# -gt 0 && $1 != --* ]]; then user=$1; shift; fi
if [[ ${1:-} == --stock-surfaces ]]; then runner_args=(--stock-surfaces); shift; fi
[[ $# -eq 0 ]]
[[ "$stage" == /tmp/typst-linux-electron-3812.* && -d "$stage" ]]
[[ $(id -u) -eq 0 && $(id -u "$user") -ne 0 ]]
for program in bwrap xvfb-run xauth runuser; do command -v "$program" >/dev/null; done
archive="$stage/siyuan-3.8.12-linux.tar.gz"
app="$stage/desktop/siyuan-3.8.12-linux"
node="$stage/desktop-test-node"
printf '%s  %s\n' \
  a60bbba4f90d9bfc79a350bcfa2e1ecf422d5d423465efa62b4f18dd9a31f2f4 "$archive" \
  25ab04dfd586b5061ff2250fcb5f587764e0327f263e34111e14733f5b4fd149 "$app/siyuan" \
  444d1444d0b1d5cd653fcbd1f5266365ce48e42ac27f48b5ee30ace99d3f7e31 "$app/resources/kernel/SiYuan-Kernel" \
  a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01 "$node" | sha256sum -c -
run=$(mktemp -d "$stage/restore.XXXXXX")
chmod 0755 "$run"
mkdir "$run/gate" "$run/fixture"
chmod 0755 "$run/gate"
install -m 0644 "$script_dir/siyuan-electron-restart-gate.mjs" "$script_dir/probe-e1-01-electron.js" "$artifacts/package.zip" "$run/gate/"
if [[ ${runner_args[0]:-} == --stock-surfaces ]]; then
  install -m 0644 "$script_dir/probe-e1-06-stock-surfaces.js" "$run/gate/"
fi
json="$run/gate/plugin-sha256.json"
read -r archiveHash _ < <(sha256sum "$artifacts/package.zip")
read -r entryHash _ < <(sha256sum "$artifacts/dist/index.js")
read -r workerHash _ < <(sha256sum "$artifacts/dist/typst-worker.mjs")
printf '{"package":"%s","index.js":"%s","typst-worker.mjs":"%s"}\n' "$archiveHash" "$entryHash" "$workerHash" > "$json"
chmod 0644 "$json"
chown -- "$user:$(id -gn "$user")" "$run/fixture"
install -d -m 0700 -o "$user" -g "$(id -gn "$user")" "$run/fixture/tmp"
printf 'Run: %s\nReport: %s\n' "$run" "$run/fixture/report.json"
# No host profile, network interfaces, Windows mounts, interop entrypoint or existing X11/D-Bus session.
timeout 280 runuser -u "$user" -- bwrap --unshare-all --die-with-parent --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /bin /bin \
  --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/alternatives /etc/alternatives \
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp \
  --ro-bind "$app" /opt/siyuan --ro-bind "$node" /opt/node \
  --ro-bind "$run/gate" /gate --bind "$run/fixture" /fixture --chdir /fixture \
  --setenv PATH /usr/bin:/bin --setenv HOME /fixture/home --setenv XDG_CONFIG_HOME /fixture/config \
  --setenv XDG_CACHE_HOME /fixture/cache --setenv XDG_DATA_HOME /fixture/data \
  --setenv XDG_STATE_HOME /fixture/state --setenv XDG_RUNTIME_DIR /fixture/runtime --setenv TMPDIR /fixture/tmp \
  /usr/bin/xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp' /opt/node /gate/siyuan-electron-restart-gate.mjs "${runner_args[@]}"
