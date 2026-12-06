# E5-02/task-67 — clean offline rebuild checkpoint

**Scope:** One independent local rebuild of the task-17 raw pre-CSP compiler candidate, from the task-55 draft. All generated files are below this new scratch prefix. No network/download/install requested, no build cache reused, and no renderer, browser/Worker/SiYuan, CSP, package/ZIP, source-availability, license/OBL-15 or release acceptance test.

## Preflight passed

- [Archive receipt](<prepare.log>): outer SHA-256 `947615d586d9e81eb4fe4f9a8ffb524fcafb1c590343926c8663906d5d56d6fd`; nested SHA-256 `f98ecc24faff4a80f165df3924e98744ffe9d29c0436a8ee5f972307326c75e0`. Full [outer](<outer.members.jsonl>) and [inner](<inner.members.jsonl>) inventories checked before extraction; only flat regular files and directories; no links, escapes, special members, or symlink ancestors. Only four patches, nested base, needed readback receipts, workspace, vendor and two inner manifests selected. Archived preparation scripts were not executed. The staging check initially stopped at a local parser separator error before applying any patch; after correcting the receipt parser, replay reused the already-inspected fresh source tree (not a compile retry).
- [Replay receipt](<replay.log>): three ordered `-p1` patches, then separate `-p3` XMP overlay; forward and reverse zero-fuzz dry-runs. Workspace snapshots matched all 1,549 pre- and 1,550 post-patch file hashes. Both pre-/post-overlay vendor checks matched all 25,184 file hashes across 582 crates. Exact XMP catalog `25c6342912f4e9db08c53daac20b9f67d1e58f15a0e401b9bd880a639bd99b8f`; updated vendor checksum `6e8268d2636a34014996e9e2a0059ef2849a822018d03d8ceda30bd0590254b7`, only catalog digest changed and `package: null` preserved. Exact CRLF lock SHA-256 `37534dbca0d1d08e8fa4662678047e1fd94316d463b7fa7a00e30935568ea0c9`. Explicit Cargo config differs from original only in absolute vendor path. All 11 live originals verified against the archived task-17 receipt.
- [Tool receipt](<tools.log>): task-17 rustc, cargo, bindgen, Binaryen and Node SHA-256s matched. Four installed Rust component payloads compared file-for-file with the official local channel-manifest-pinned archives (146 files, including all 35 host and 28 wasm32 std files); rustc reported the task-17 sysroot and both verified target library directories. Bindgen and Binaryen executables matched their pinned local release archives; Node 24.22.3 matched the exact recorded binary hash.

## Execution receipt

Exactly one invocation of the re-expressed [build script](<build.sh>), managed job `bash-8cffa1c5fbe844bd` (16-minute cap, 20-second kill grace):

```sh
run=$PWD/tmp/e502-matching-source-rebuild
/usr/bin/timeout --kill-after=20s 16m /usr/bin/env -i PATH=/usr/bin:/bin \
  HOME="$run/home" TMPDIR="$run/temp" XDG_CACHE_HOME="$run/cache" \
  CARGO_HOME="$run/cargo-home" CARGO_TARGET_DIR="$run/target" \
  CARGO_INCREMENTAL=0 CARGO_NET_OFFLINE=true LANG=C.UTF-8 \
  /bin/bash "$run/build.sh" > "$run/build.log" 2>&1
```

[Build stdout/stderr and command trace](<build.log>) includes `cargo build -p typst-ts-web-compiler --release --target wasm32-unknown-unknown --no-default-features --features web,misc --locked --offline --jobs 4` with explicit Cargo config and manifest. Bindgen `--target web`; wasm-opt `-O --enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int` with four Binaryen workers capped (`BINARYEN_CORES=4`); reviewed exact workspace debundler with pinned Node, run only in the fresh pipeline folder.

## Outcome

**Completed; exact reproducibility did not pass.** The pipeline exited 0; Cargo reported 6m 49s. The unmodified-byte [comparison](<comparison.tsv>) against task-17 returned 1: 8 equal, 3 different, 0 missing. The first divergence was raw Cargo WASM at offset 36,662 (zero-based), task-17 byte `a8` vs task-67 byte `e8`. The saved bindgen WASM and optimized WASM also differ; all web JS, debundled ESM, shims and generated declarations match exactly. No normalization was used. [Rebuilt artifact hashes](<artifact/outputs.sha256>) and [stage checkpoints](<checkpoints.log>) are retained alongside the comparison.

| WASM stage | task-17 SHA-256 | task-67 SHA-256 |
|---|---|---|
| Raw Cargo | `177d1e73c5ebdea15cf31b534a9e5c68cd72802c347da55623f998337b8dbd86` | `7f18fc800f7ff446759a3a95f2a8978794450fc4fdf207fdd1bdc2e9db2b7685` |
| Bindgen | `0dbb0a90a3f0ea66acb1fd4ba7b391e3f73e5bb30cd5f2fb70dfa9436e258fcf` | `b14454fb428d762cbde2d83008bcabec55c848c34fc1f34f994463add9b1496f` |
| Optimized | `050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f` | `2b8e938329fd30ba21273a34803b835928c67df65c783032b93c42b500db209a` |

[Read-only path evidence](<wasm-path-readback.log>): at each WASM stage each binary embeds its own scratch prefix 1,646 times, with no occurrences of the other prefix. This establishes one observed byte difference, not a complete explanation of divergence. No retry or output substitution was attempted.
