# E3-08/task-56 — Differential compiler audit

**Completed: observable parity for this synthetic Node 24 corpus; raw vector bytes differ.** This is neither a full formula golden suite nor engine promotion/acceptance.

## Pair and isolation

Read [engine selection](../../docs/engineering/evidence/E3-08/ENGINE_SELECTION.md), [compiler smoke](../../scripts/test/compiler-smoke.mjs), and the [task-51 archive](../../docs/engineering/evidence/E5-02/wasm-range-abi-20261203/README.md) with its [independent report](../../docs/engineering/evidence/E5-02/wasm-range-abi-20261203/independent/REPORT.md). Used the existing gate's math, mixed-font, inline-preset and two-page document examples, smoke's malformed matrix and simple math, and task-51's existing `path` deprecation trigger. The PDF control adds a fixed date and explicit font. All inputs are static synthetic UTF-8 bytes, mapped at identical virtual paths with no host assets, packages, or real notes.

| Pair | Actual glue SHA-256 | Actual WASM SHA-256 |
| --- | --- | --- |
| Old locked warning compiler | `13873a6012252c5363ad2dacf1790d0b542eec3d2752917cc9e4ff8b4859fb25` | `4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295` |
| Task-17 compiler | `76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0` | `050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f` |
| Shared frozen renderer | `d63f94417c70a038b12202c099aa6be40b755c260b7ed1a11b7ec60cfaa2ec29` | `7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2` |

Old and renderer WASM match the [asset lock](../../scripts/assets-lock.json#L121-L130); old/renderer glue hashes pin the actual installed ESM, not a claim about released bundled Worker JS. Both candidate hashes match task-51's receipt. All four installed Typst npm manifests report `0.6.1-rc3` and agree with the [npm lock](../../package-lock.json#L822-L843) and applicable direct pins; matrix records local manifest hashes and lock archive SRI, not an archive re-verification. All 25 locked assets passed size and SHA-256 checks. Both compilers registered the same 23 raw font assets in manifest order, with ordered path/size/hash list digest `3904ca202be78e6cfa9aa76a84a1a6a378de9f13ac49ca77ad70917a3564a2c9`.

Separate direct ESM glue modules, explicit matched WASM byte inputs, independent compiler builders, one frozen renderer instance with fresh per-artifact sessions. No SDK import swapping or fallback. Node v24.22.3 under a cleared environment, UTC, scratch HOME/TMP, restricted file reads and scratch-only writes. Common JS network entry points were deny/count stubs (zero attempts); this is not an OS network namespace test. No external tools needed beyond local Node and replay shell.

## Results

Two final runs produced byte-identical [exact matrices](audit2-matrix.json) (`d5907eea65c1624e99c652be5af7aa5e5db2890fb4ff3df7ebca158c6b9b7964`). Six paired fixtures / 12 primary compile calls per run, plus two PDF-source vector companion compiles and two real baseline queries. Two compiler modules and the renderer initialized cleanly per run. Four single-page SVG pairs, the PDF and its separate stacked-SVG companion were compared by bytes (not only hashes). Diagnostic envelopes and ordered `{package,path,range,severity,message}` matched 6/6; only severity case was normalized. Geometry comparison used numeric viewBoxes and renderer session point dimensions/page offsets, plus ordered path outlines and SVG hashes after canonicalizing only declared IDs and local references. No numeric tolerance, coordinate rounding, or rendering difference hidden by normalization.

| Fixture | Old/new raw vector changed bytes (equal length) | Observable result |
| --- | ---: | --- |
| Integral + fraction | 2528 | Exact SVG and geometry |
| Inline `half` preset | 827 | Exact SVG and geometry; same raw query, **15.38 pt** (15.38 / 11 em) |
| `Aé酉阈` + math | 4118 | Exact SVG and geometry, 7 ordered paths |
| `path` deprecation + `a + b` | 1369 | Exact SVG and geometry; same one warning at `3:9-3:13` |
| Unclosed matrix | — | Same `unclosed delimiter` at `6:5-6:6`, no result |
| Fixed-date whole PDF | 6590 (separate vector companion) | Exact 6868-byte PDF, SHA-256 `05fc70627cde71a8501a0633a41b5caf11b85e14ef8e915eec0c6b16078ec7e0`; exact stacked SVG/geometry on companion |

**Actual difference:** all five vector payloads differed deterministically even though their rendered SVGs did not. No conclusion about which internal fields or encoding changes caused this; consumers relying on raw vector byte identity do not have parity. **Limits:** PDF marker checks on this control found two 144×96 pt page objects and the expected creation/modification dates, but were not an independent reader test; the companion renders the same source via vector, not the PDF. No browser, DOM/ink measurements, SiYuan host, product dispatch/protocol, range API, external registry, golden suite, staging or release checks. No work on task-53 or task-54.

## Replay

From the repository root, using the pre-existing local Node v24.22.3 (override `NODE24` with its exact executable path if needed):

```sh
/bin/bash tmp/e308-compiler-parity-20261203/run.sh replay1
```

Use a new lowercase run name each time; output creation is exclusive. [Launcher](run.sh) contains the exact Node command and file-permission arguments; [harness](audit.mjs) contains pins and synthetic sources. [Repeat matrix](repeat-matrix.json) is identical to the primary; the `audit1` files are the initial probe before explicit byte comparisons were added. All writes are in this scratch directory only.
