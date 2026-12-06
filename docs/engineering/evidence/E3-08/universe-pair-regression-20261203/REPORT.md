# E3-08/task-62 — Exact E3-07 Universe corpus, paired local Node evidence

**Status: measured.** The old and task-17 compiler pairs rendered the same byte-exact SVG and geometry with the same frozen renderer on all seven successful paired cases, and gave the same diagnostic on the negative case. Some raw vector bytes differ. This extends task-56's synthetic corpus; it is not E3-07 or E3-08 acceptance, a production Worker or node package-registration test, or host acceptance.

## Inputs and boundary

- Sources: exact bytes of [geometry.typ](../../examples/universe/geometry.typ), [flow.typ](../../examples/universe/flow.typ), [curve.typ](../../examples/universe/curve.typ), and [measurements.csv](../../examples/universe/measurements.csv). No source wrapping, rewriting, or derived package fixture. The same historical CSV edit and plain formula were taken from the [historical gate](../../scripts/test/universe-examples-gate.mjs#L79-L96) and checked against the [E3-07 receipt](../../docs/engineering/evidence/E3-07/locked-universe-examples-r222.json); neither was executed. The historic gate's plain formula was also run **before** the failure as a recovery baseline.
- [Lock](../../examples/universe/packages.lock.json), SHA-256 `0de47f647740ff8fef9b93424e7667374cb12f83616249603cc5f3eff0b4a197`. Only the six corresponding archives from the retained directory were read. Bytes and compressed-file SHA-256 matched all lock entries. [Project local installer](../../src/features/packages/install.ts#L82-L134) used its bounded gzip/tar parser in memory and checked exact manifest identity/entrypoint. [Installed-record validation](../../src/features/packages/validate.ts#L36-L61) and [exact dependency checks](../../src/features/packages/dependencies.ts#L62-L91) passed in lock order. Package data was mapped into the [project memory access model and registry](../../src/features/packages/memory-vfs.ts), not written to disk. No archive command/script was run; only Typst evaluated the needed package imports as source for the requested compilations.

| Retained package | Bytes | SHA-256 |
| --- | ---: | --- |
| [oxifmt 0.2.1](../e307-universe-r222/oxifmt-0.2.1.tar.gz) | 11994 | `16fac2923032c59727de01e84d42cac45e8790da28df56effca49f4de41b09d9` |
| [cetz 0.3.4](../e307-universe-r222/cetz-0.3.4.tar.gz) | 76903 | `4f4b5a8d311d519e749940a766fe50521e40c041129e1c91af0c42e61f307514` |
| [fletcher 0.5.8](../e307-universe-r222/fletcher-0.5.8.tar.gz) | 50668 | `a61883a4af4ca923a37c597900e674f40dad3f7bde3f2a3d8fe8042e6ca8a66b` |
| [tiptoe 0.3.0](../e307-universe-r222/tiptoe-0.3.0.tar.gz) | 14720 | `e5e0c0eeea18ef16bc2e75f35d93b5d3209065bb0c00cc20630f1976a321b5e0` |
| [zero 0.3.3](../e307-universe-r222/zero-0.3.3.tar.gz) | 16546 | `de8d081c9f47d0d4b9087f5cc3cb9323fe3966dc33a034655da996775c7e5096` |
| [lilaq 0.3.0](../e307-universe-r222/lilaq-0.3.0.tar.gz) | 119229 | `0c203c6e99d4072b5e954323785774e8e0c45200b87b07e0d53cb22a0876ca9c` |

| Pair from [task-56](../../docs/engineering/evidence/E3-08/compiler-parity-20261203/REPORT.md#L9-L17) | Actual glue SHA-256 | Actual WASM SHA-256 |
| --- | --- | --- |
| Old locked warning compiler | `13873a6012252c5363ad2dacf1790d0b542eec3d2752917cc9e4ff8b4859fb25` | `4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295` |
| Task-17 candidate | `76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0` | `050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f` |
| One shared frozen renderer | `d63f94417c70a038b12202c099aa6be40b755c260b7ed1a11b7ec60cfaa2ec29` | `7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2` |

All 25 [asset lock](../../scripts/assets-lock.json) bytes/size pins were checked, including the two frozen WASM files. All four compiler builders (two per pair) received the same 23 raw fonts in manifest order; ordered list SHA-256 `3904ca202be78e6cfa9aa76a84a1a6a378de9f13ac49ca77ad70917a3564a2c9`. Each pair directly imported its own matched glue and instantiated with verified WASM bytes. Each successful compile used the shared frozen renderer via a fresh renderer session. No SDK fallback or swaps.

This measures **raw compiler ABI in Node**: direct `set_access_model`, `set_package_registry`, `compile`, and `map_shadow` with project memory helpers. It does not run the [production Worker](../../src/typst/worker-runtime.ts#L358-L399), its SDK initialization/protocol/lifecycle or package wire registration, nor the SDK's Node fetch/filesystem package registry. The E3-07 Worker gate is historical context, not a new Worker result or a byte-for-byte comparison to historical Worker SVGs. No browser, SiYuan/native export, attachment event/cache, host validation, or other package versions. No task-53/task-54 work.

Node v24.22.3 was launched with cleared environment, UTC, scoped file permission, no child/worker/addon/network grants, and counted deny stubs for common JS network entry points. Zero stub attempts in both runs. This is not an OS network namespace test. All experiment writes stayed in this fresh scratch directory; no install, downloads, listeners, or archive extraction to disk.

## Paired results

[Primary matrix](paired/matrix.json) and [repeat matrix](repeat/matrix.json) are byte-identical (SHA-256 `a09f7a4449e41c00b3e2819a3a78ac67e1c22f0531dcd94fdf93d8f1ec990dea`). All files in the two result directories compare byte-identical. Each run performed **16 actual compiles, 14 actual renderer sessions**, and recovered after two exact-package errors. Geometry used actual ordered SVG `d` strings (not just path counts/digests), numeric `viewBox`, and renderer page offset and point dimensions, with no rounding/tolerance. The full SVG raw bytes were compared, so transforms, paint, text/overlays, and other SVG content were not hidden by path-only comparison. All seven success pairs had no diagnostics; envelopes and ordered raw diagnostics matched on all eight paired cases.

| Case | Old and candidate geometry (`viewBox` w×h / paths) | Frozen SVG across pairs | Raw vector across pairs |
| --- | --- | --- | --- |
| [CeTZ geometry](paired/old-geometry.svg) | 69×52 / 2 | Exact | Exact |
| [Fletcher flow](paired/old-flow.svg) | 200×20 / 22 | Exact | Different |
| [Lilaq original](paired/old-curve.svg) | 143×105 / 101 | Exact | Different |
| [Lilaq edited CSV](paired/old-curve-updated.svg) | 143×105 / 101 | Exact | Different |
| [Lilaq restored CSV](paired/old-curve-restored.svg) | 143×105 / 101 | Exact | Different |
| [Plain formula before error](paired/old-ordinary-before-package-failure.svg) | 26×8 / 3 | Exact | Different |
| [Missing Fletcher 0.5.8](paired/matrix.json#L723-L795) | No vector, no renderer | Not applicable | No result |
| [Plain formula after error](paired/old-ordinary-after-package-failure.svg) | 26×8 / 3 | Exact | Exact |

**CSV behavior.** The 16-byte input stayed at the same virtual path with the same curve source and compiler instance per pair. The edit swaps signal values at times 1 and 2 (`1,3`→`1,2`, `2,2`→`2,3`; byte offsets 6 and 10). Both renders kept the same SVG byte count, layout, and 101 paths, but the stroked trace at zero-based path index 28 was the only changed path data: at x=36.875 and x=68.125, the y values 22.827381 and 42.17262 swapped. Endpoints and all x coordinates stayed fixed. Original SVG SHA-256 `593d6e04162857ad85a29f071c67e4e93d608fa530268dc23688e9a0f53b89d8`; edited `a1160912cd2a8677391d5aab34bdb679c215936c83e12d35d6bfa9870d79f1a7`. Restoration returned **byte-identical original SVG**, exact layout and paths, but did not restore raw vector bytes in either pair. See [trace coordinates and restoration checks](paired/matrix.json#L889-L1004).

**Missing-package isolation.** In a separate world for each pair with only Fletcher 0.5.8 omitted (other five exact packages still registered), the unchanged flow source produced one identical error: `package not found (searched for @preview/fletcher:0.5.8)` at `/project/flow.typ`, raw range `0:8-0:33`, with no vector payload. The raw registry trace was not identical: for that compile the old pair called CeTZ and missing Fletcher twice each, candidate once each. The same negative world then rendered the plain formula with no package lookups and byte-identical SVG to its own pre-error control. The raw vector bytes were different before vs. after on both pairs. These are observed ABI differences only; no attribution of vector bytes or interpretation of callback counts as a performance or product change.

## Replay and failure handling

From the repository root, `/bin/bash tmp/e308-universe-pair-regression/run.sh replay1`, with a fresh lowercase run name. The [launcher](run.sh) uses the existing local Node 24 path (or an exact `NODE24` override); the [audit script](audit.mjs) pins inputs, validates and runs both pairs locally, and writes the matrix plus individual SVGs into the exclusive run directory. A compile or render failure, a failed control, or missing paired coverage gives `partial` and nonzero exit; full paired output/diagnostic mismatches give `paired-difference` and nonzero exit. Raw vector-byte and registry callback-count differences are recorded separately. A duplicate run name was tested and returned nonzero without changing the primary matrix. The early exploratory [probe matrix](probe/matrix.json) and [superseded harness-error log](audit-run.log) are retained separately and are not the final result. The final runs have no failures or blockers within this local scope.
