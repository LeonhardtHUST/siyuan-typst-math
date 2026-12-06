# E3-02/task-147 — task-17 nested matrix proof

**Structure passed; compile proof blocked.** A single contained Linux Node 24.22.3 run used the current source converters and the existing task-17 compiler. The [runner](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/smoke.mjs>) exited **1** on the aggregate assertion after writing the [structured result](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/result.json>) to stdout.

| Fixture | Exact LaTeX outer → inner | Exact roundtripped Typst | Original / roundtrip compile |
|---|---|---|---|
| [Outer square](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/result.json#L54-L106>) | `bmatrix` → `pmatrix` | `mat(delim: "[", mat(1, 2; 3, 4), 5; 6, 7)` | Both rejected: `current font does not support math` |
| [Inner square](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/result.json#L107-L159>) | `pmatrix` → `bmatrix` | `mat(mat(delim: "[", a, b; c, d), e; f, g)` | Both rejected: `current font does not support math` |

The first fixture is an independent minimal variant without the grouping expression in the [test fixture](<tests/conversion/typst-to-latex.test.mjs#L26-L33>); the second uses the [test body verbatim](<tests/conversion/typst-to-latex.test.mjs#L35-L40>). Both current-source conversions matched the entire expected strings (including rows and cells), with no equivalence notes. Each compile used `$ … $` in a fresh in-memory document and compiler world, direct `compile` with `vector` output and structured diagnostics mode `3`. With the exact pinned Noto Serif CJK SC font, all four calls returned diagnostics only; there were **no vector bytes to digest or compare**. This font diagnostic does not establish whether the nested syntax compiles with a math-capable font. No render equivalence was tested, no font was substituted, and no converter or engine code was changed.

[Task-136 containment pattern](<docs/engineering/evidence/E5-02/task17-task67-node-pair/RECEIPT.md#L12-L36>): executable hash checked before launch; exact regular files and SHA-256 pins verified before converter/compiler import. The cleared-environment Node process used a per-file read allowlist and no write or child permissions. The direct task-17 ESM loaded pinned WASM bytes via one importer call. The matching JS deny/count stubs recorded **0 guarded network attempts**; this is not OS network isolation. No PDF, vector, or notes files were produced by the runner. No second candidate or installed tooling was exercised. E3-02 parent remains unsigned.

SHA-256: [runner](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/smoke.mjs>) `9e96f02936bb412e60bb81bce403dda02bc9777e65cbfa0110be5a9788c7bef6`; [result with diagnostics](<docs/engineering/evidence/E3-02/nested-matrix-task17-node/result.json>) `0588610cbc0dc3533dcfe26ae05809b2e7096731d11081b807dac3efe2ca4355`.

## Exact launch

From the repository root. The original non-overwriting stdout redirect is shown; use stdout rather than overwriting the recorded result if inspecting a run.

```bash
set -euo pipefail
set -C
root="$PWD"
node_bin=/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node
out="$root/docs/engineering/evidence/E3-02/nested-matrix-task17-node"
a="$root/tmp/e502-wasm-range-resume/artifact/pipeline/pkg"
font="$root/tmp/e502-wasm-range-resume/archives/source/typst.ts-6b489ea8-corresponding-source/vendor/typst-dev-assets-0.13.0/files/fonts/NotoSerifCJKsc-Regular.otf"
conv="$root/src/features/conversion"
test -f "$node_bin"
test "$(realpath -e -- "$node_bin")" = "$node_bin"
printf '%s  %s\n' 'a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01' "$node_bin" | sha256sum -c -
env -i TZ=UTC LC_ALL=C "$node_bin" --permission \
  --allow-fs-read="$out/smoke.mjs" --allow-fs-read="$font" \
  --allow-fs-read="$a/typst_ts_web_compiler.mjs" --allow-fs-read="$a/typst_ts_web_compiler_bg.wasm" \
  --allow-fs-read="$conv/typst-to-latex.ts" --allow-fs-read="$conv/latex-to-typst.ts" --allow-fs-read="$conv/subset.ts" \
  "$out/smoke.mjs" > "$out/result.json"
```
