from pathlib import Path
import hashlib, json, tarfile, tomllib

scratch = Path(__file__).resolve().parent
repo = scratch.parent.parent
r = scratch.parent / 'e502-wasm-range-resume'
root = 'typst.ts-6b489ea8-corresponding-source'
staged = r / 'archives/source' / root
native = repo / 'docs/engineering/evidence/E5-02/native-pdf-range-diagnostics-20261203'

def sha(f):
    return hashlib.file_digest(f,'sha256').hexdigest()
def digest(p):
    with p.open('rb') as f: return sha(f)
def index(name):
    return {l[65:]:l[:64] for l in (r / f'source-{name}.sha256').read_text().splitlines()}
before, after = index('before'), index('after')
changes = {'packages/compiler/src/lib.rs','crates/reflexo-typst/Cargo.toml','crates/reflexo-typst/src/lib.rs','crates/reflexo-typst/src/pdf_range.rs'}
assert set(before) <= set(after) and {p for p in after if before.get(p)!=after[p]} == changes
assert {str(p.relative_to(staged/'src/typst.ts')) for p in (staged/'src/typst.ts').rglob('*') if p.is_file()} == set(after)
for p in ['packages/compiler/src/lib.rs','crates/reflexo-typst/src/pdf_range.rs']:
    assert digest(native/'src'/p)==after[p]
lock = (staged/'src/typst.ts/Cargo.lock').read_bytes()
assert hashlib.sha256(lock).hexdigest() == before['Cargo.lock'] == after['Cargo.lock']
assert lock.replace(b'\r\n',b'\n') == (native/'src/Cargo.lock').read_bytes()
commits = json.loads((staged/'MANIFEST/SOURCE-COMMITS.json').read_text())
assert [x['commit'] for x in commits['sources']] == ['6b489ea8c8f11e7cceb61386365a5c9d3b4cd699','f238f4e52ae25b195868dc64b344b95b85a63a41']
archive = repo/'tmp/e602-corresponding-source'/f'{root}.tar.gz'
pre = {}
writer = staged/'vendor/typst-pdf-0.13.1'
old_catalog = f'{root}/vendor/typst-pdf-0.13.1/src/catalog.rs'
old_manifest = f'{root}/vendor/typst-pdf-0.13.1/.cargo-checksum.json'
prefix = f'{root}/src/typst.ts/'
with tarfile.open(archive,'r|gz') as t:
    for m in t:
        if not m.isfile(): continue
        if m.name.startswith(prefix):
            key = m.name.removeprefix(prefix)
            assert key not in pre
            pre[key] = sha(t.extractfile(m))
        elif m.name == old_catalog:
            old = sha(t.extractfile(m))
        elif m.name == old_manifest:
            raw = t.extractfile(m).read()
        elif m.name == f'{root}/MANIFEST/SOURCE-COMMITS.json':
            assert json.load(t.extractfile(m)) == commits
assert pre == before
new = digest(writer/'src/catalog.rs')
assert old == 'b53f2e0b27a8f94cc2bd9701c6a87a1f38ea329ffac1de5436bd5b85e54e03f7'
assert new == '25c6342912f4e9db08c53daac20b9f67d1e58f15a0e401b9bd880a639bd99b8f'
assert raw.count(old.encode()) == 1
assert (writer/'.cargo-checksum.json').read_bytes() == raw.replace(old.encode(),new.encode(),1)
count = packages = 0
for man in (staged/'vendor').glob('*/.cargo-checksum.json'):
    packages += 1
    for p,h in json.loads(man.read_text())['files'].items():
        assert digest(man.parent/p)==h, (man,p)
        count += 1
assert (packages,count) == (582,25184)
rust = repo/'tmp/e502-rust188-official-20261203'
channel = rust/'channel-rust-1.88.0.toml'
assert digest(channel)==(rust/'channel-rust-1.88.0.toml.sha256').read_text().split()[0]
pkg = tomllib.loads(channel.read_text())['pkg']
for component,target in [('rustc','x86_64-unknown-linux-gnu'),('cargo','x86_64-unknown-linux-gnu'),('rust-std','x86_64-unknown-linux-gnu'),('rust-std','wasm32-unknown-unknown')]:
    assert digest(rust/f'{component}-1.88.0-{target}.tar.xz')==pkg[component]['target'][target]['xz_hash']
for tool,member,local in [('wasm-bindgen-0.2.100-x86_64-unknown-linux-musl','wasm-bindgen-0.2.100-x86_64-unknown-linux-musl/wasm-bindgen','wasm-bindgen'),('binaryen-version_123-x86_64-linux','binaryen-version_123/bin/wasm-opt','wasm-opt')]:
    with tarfile.open(repo/'tmp/e502-wasm-glue-tools-20261203'/f'{tool}.tar.gz','r:gz') as t:
        assert sha(t.extractfile(member)) == digest(r/'archives'/tool/member),local
print(json.dumps(dict(pre=len(pre),post=len(after),changes=sorted(changes),commits=commits['sources'],vendorPackages=packages,vendorFiles=count,lock=after['Cargo.lock'],writer=new,rustChannelMatch=True,glueToolMemberMatch=True)))
