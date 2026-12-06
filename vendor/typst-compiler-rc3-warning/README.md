# Pinned Typst compiler warning backport

`typst_ts_web_compiler_bg.wasm` is the rebuilt compiler, not the upstream npm binary. Its SHA-256 is `4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295` (21,678,478 bytes). The original renderer remains unchanged.

Use the frozen Bun install so the matching [wasm-bindgen import patch](../../patches/typst-ts-web-compiler-0.6.1-rc3-wasm-bindgen.patch) is applied. The normal build verifies and provisions the compiler from this local file. The offline build verifies existing assets only, so run the normal asset provisioner first on a fresh checkout. Do not mix the rebuilt compiler with the upstream glue, or the upstream compiler with the patched glue.

See the [compiler provenance manifest](../../public/licenses/typst-sdk/COMPILER-REBUILD.json), [fixed source patch](../../patches/typst-ts-web-compiler-0.6.1-rc3-success-warnings.patch), and [offline rebuild recipe](../../scripts/test/rebuild-typst-rc3-warning-candidate.sh). The separate corresponding-source archive and its public availability are release requirements, not satisfied merely by this directory.
