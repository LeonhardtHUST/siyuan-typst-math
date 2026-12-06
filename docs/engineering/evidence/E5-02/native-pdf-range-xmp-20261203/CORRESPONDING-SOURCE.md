# E5-02 / task-10 — native XMP count source delta

Apply [typst-pdf-xmp-page-count.patch](<typst-pdf-xmp-page-count.patch>) with `patch -p1 --fuzz=0` from the pinned **Typst** repository root. It is distinct from [compile-pdf-range.patch](<compile-pdf-range.patch>), which belongs to the **typst.ts** repository; that existing range prototype was copied byte-for-byte. No component pins were advanced. The new patch changes just the one `num_pages` expression in `crates/typst-pdf/src/catalog.rs`: the catalog counts the same `Some(Ref)` set as [the page-tree writer](<vendor/typst-pdf-0.13.1/src/page.rs#L109-L114>), which supplies `/Kids` and `/Count`. `WithEverything` receives those same globals from `WithRefs`. No other metadata fields are scrubbed or rewritten by this change. No changes to the existing full entry point, warning/date logic, labels, links, page frames, or attachment guard.

| Input | Identity |
|---|---|
| typst.ts | `6b489ea8c8f11e7cceb61386365a5c9d3b4cd699` |
| Typst | `f238f4e52ae25b195868dc64b344b95b85a63a41` |
| Original catalog Rust file (Git blob) | `709b01553282b2d7415503e4442a7e788dbacf5a` |
| [Original catalog Rust file](<original/catalog.rs>) SHA-256 | `b53f2e0b27a8f94cc2bd9701c6a87a1f38ea329ffac1de5436bd5b85e54e03f7` |
| [Patched catalog Rust file](<vendor/typst-pdf-0.13.1/src/catalog.rs#L120>) SHA-256 | `25c6342912f4e9db08c53daac20b9f67d1e58f15a0e401b9bd880a639bd99b8f` |
| [Unchanged page-tree writer](<vendor/typst-pdf-0.13.1/src/page.rs>) SHA-256 | `ff49b4dc5ed69ece5f6b5fc988947e31cb76ee46acbf4cef5937682d838bed60` |
| [Writer patch](<typst-pdf-xmp-page-count.patch>) SHA-256 | `ae15f80ff508b3e6e0eddc972acc0596ad40bf19ae814bc8d0e3880cc5e4718f` |
| [Existing range patch](<compile-pdf-range.patch>) SHA-256 | `38a796f746c3bcfca101a6566043d37744fa67388c9a001ef24c7123f16d0f9e` |
| [Unchanged LF Cargo.lock](<src/Cargo.lock>) SHA-256 | `e563f09cfbe3e85631e709f45bb95c1dcc4f7f6c46ef748985b14e89f82bc22b` |

## Explicit local vendor override / build agreement

Per the task's isolated-build scope, this *local native prototype only* uses a complete copy of the existing pinned vendor tree. The [scratch Cargo config](<cargo-home/config.toml>) differs from the [original config](<original/config.toml>) only in the directory-source path; Cargo remains `--locked --offline`. This is a deliberate same-pin source overlay for this experiment, not vanilla bytes from upstream and not permission to distribute a binary attributed only to the pin. `patch --dry-run --fuzz=0 -p3` and then `patch --fuzz=0 -p3` targeted only the copied `typst-pdf-0.13.1` directory. The [stage log](<stage.log>) records the Git object comparison, patch apply and hashes. [refresh-local-checksum.py](<refresh-local-checksum.py>) checked the preserved original digest and every unaffected file, then replaced only the changed file digest in the local checksum manifest. Cargo's directory-source checksum mechanism was not disabled; the original `package: null` marker for the Git dependency, all other file checks, source definitions, and lock stayed intact.

- Preserved [original manifest](<original/.cargo-checksum.json>) SHA-256: `84f560017d93b5b1ad7cd4cdf4e39c820a58bd4a69f1615a6e2d6ba9a7ce27b4`.
- [Local manifest](<vendor/typst-pdf-0.13.1/.cargo-checksum.json>) SHA-256: `6e8268d2636a34014996e9e2a0059ef2849a822018d03d8ceda30bd0590254b7`.
- Keep the two patch layers and this override record with the pinned corresponding-source materials if the correction is carried forward. This scratch exercise did not change a production asset or prepare/approve a release.
