# E3-02/task-147 — positive math-font control and nested fixtures

**PASS for these fixtures.** A single invocation of the [runner](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/math-control.mjs>) on pinned Linux Node 24.22.3 exited **0**. The [earlier Noto-only failure receipt](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/RECEIPT.md>) remains in place; its runner and diagnostic JSON still match their recorded hashes.

The new run read only the allowlisted runner, original task-17 compiler ESM/WASM, same source converter modules, and one already-local [NewCMMath-Regular.otf](<public/fonts/NewCMMath-Regular.otf>) matching the [repository lock](<scripts/assets-lock.json#L106-L110>). It explicitly selected `New Computer Modern Math` for `math.equation` with fallback disabled. The `$ x^2 + 1 $` control produced a nonempty raw vector first, before importing either converter or running any nested fixture. All five documents used the same explicit math template, fresh in-memory compiler worlds, raw `vector` output and structured diagnostic mode `3`.

| Document(s) | Exact outer → inner LaTeX after forward conversion | Raw vector bytes | Structured diagnostics |
|---|---|---:|---|
| [Positive control](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/math-control.json#L54-L71>) | n/a | 2,912 | None returned |
| [Outer square original / roundtrip](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/math-control.json#L73-L123>) | `bmatrix` → `pmatrix` | 7,424 / 7,424 | None returned |
| [Inner square original / roundtrip](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/math-control.json#L124-L174>) | `pmatrix` → `bmatrix` | 8,416 / 8,416 | None returned |

Both intermediate LaTeX strings and both reverse Typst strings matched their full expectations, including delimiter placement, rows, and cells. The [result JSON](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/math-control.json>) records full input and vector SHA-256 values. Each original/roundtrip pair has different vector digests. Digest parity was not a criterion; this is not a render-equivalence test or production signoff.

The exact executable was verified before launch. The cleared-env Node process had a per-file read allowlist, no Node write or child permissions, and the prior task-136 JS network guards. The guards recorded **zero attempts**; this is not OS network isolation. The task-17 importer ran once for the pinned WASM. No PDFs, vectors, or notes were written by the runner; the launcher redirected stdout to the new result file. No production assets or sources were changed; E3-02 remains unsigned.

SHA-256: [runner](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/math-control.mjs>) `c73031673e6b8a28dc96e08174b21d47be5980a986161b2dd773d127b4ebd589`; [result](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/math-control.json>) `e6ccd839ae2fed6aeaa174329fc5ea76dd162404d5fae1a70d72abb59ed231f7`.

## Exact launch

From the repository root. The recorded launch used a non-overwriting stdout redirect.

```bash
set -euo pipefail
set -C
root="$PWD"
node_bin=/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node
out="$root/docs/engineering/evidence/E3-02/nested-matrix-task17-node"
a="$root/tmp/e502-wasm-range-resume/artifact/pipeline/pkg"
font="$root/public/fonts/NewCMMath-Regular.otf"
conv="$root/src/features/conversion"
test -f "$node_bin"
test "$(realpath -e -- "$node_bin")" = "$node_bin"
printf '%s  %s\n' 'a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01' "$node_bin" | sha256sum -c -
env -i TZ=UTC LC_ALL=C "$node_bin" --permission \
  --allow-fs-read="$out/math-control.mjs" --allow-fs-read="$font" \
  --allow-fs-read="$a/typst_ts_web_compiler.mjs" --allow-fs-read="$a/typst_ts_web_compiler_bg.wasm" \
  --allow-fs-read="$conv/typst-to-latex.ts" --allow-fs-read="$conv/latex-to-typst.ts" --allow-fs-read="$conv/subset.ts" \
  "$out/math-control.mjs" > "$out/math-control.json"
```
