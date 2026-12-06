# E5-02 / board task-10 — XMP page count

**STATUS: PASS, isolated native prototype only.** All writes in this fresh scratch root. See the [one-line Typst patch](<typst-pdf-xmp-page-count.patch>) and [corresponding-source and checksum-override record](<CORRESPONDING-SOURCE.md>). [Vendor scope verification](<scope-verify.log>) and [raw diff summary](<vendor-diff.log>) show exactly two local vendor differences: `catalog.rs` and its file-checksum manifest. There are no changes to the typst.ts prototype source tree or prior/archive inputs. The patched writer counts the same active page references as `/Pages /Count`.

## Tests and artifacts

| Command (run from this scratch root) | Result |
|---|---|
| `git apply --check --verbose` at the pinned Typst checkout (read-only); `patch --dry-run --fuzz=0 -p3` then apply at the copied vendor crate; `python3 -B refresh-local-checksum.py` | Exit 0; [upstream apply check](<upstream-apply-check.log>), [stage log](<stage.log>). Original source compared to pinned Git blob; local checksum agreement and lock recorded separately. |
| `bash run-cargo.sh build --locked --offline -j 2 -p reflexo-typst --features pdf --example e502_pdf_probe` | Exit 0 in 157 seconds from a fresh target, [build log](<build-native.log#L372-L375>). Rust/Cargo 1.97.1 `x86_64-unknown-linux-gnu`. [Native probe](<target/debug/examples/e502_pdf_probe>), SHA-256 `38a44d586d45c70f9be06d0cfe25247bd4f72c475b25ee2f6dfac778fb7ae7b7`; [binary/font hashes](<binaries-and-font.sha256>). Existing [probe source](<src/crates/reflexo-typst/examples/e502_pdf_probe.rs>) calls the native range helper, or calls `typst_pdf::pdf` with default options for the full control. |
| `bash validate-native.sh` | Exit 0, [validation log](<validation.log>); verified archived hashes, lock, copied probe, range patch, fixture and unchanged prototype source before running the following checks. |
| `python3 -B run-native-tests.py` | Exit 0: [18 cases, 6 PDFs, 12 output-free rejections](<native-tests.log>). Guard 2–3 and guard 1–3 with embedded files both exit 2, `file_exists=False`. |
| `PYTHONPATH=/root/.cache/uv/archive-v0/S9J8-5riy_IkaFyu PYTHONDONTWRITEBYTECODE=1 python3 -B read-pdfs.py ABS_ARCHIVED_OUTPUTS` | Exit 0 with existing `/usr/bin/python3` 3.12.3 and PyMuPDF 2.2 / MuPDF 1.28.6. [Reader](<read-pdfs.py>), [JSON evidence](<reader.json>). Independently reads raw `/Pages /Count`, parsed XMP `NPages` and reader page count; none required repair. |

| Fresh PDF | Archived Count/XMP | Fresh Count/XMP | Retained order, effective media/crop sizes (pt) |
|---|---:|---:|---|
| [3–3](<outputs/range-3-3.pdf>) | 1/3 | 1/1 | GAMMA (420×340) |
| [2–3](<outputs/range-2-3.pdf>) | 2/3 | 2/2 | BETA (360×440), GAMMA (420×340) |
| [1–3](<outputs/range-1-3.pdf>) | 3/3 | 3/3 | ALPHA (300×380), BETA (360×440), GAMMA (420×340) |
| [Normal full](<outputs/full.pdf>) | 3/3 | 3/3 | ALPHA (300×380), BETA (360×440), GAMMA (420×340) |

Full and all-range are byte-identical to each other and to their archived specimens (SHA-256 `a67efa9dde52e0e60c514334597feecb939432ef95d749aa078e9e830593f179`). The [full embedded control](<outputs/full-embedded.pdf>) is also byte-identical to its archive. Both subset PDFs and the [deliberately unguarded embedded negative control](<outputs/unguarded-range-embedded.pdf>) are byte-identical to their archived specimens after changing **only** the one XMP page-count digit. The reader checks selectable CJK, boxes, vector/image content, outlines, labels, links, other metadata, and attachment presence/payload. This is not metadata redaction.

**BLOCKERS / scope:** No native blocker. WASM, bindings, application host behavior and acceptance were not tested; known missing Rust 1.88/wasm32/bindgen was not revisited. No production builds, external dependencies, or delegation.
