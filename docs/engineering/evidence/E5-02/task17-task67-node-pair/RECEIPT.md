# E5-02/task-136 — local Node pairwise smoke

**PASS for this one fixture.** The existing task-17 and task-67 optimized pairs produced byte-identical corresponding PDFs and identical sampled diagnostics/rejection values on pinned Linux Node 24.22.3. The two WASMs remain byte-different; this is not a reproducibility, production, or general equivalence result.

| In-memory PDF | Bytes (each) | SHA-256 (each) |
|---|---:|---|
| Full and explicit range 1–3 | 6,795 | `e6884d8be79b2926bb562ceb9ab84b8933a86ed53859affd1709974820891371` |
| Subset 2–3 | 6,343 | `e28693da307c7eb11f63046880b6ec72acca1689b81bd0ce1296410feb967005` |

The [runner](<smoke.mjs>) follows the [previously reviewed fixture](<../wasm-range-abi-20261203/independent/smoke.mjs#L39-L87>) with the same three explicit pages, pinned font and `date: none`. The full output equals 1–3 within each pair; 2–3 differs from full. All 11 cross-pair PDF comparisons use direct byte equality, not digest equality alone. Full and subset match their mode-0 bytes in modes 1–4: result-only (1), compact warning (2 and 4), structured warning (3). The [five thrown strings and diagnostic-only result](<result.json#L416-L499>) match, including the exact out-of-bounds trace and the `unclosed delimiter` diagnostic. Receipt `response` sizes and digests describe UTF-8 JSON of the recorded response metadata; `pdf` sizes and digests describe raw returned bytes. No PDFs were written.

Five workspace inputs (two ESMs, two optimized WASMs and one font) were checked as exact regular files and SHA-256 verified before either import. See [input and initializer receipts](<result.json#L17-L148>), the [static readback](<../independent-rebuild-20261203/ABI-SURFACE-READBACK.md#L5-L14>), [comparison](<../independent-rebuild-20261203/comparison.tsv#L7-L12>) and [rebuilt hashes](<../independent-rebuild-20261203/artifact/outputs.sha256#L6-L11>). Each distinct ESM URL rejected without its own importer, invoked that importer once for its verified WASM bytes, and reused only its own instance on a repeat initializer call. Instances and memories were distinct. Direct ESM only: no shim, declarations, or other artifact companions were imported.

One run in a cleared environment with Node's read allowlist and no Node file-write or child permissions. The prior JS deny/count stubs were installed before either artifact import: **zero guarded network attempts**, no external contact initiated. These guards are not OS network isolation; the runner neither established nor verified an OS network boundary. No rebuild, browser, plugin or publication activity. Historical reproduction remains 8/11 equal (three WASM differences); no production candidate is approved by this check.

## Reproduce the smoke

From the repository root. The [Node executable pin](<../independent-rebuild-20261203/tools.log#L1>) is checked before launch. The output redirect is non-overwriting; use stdout instead when inspecting an existing receipt.

```bash
set -euo pipefail
set -C
root="$PWD"
node_bin=/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node
out="$root/docs/engineering/evidence/E5-02/task17-task67-node-pair"
a="$root/tmp/e502-wasm-range-resume/artifact/pipeline/pkg"
b="$root/tmp/e502-matching-source-rebuild/artifact/pipeline/pkg"
font="$root/tmp/e502-wasm-range-resume/archives/source/typst.ts-6b489ea8-corresponding-source/vendor/typst-dev-assets-0.13.0/files/fonts/NotoSerifCJKsc-Regular.otf"
test -f "$node_bin"
test "$(realpath -e -- "$node_bin")" = "$node_bin"
printf '%s  %s\n' 'a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01' "$node_bin" | sha256sum -c -
env -i TZ=UTC LC_ALL=C "$node_bin" --permission \
  --allow-fs-read="$out/smoke.mjs" --allow-fs-read="$font" \
  --allow-fs-read="$a/typst_ts_web_compiler.mjs" --allow-fs-read="$a/typst_ts_web_compiler_bg.wasm" \
  --allow-fs-read="$b/typst_ts_web_compiler.mjs" --allow-fs-read="$b/typst_ts_web_compiler_bg.wasm" \
  "$out/smoke.mjs" > "$out/result.json"
```
