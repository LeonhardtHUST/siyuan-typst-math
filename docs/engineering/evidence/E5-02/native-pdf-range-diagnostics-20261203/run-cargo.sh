#!/usr/bin/env bash
set -euo pipefail
S=$(dirname "$(realpath "$0")")
export HOME="$S/home" TMPDIR="$S/temp" XDG_CONFIG_HOME="$S/home" XDG_CACHE_HOME="$S/home" XDG_DATA_HOME="$S/home"
export CARGO_HOME="$S/cargo-home" CARGO_TARGET_DIR="$S/target" CARGO_NET_OFFLINE=true CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=0
export GIT_OPTIONAL_LOCKS=0
cd "$S/src"
RUST_BIN=/root/.rustup/toolchains/stable-x86_64-unknown-linux-gnu/bin
export RUSTC="$RUST_BIN/rustc"
"$RUSTC" --version --verbose
"$RUST_BIN/cargo" --version
printf 'start=%s cmd=' "$(date -Is)"; printf '%q ' "$RUST_BIN/cargo" "$@"; printf '\n'
start=$SECONDS
status=0
"$RUST_BIN/cargo" "$@" || status=$?
printf 'end=%s elapsed_seconds=%s exit=%s\n' "$(date -Is)" "$((SECONDS-start))" "$status"
exit "$status"
