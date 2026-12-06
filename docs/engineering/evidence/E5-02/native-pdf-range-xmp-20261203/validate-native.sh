#!/usr/bin/env bash
set -euo pipefail
s=$(dirname "$(realpath "$0")")
repo=$(realpath "$s/../..")
archive="$repo/docs/engineering/evidence/E5-02/native-pdf-range-prototype-20261203"
prior="$repo/tmp/e502-pdf-range-prototype-20261203"
export HOME="$s/home" TMPDIR="$s/temp" XDG_CONFIG_HOME="$s/home" XDG_CACHE_HOME="$s/home" XDG_DATA_HOME="$s/home"
export PYTHONPATH=/root/.cache/uv/archive-v0/S9J8-5riy_IkaFyu PYTHONDONTWRITEBYTECODE=1
cd "$s"
(cd "$archive" && sha256sum --strict -c SHA256SUMS) > archive-verify.log
cmp "$prior/src/Cargo.lock" src/Cargo.lock
cmp "$archive/src/Cargo.lock" src/Cargo.lock
cmp "$archive/src/crates/reflexo-typst/examples/e502_pdf_probe.rs" src/crates/reflexo-typst/examples/e502_pdf_probe.rs
cmp "$archive/compile-pdf-range.patch" compile-pdf-range.patch
diff -qr "$prior/src" src
diff -qr "$archive/fixtures" fixtures
sha256sum "$prior/target/debug/examples/e502_pdf_probe" target/debug/examples/e502_pdf_probe /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc > binaries-and-font.sha256
set -x
python3 -B run-native-tests.py > native-tests.log 2>&1
python3 -B read-pdfs.py "$archive/outputs" > reader.json 2>reader.stderr.log
