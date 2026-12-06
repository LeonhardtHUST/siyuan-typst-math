import difflib
import hashlib
import io
from pathlib import Path
import subprocess
import tarfile

scratch = Path(__file__).resolve().parent
repo = scratch.parents[1]
cs = repo / 'tmp/e602-corresponding-source'
ts = cs / 'typst.ts'
fork = cs / 'typst'
pins = {
    ts: ('6b489ea8c8f11e7cceb61386365a5c9d3b4cd699', 'f15d58df8bf6c3489fac4b146c57ef4204808a4d'),
    fork: ('f238f4e52ae25b195868dc64b344b95b85a63a41', '26ec44153ad66c994e74b6c97e9281595ab2eaac'),
}

def git(root, *cmd):
    return subprocess.check_output(['git', '-C', str(root), *cmd])

def digest(data):
    return hashlib.sha256(data).hexdigest()

for root, (commit, tree) in pins.items():
    assert git(root, 'rev-parse', 'HEAD', 'HEAD^{tree}').decode().splitlines() == [commit, tree]
    print(root.name, commit, tree, flush=True)

lock = git(ts, 'show', f'{pins[ts][0]}:Cargo.lock')
assert lock == (scratch/'src/Cargo.lock').read_bytes()
assert lock == (ts/'Cargo.lock').read_bytes().replace(b'\r\n', b'\n')
print('Git LF Cargo.lock SHA-256:', digest(lock))
print('migrated CRLF Cargo.lock SHA-256:', digest((ts/'Cargo.lock').read_bytes()))

# Compare all vendored Typst fork files against the Git objects, not a version string.
vendor = cs/'vendor'
fork_archive = git(fork, 'archive', pins[fork][0], 'crates')
with tarfile.open(fileobj=io.BytesIO(fork_archive)) as tar:
    by_crate = {}
    for entry in tar:
        if entry.isfile():
            _, crate, file = entry.name.split('/', 2)
            if (vendor/f'{crate}-0.13.1').is_dir() and crate.startswith('typst') and file != 'Cargo.toml':
                by_crate.setdefault(crate, {})[file] = tar.extractfile(entry).read()
for crate, files in sorted(by_crate.items()):
    base = vendor/f'{crate}-0.13.1'
    actual = {str(f.relative_to(base)) for f in base.rglob('*') if f.is_file()}
    assert actual - {'Cargo.toml', '.cargo-checksum.json', '.cargo_vcs_info.json'} == set(files), (crate, actual ^ set(files))
    for file, data in files.items():
        assert (base/file).read_bytes() == data, (crate, file)
    print(f'{crate}: {len(files)} files byte-equal (normalized manifest excluded)')
assert len(by_crate) == 14, len(by_crate)

paths = [
    'crates/reflexo-typst/Cargo.toml',
    'crates/reflexo-typst/src/lib.rs',
    'crates/reflexo-typst/src/pdf_range.rs',
    'packages/compiler/src/lib.rs',
]
parts = []
for path in paths:
    new = (scratch/'src'/path).read_text()
    added = path.endswith('/pdf_range.rs')
    old = '' if added else git(ts, 'show', f'{pins[ts][0]}:{path}').decode()
    parts.append(f'diff --git a/{path} b/{path}\n')
    if added:
        parts.append('new file mode 100644\n')
    parts.extend(difflib.unified_diff(old.splitlines(keepends=True), new.splitlines(keepends=True),
                                     '/dev/null' if added else f'a/{path}', f'b/{path}'))
patch = scratch/'compile-pdf-range.patch'
patch.write_text(''.join(parts))
warning = repo/'patches/typst-ts-web-compiler-0.6.1-rc3-success-warnings.patch'
for name in ('stock', 'warning'):
    base = scratch/f'patch-check-{name}'
    base.mkdir(exist_ok=True)
    for path in paths:
        if not path.endswith('/pdf_range.rs'):
            new = base/path
            new.parent.mkdir(parents=True, exist_ok=True)
            new.write_bytes(git(ts, 'show', f'{pins[ts][0]}:{path}'))
    if name == 'warning':
        subprocess.run(['git', 'apply', str(warning)], cwd=base, check=True)
    subprocess.run(['git', 'apply', '--check', str(patch)], cwd=base, check=True)
    subprocess.run(['git', 'apply', str(patch)], cwd=base, check=True)
    print(f'git apply --check + git apply, {name}: exit 0')
print('patch SHA-256:', digest(patch.read_bytes()))
