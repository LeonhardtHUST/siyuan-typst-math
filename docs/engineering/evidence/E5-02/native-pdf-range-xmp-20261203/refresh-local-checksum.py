"""Keep Cargo's directory-source checks active for one explicitly patched file."""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parent
pkg = root / 'vendor/typst-pdf-0.13.1'
manifest = pkg / '.cargo-checksum.json'
original = (root / 'original/.cargo-checksum.json').read_bytes()
assert manifest.read_bytes() == original
old = json.loads(original)
key = 'src/catalog.rs'
sha = lambda data: hashlib.sha256(data).hexdigest()
old_digest = sha((root / 'original/catalog.rs').read_bytes())
new_digest = sha((pkg / key).read_bytes())
assert old['files'][key] == old_digest and old_digest != new_digest
assert old['package'] is None  # Git source; preserve the lock and package field.
for name, digest in old['files'].items():
    assert sha((pkg / name).read_bytes()) == (new_digest if name == key else digest), name
assert original.count(old_digest.encode()) == 1
updated = original.replace(old_digest.encode(), new_digest.encode(), 1)
new = json.loads(updated)
old['files'][key] = new_digest
assert old == new
manifest.write_bytes(updated)
print(f'{key} original={old_digest} changed={new_digest}')
print(f'checksum manifest original={sha(original)} local={sha(updated)}')
print('All typst-pdf manifest entries verified; one file digest refreshed; package=null retained.')
