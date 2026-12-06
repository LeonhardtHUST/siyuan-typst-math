# E5-02/task-137 — embedded-file refusal on both optimized pairs

**PASS for the local synthetic fixture.** Both raw ESM/WASM pairs refused all three ranges in mode 0 (raw bytes) and mode 3 (structured diagnostics). This is independent fixture readback; the [task-17 author run](<../wasm-range-abi-20261203/build/smoke.jsonl#L62-L63>) only covered omitted/retained attachment-page ranges. No author commands were run.

| Raw `compile_pdf_range` interval | Attachment markup in range | Mode 0, both pairs | Mode 3, both pairs |
| --- | --- | --- | --- |
| 1–1 | No | Guard string thrown; no PDF | Same |
| 2–2 | Yes | Guard string thrown; no PDF | Same |
| 1–2 | Yes (all pages) | Guard string thrown; no PDF | Same |

All 12 attempts threw the same JS **string**, a formatted `SourceDiagnostic` with severity `Error` and the exact message `PDF range export does not support embedded files`. Mode 3 did not return a structured diagnostics envelope for this refusal. The [result](<result.json#L15-L20>) keeps the entire thrown string, including the fixture-specific span.

- **Positive full-document control:** The [fixture](<smoke.mjs#L57-L66>) maps one 36-byte synthetic ASCII `.txt` from memory, puts `pdf.embed` only on page 2, and uses `date: none`. Each mode-0 full compile returned the same 6,426-byte `%PDF-` result. The [byte-marker readback](<result.json#L14>) counted two `/Type /Page` tokens, one `/EmbeddedFiles`, one `/Type /EmbeddedFile`, one `/Type /Filespec`, and three occurrences of the literal fixture filename. This is fixture-specific marker evidence, not PDF object traversal or extraction/verification of the embedded payload bytes.
- **Plain control:** Each compiler then [replaced the same source path](<smoke.mjs#L130-L141>) with the two-page document without `pdf.embed`, leaving the synthetic file mapped. All [six range/mode cases per pair](<result.json#L21-L27>) returned PDFs with the expected one or two page markers and none of the sampled attachment markers. Mode 3 returned a result-only object with a `Uint8Array`; its bytes matched mode 0. Within each pair, 1–2 matched the plain full PDF and the singleton PDFs differed. All corresponding responses and PDF bytes matched across the pairs.
- **Pins and limits:** Same [task-136 read allowlist and guard style](<../task17-task67-node-pair/RECEIPT.md#L18-L37>), with only the entry script changed. The [input receipts](<result.json#L4-L11>) identify Node 24.22.3, the font, ESMs and both distinct optimized WASMs by SHA-256. The raw ESM URLs initialized separately, each called its own importer once and used a distinct WASM instance and memory. No companion import, real data, downloads, network, PDF disk writes, rebuild, or OS sandbox changes. Zero JS network-guard attempts; Node permissions and JS guards are not OS isolation. No Vite, browser, CSP, host or production validation. Range export is not a safety-redaction mechanism; this does not establish removal assurance. **WASM byte reproducibility still fails** and this is not release or OBL acceptance.

## Reproduce

Run from the repository root. The command checks the exact native Node path and hash before launching; the [runner](<smoke.mjs>) checks the other five exact regular-file hashes before importing either ESM. To compare against the recorded result, omit the output redirect when that file already exists.

```bash
set -euo pipefail
set -C
root="$PWD"
node_bin=/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node
out="$root/docs/engineering/evidence/E5-02/task17-task67-node-embedded"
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
