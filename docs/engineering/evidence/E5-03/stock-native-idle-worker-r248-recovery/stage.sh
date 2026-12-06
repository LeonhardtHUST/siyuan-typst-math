#!/usr/bin/env bash
set -euo pipefail
umask 022
d=$(realpath -e -- "$(dirname -- "${BASH_SOURCE[0]}")")
[[ $d == "$PWD/tmp/e503-native-r248/recovery-20261203" && ! -e "$d/stage.txt" ]]
host=tmp/e304-r203-stock-resume/siyuan-3.8.12-linux.tar.gz
candidate=tmp/e108-ci-r248-idle-worker/package.zip
fixture=tmp/e304-web-r208-host/e304-web-r209b-host-e/offline-fixture.tar.gz
node=/root/.local/share/vite-plus/js_runtime/node/26.13.1/bin/node
printf '%s  %s\n' \
  a60bbba4f90d9bfc79a350bcfa2e1ecf422d5d423465efa62b4f18dd9a31f2f4 "$host" \
  ecd62b726b46743a586e7dd9d5df5600b0a9ae7b581da68393d03e78bea3300e "$candidate" \
  5eca30464102c495f434d0247471b3f349c9a172bdbdfcd53a62359946474bc9 "$fixture" \
  d931c649850ffa7155b8ceffb400dc916ef325866e509cc52ae36e33e8fbb9a9 "$node" | sha256sum -c -
s=$(mktemp -d /tmp/typst-linux-electron-3812.e503-idle.r248recovery.XXXXXX)
printf '%s\n' "$s" | tee "$d/stage.txt"
chmod 0755 "$s"
mkdir -- "$s/gate" "$s/desktop"
install -d -m 0700 -o ubuntu -g ubuntu "$s/fixture" "$s/fixture/tmp"
cp --reflink=auto -- "$host" "$s/siyuan-3.8.12-linux.tar.gz"
install -m 0755 -- "$node" "$s/desktop-test-node"
cp --reflink=auto -- "$candidate" "$fixture" "$d/gate.mjs" "$s/gate/"
tar --extract --gzip --file "$s/siyuan-3.8.12-linux.tar.gz" --directory "$s/desktop" --no-same-owner --no-same-permissions
printf 'Review-only staging complete: %s\n' "$s"
