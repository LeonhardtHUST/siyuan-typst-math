# E5-01 r242 synthetic directory fixture

**Windows native verification: UNRUN.** Run only on an explicitly authorized, disposable Windows native SiYuan host using the exact r242 ZIP identified below. Do not use an active profile or repeat previously refused operations. These synthetic inputs are not proof of licensed distribution; no release package is included.

## Byte and baseline checks

The five inputs are copied byte-for-byte from the UTF-8 literals in the [historical source (lines 241–253)](../../../../../tmp/e501-native-r242/attempt-b/gate.mjs#L241-L253), without running it. [SHA256SUMS](SHA256SUMS) uses paths relative to this folder and covers both selection roots. [Project/README.md](Project/README.md) and [NoMain/stray.typ](NoMain/stray.typ) have no terminal LF; the other three inputs use LF and end with LF.

The following SHA-256 values were verified by passive ZIP metadata inspection and byte reads (no extraction or execution). All three match the historical [CI P0 receipt](../../../../../tmp/e108-ci-r242-document-project/ci-p0.json), whose own hash also matches the [historical Linux native report](../stock-native-directory-project-r242.json).

| Artifact | SHA-256 |
| --- | --- |
| [r242 ZIP](../../../../../tmp/e108-ci-r242-document-project/package.zip) | `442e2082bf9947ba39908d0dc3ad1f58f6475b35d446ecbeb15379ed5323f88e` |
| ZIP entry `index.js` | `ba8835ad777238786223d5dd455f59bc53937f77e0cfd698098577ab004ad992` |
| ZIP Worker `typst-worker.mjs` | `07b520f052e48cb2aff55749dd1fe2f797f591d2eebc21a6e517a5850b07dad3` |
| [CI P0 receipt](../../../../../tmp/e108-ci-r242-document-project/ci-p0.json) | `b6b45d154cf901dac98c4e5a4ab0602aa699e8295e8dc42cab4b2d62b10006ee` |

## Preflight and acceptance on the authorized host

1. Verify the ZIP and both member digests before running. Stage exactly the five inputs under `Project` and `NoMain` in a Windows-visible disposable fixture location. Preserve names, nesting, and bytes (no BOM or newline conversion). Verify and record every staged file's hash against the manifest before selection and again after the run. Record the host/app versions and establish a before-state inventory and hashes of the disposable profile's native attachment store, with write observation in place for the run.
2. Use the native directory chooser to select `Project`. Confirm the root source and the nested dependency chain (`main.typ` → `src/tables.typ` → `../assets/measurements.csv`) and that the unsupported Markdown file is skipped. Then select `NoMain`: require a missing-root refusal and verify that the previous source and dependencies are still selected, without reselecting `Project`.
3. Explicitly invoke the compiler and read back the resulting PDF. Confirm `Nested root: 73 中文` in the PDF, including the Chinese glyphs. The historical reference is a 170 × 90 pt page rendered at 340 × 180 px at 144 DPI. Record observed dimensions and renderer/DPI; raster dimensions may depend on the renderer. Record the new PDF hash for traceability, not as a cross-host equality requirement.
4. Verify no native attachment writes occurred using the write observations and unchanged before/after attachment inventory and hashes. Exit the owned app normally and verify no run-owned processes remain; leave unrelated instances alone. Record the evidence and any unmet criterion rather than marking it passed.
