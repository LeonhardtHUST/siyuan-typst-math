#!/usr/bin/env bash
# E5-03 only, same pinned binaries and isolation as native repo runner.
set -euo pipefail
candidate_zip_sha=ecd62b726b46743a586e7dd9d5df5600b0a9ae7b581da68393d03e78bea3300e
[[ $candidate_zip_sha =~ ^[a-f0-9]{64}$ ]] || { printf '%s\n' 'Missing r248 candidate ZIP pin; no native launch.' >&2; exit 2; }
stage=$(realpath -e -- "${1:?explicit E5-03 idle-worker staging}")
[[ $# -eq 1 && "$stage" == /tmp/typst-linux-electron-3812.e503-idle.r248*.* && $(id -u) -eq 0 && $(id -u ubuntu) -ne 0 ]]
app="$stage/desktop/siyuan-3.8.12-linux"
node="$stage/desktop-test-node"
[[ -d "$stage/fixture/tmp" && ! -e "$stage/fixture/workspace" && ! -e "$stage/fixture/report.json" ]]
printf '%s  %s\n' \
  a60bbba4f90d9bfc79a350bcfa2e1ecf422d5d423465efa62b4f18dd9a31f2f4 "$stage/siyuan-3.8.12-linux.tar.gz" \
  25ab04dfd586b5061ff2250fcb5f587764e0327f263e34111e14733f5b4fd149 "$app/siyuan" \
  444d1444d0b1d5cd653fcbd1f5266365ce48e42ac27f48b5ee30ace99d3f7e31 "$app/resources/kernel/SiYuan-Kernel" \
  d931c649850ffa7155b8ceffb400dc916ef325866e509cc52ae36e33e8fbb9a9 "$node" \
  "$candidate_zip_sha" "$stage/gate/package.zip" \
  5eca30464102c495f434d0247471b3f349c9a172bdbdfcd53a62359946474bc9 "$stage/gate/offline-fixture.tar.gz" | sha256sum -c -
for item in bwrap xvfb-run xauth runuser unzip; do command -v "$item" >/dev/null; done
"$node" --check "$stage/gate/gate.mjs"
printf 'Stock E5-03 staging: %s\n' "$stage"
runuser -u ubuntu -- bwrap --unshare-all --die-with-parent --clearenv \
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /bin /bin \
  --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/alternatives /etc/alternatives \
  --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp \
  --ro-bind "$app" /opt/siyuan --ro-bind "$node" /opt/node \
  --ro-bind "$stage/gate" /gate --bind "$stage/fixture" /fixture --chdir /fixture \
  --setenv PATH /usr/bin:/bin --setenv HOME /fixture/home --setenv XDG_CONFIG_HOME /fixture/config \
  --setenv XDG_CACHE_HOME /fixture/cache --setenv XDG_DATA_HOME /fixture/data \
  --setenv XDG_STATE_HOME /fixture/state --setenv XDG_RUNTIME_DIR /fixture/runtime --setenv TMPDIR /fixture/tmp \
  --setenv EXPECT_UID "$(id -u ubuntu)" \
  --setenv HOST_MNT "$(readlink /proc/self/ns/mnt)" --setenv HOST_NET "$(readlink /proc/self/ns/net)" \
  --setenv HOST_PID "$(readlink /proc/self/ns/pid)" \
  /usr/bin/xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp' /opt/node /gate/gate.mjs
