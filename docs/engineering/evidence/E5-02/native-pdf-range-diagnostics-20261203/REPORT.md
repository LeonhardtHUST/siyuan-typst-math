# E5-02 / task-43 — native candidate: PDF range diagnostics and timestamp parity

**STATUS: PASS for isolated native candidate and host typecheck; WASM/JS untested.** Addresses the two source issues called out in the [original integration HOLD](<../../docs/engineering/evidence/E5-02/native-pdf-range-prototype-20261203/REPORT.md#L33>). This does not clear the release/integration HOLD, validate a JS interface, or change E5-02 acceptance.

## CHANGES

- [Candidate delta](<patches/compile-pdf-range-diagnostics-clock.patch>) only touches the new entry and its Rust writer helper. The range entry takes trailing `diagnostics_format: u8`, executes `g.compile()` once through the existing fixed `take_diag!`, and forwards the resulting warning list and bytes to `attach_artifact_diagnostics`. The intended formats are unchanged from the warning backport: raw bytes (`0`), `{ result }` (`1`), and `{ result, diagnostics }` when warnings exist (`>=2`; structured only for `3`). Compile failures use the same macro's error policy. Range validation and writer errors still return `Err`, not successful artifacts; bounds, physical indexing, and whole-document embed refusal are unchanged. The full PDF artifact path and incremental entry are unchanged from the warning-patched baseline.
- `PdfRange::write` uses the pinned public `tinymist_std` clock and conversion via the existing `crate::time` re-export: `utc_now` → `to_typst_time` → `Timestamp::new_utc`, like the default [Tinymist `PdfExport`](<../e602-corresponding-source/vendor/tinymist-task-0.13.24-rc1/src/compute/pdf.rs#L19-L55>). `write_with_clock` provides a Rust-only injected UTC clock, evaluated after both guards. The pinned writer, not the wrapper, decides whether `document(date: …)` uses the clock, uses an explicit value, or omits date fields. No new dependency, private API, or new writer/vendor delta for parity.

### Exact inputs and layers

Pinned typst.ts `6b489ea8c8f11e7cceb61386365a5c9d3b4cd699`; Typst `f238f4e52ae25b195868dc64b344b95b85a63a41`; Tinymist `0.13.24-rc1`. [Forward replay](<replay.log>) extracted the pinned typst.ts commit and applied the three source deltas in order with `patch -p1 --fuzz=0`. Replay and build source match; GNU patch's offset backup and the two evidence-only native drivers are not release source. [Patch digests](<final-patch-check.log#L3-L6>):

| Order | Layer | SHA-256 |
|---|---|---|
| 1 | [Existing warning backport](<patches/typst-ts-web-compiler-0.6.1-rc3-success-warnings.patch>) | `c87f76df06b9ca0dbb7f2d54cc76c998d6f2f6eb2335875cdc9689a04f11c06c` |
| 2 | [Archived range prototype](<patches/compile-pdf-range.patch>) | `38a796f746c3bcfca101a6566043d37744fa67388c9a001ef24c7123f16d0f9e` |
| 3 | [New parity delta](<patches/compile-pdf-range-diagnostics-clock.patch>) | `ac6d40c3fce8b4acc759d7afd4f0fcdf5b612b3cdf960bf912731428b3321f10` |
| Separate Typst repository root | [Inherited XMP writer layer](<patches/typst-pdf-xmp-page-count.patch>) | `ae15f80ff508b3e6e0eddc972acc0596ad40bf19ae814bc8d0e3880cc5e4718f` |

[Local Cargo config](<cargo-home/config.toml>) selects a fresh copy of the prior XMP vendor tree. [Byte comparison and checksums](<scope.log>) show zero vendor differences vs that tree. The inherited override remains exactly the [documented writer line and local checksum manifest](<../../docs/engineering/evidence/E5-02/native-pdf-range-xmp-20261203/CORRESPONDING-SOURCE.md#L17-L23>): original/patched `catalog.rs` SHA-256 `b53f2e0b27a8f94cc2bd9701c6a87a1f38ea329ffac1de5436bd5b85e54e03f7` / `25c6342912f4e9db08c53daac20b9f67d1e58f15a0e401b9bd880a639bd99b8f`; original/local `.cargo-checksum.json` SHA-256 `84f560017d93b5b1ad7cd4cdf4e39c820a58bd4a69f1615a6e2d6ba9a7ce27b4` / `6e8268d2636a34014996e9e2a0059ef2849a822018d03d8ceda30bd0590254b7`. The [LF lock](<src/Cargo.lock>) is byte-identical to the Git pin and archive (`e563f09cfbe3e85631e709f45bb95c1dcc4f7f6c46ef748985b14e89f82bc22b`).

## TESTS

Run from this scratch root with fresh outputs. [Cargo wrapper](<run-cargo.sh>) uses existing local stable Rust/Cargo 1.100.1 x86_64 only. Explicitly pass `--config "$PWD/cargo-home/config.toml"` before the subcommand so the vendored source takes precedence over the inherited mirror configuration. Tests use only synthetic markup, image and attachment, and the pinned vendored Noto font; no system font scan.

| Check | Result |
|---|---|
| `bash run-cargo.sh --config "$PWD/cargo-home/config.toml" check --locked --offline -j 2 -p typst-ts-web-compiler --no-default-features --features web,misc` | [Exit 0](<check-compiler-host-final.log#L250-L252>), 156 s including lock wait. Host Rust typecheck, no JS calls. |
| `bash run-cargo.sh --config "$PWD/cargo-home/config.toml" build --locked --offline -j 2 -p reflexo-typst --features pdf,system-compile --example e502_parity_probe` | [Exit 0](<build-native.log#L615-L616>), 224 s including lock wait. The [probe](<src/crates/reflexo-typst/examples/e502_parity_probe.rs>) uses the pinned `graph.compile`, the actual whole `PdfExport::run` and the candidate range helper, not the wrapper. |
| `python3 -B run-native-tests.py` | [29 passing cases](<native-tests.log#L151>), 17 PDFs and 12 output-free rejections. Numeric shape rejection takes zero compiles; both out-of-bounds and both embed rejections take one compile and zero injected clock calls. One compile yields [PDF bytes plus exactly one deprecation warning](<native-tests.log#L91-L96>). Full export remains able to embed. |
| `PYTHONPATH=/root/.cache/uv/archive-v0/S9J8-5riy_IkaFyu PYTHONDONTWRITEBYTECODE=1 PYTHONNOUSERSITE=1 python3 -B read-pdfs.py` | Exit 0; [PyMuPDF 2.2 / MuPDF 1.28.6](<reader.json>) independently read all 17 files without repair. Verified raw Info create/modify dates, XMP create/modify dates, page tree `/Count`, XMP `NPages`, page markers and boxes, and embedded payload in the full control. |

| `document(date: …)` | Full fixed reference and range 2–3, both creation and modification |
|---|---|
| `auto` | PDF Info `D:20230102030405Z`; XMP `2023-01-02T03:04:05Z`, from fixed epoch `1672628645` even with process `TZ=UTC-14`. Default-clock full and range also each fell inside their separately sampled UTC execution windows. The raw writer with no timestamp omitted both fields for `auto`, demonstrating the original omission. |
| Explicit date | PDF Info `D:20260102`; XMP `2026-01-02`, ignoring the injected clock; no timezone added. |
| `none` | Both date keys absent from Info and XMP; not filled in by the injected clock. |

For each fixed date mode, full and range 1–3 are byte-identical. For the explicit date, normal default-clock `PdfExport` is also byte-identical to the direct no-timestamp writer control. Range 2–3 keeps BETA/GAMMA and reports count 2 in both places; 3–3 keeps GAMMA at count 1. Earlier staging logs are preserved: initial Cargo invocation selected the inherited offline mirror; one subsequent check hit the unpatched macro because `git apply` skipped nested paths; the verified replay and final successful check supersede both. The first reader assertion expected the exact ending CJK glyph from the other font fixture. In this vendored-font fixture MuPDF sometimes extracts an en dash instead of the last glyph in the 3-page source; the successful reader asserts the CJK prefix and physical markers, not full glyph/text parity. No PDF conformance claim.

## BLOCKERS / boundary

The [archived WASM toolchain blockade](<../../docs/engineering/evidence/E5-02/wasm-toolchain-blocked-20261203/tool-stage.json>) was not revisited. No wasm32 target check, codegen, glue generation, JS diagnostics-envelope/marshaling/exceptions test, plugin/browser execution, release build, or acceptance change. No network/install, no delegation, and all task writes are confined to this fresh scratch root.
