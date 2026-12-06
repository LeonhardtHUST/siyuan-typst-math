import collections
import csv
import json
import os
from pathlib import Path
import re
import shlex

from layout import roots, run, old, reviewed, installed, bindgen, opt, node, wasm, host, name, maps, src
from source_receipt import repo, digest, note, inner_root
from preflight import inventory


BASE = f'/source/{inner_root}/vendor/'.encode()
XBEAM = BASE + b'crossbeam-epoch-0.9.18/src/internal.rs'
HISTORY = reviewed/'artifact'/f'{name}.wasm'
RAW_SCHEMA = dict(schema_version='0.2.100',version='0.2.100')
OLD_SCHEMA = dict(schema_version='0.2.100',version='0.2.100 (7082c6cbb)')


def uleb(b, p):
    n = 0
    for shift in range(0,35,7):
        x = b[p]; p += 1
        n |= (x & 127) << shift
        if x < 128:
            return n,p
    raise ValueError('invalid u32 length')


def sections(b):
    assert b[:8] == b'\x00asm\x01\x00\x00\x00'
    p = 8
    while p < len(b):
        kind = b[p]
        size,p = uleb(b,p+1)
        end = p+size
        assert end <= len(b)
        if kind == 0:
            n,p = uleb(b,p)
            assert p+n <= end
            yield kind,b[p:p+n],b[p+n:end],p+n
        else:
            yield kind,b'',b[p:end],p
        p = end


def metadata(payload):
    p = 0
    while p < len(payload):
        n = int.from_bytes(payload[p:p+4],'little')
        assert p+4+n <= len(payload) and n
        p += 4
        item = json.loads(payload[p:p+n]); p += n
        assert isinstance(item,dict)
        n = int.from_bytes(payload[p:p+4],'little')
        assert p+4+n <= len(payload) and n
        body = payload[p+4:p+4+n]
        p += 4+n
        yield item,body
    assert p == len(payload)


def do_scan(path, stage, historical=False):
    b = path.read_bytes()
    prefix = str(reviewed).encode() if historical else b'/__e502_engine_v1'
    prospective = [*roots, run, repo, old, reviewed, installed, bindgen, bindgen.parent, opt, opt.parent, node, node.parent,
                   Path('/root'),Path('/tmp'),Path('/var/tmp'),Path('/home'),Path('/mnt/d'),Path('/usr/lib/gcc'),Path('/usr/bin')]
    violations = {str(p): b.count(os.fsencode(p)+b'/') for p in dict.fromkeys(prospective)}
    control = {token.decode(): b.count(token) for token in (prefix+XBEAM, b'/rustc/6b00bc388', b'/rust/deps/',
               b'/__e502_rust_1_88_0/', b'package.json', b'package_json',b'WBG_VERSION',b'7082c6cbb',b'schema_version')}
    for tool in (str(installed),str(bindgen),str(opt),str(node)):
        violations[f'exact-tool:{tool}'] = b.count(tool.encode())
    f = (run/'scans.jsonl')
    def receipt(**kw):
        with f.open('a') as report:
            print(json.dumps(dict(stage=stage,path=str(path),sha256=digest(path),bytes=len(b),control=control,physical_hits=violations,**kw)),file=report)
    custom = []
    crossing = []
    if path.suffix == '.wasm':
        for kind, key, payload, offset in sections(b):
            if kind == 11:
                for m in re.finditer(re.escape(prefix+BASE)+rb'crossbeam-[A-Za-z0-9._/+-]+\.rs',payload):
                    crossing.append([m.start()+offset,m.group().decode()])
            if key == b'__wasm_bindgen_unstable':
                custom += list(metadata(payload))
    schemas = collections.Counter(tuple(item.items()) for item,_ in custom)
    meta_paths = [m.group().decode() for _,body in custom for m in re.finditer(rb'[A-Za-z0-9_./+:-]{0,300}package\.json|package_json',body)]
    receipt(crossbeam_data_segment_hits=crossing,schemas=[(dict(s),count) for s,count in schemas.items()],bindgen_metadata_package_paths=meta_paths)
    if stage == 'raw':
        assert crossing and control[(prefix+XBEAM).decode()] > 0, ('missing actual Crossbeam data segment path',path)
        assert any(control[t] > 0 for t in ('/rustc/6b00bc388','/rust/deps/','/__e502_rust_1_88_0/'))
        assert len(schemas) == 1 and len(custom) == control['schema_version'] > 0, (path, len(custom), schemas)
        schema = dict(next(iter(schemas)))
        if historical:
            assert schema['schema_version'] == '0.2.100' and '7082c6cbb' in schema['version'] and violations[str(reviewed)] > 0, schema
            return len(custom)
        assert schema == RAW_SCHEMA and not meta_paths, (schema,meta_paths)
    blocking = {k:v for k,v in violations.items() if v}
    blocking.update({k:control[k] for k in ('package.json','package_json','WBG_VERSION','7082c6cbb') if control[k]})
    assert not blocking, (path,blocking)
    if stage != 'raw':
        assert not custom, (path,'unexpected residual bindgen metadata')
    note('PASS unchanged-byte scan:', stage, path, 'canonical Crossbeam paths',len(crossing),'bindgen records',len(custom))
    return len(custom)


def read_jsonl(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def audit_cargo(root):
    r = root/'receipts'
    assert not (r/'rustc-holds.jsonl').exists()
    actions = read_jsonl(r/'rustc-argv.jsonl')
    compiler = str(root/'bin/rustc-wrapper')
    verbose = collections.Counter()
    builds = []
    for line in (r/'cargo-vv.log').read_text(errors='replace').splitlines():
        if line.strip().startswith('Running `') and line.endswith('`'):
            content = line[line.index('`')+1:-1]
            if f'{compiler} {root}/bin/rustc ' in content:
                after = shlex.split(content.split(f'{compiler} ',1)[1])
                verbose[tuple(after)] += 1
            if 'CARGO_MANIFEST_DIR=' in content and '/build/wasm-bindgen-shared-' in content and '/build-script-build' in content and '--crate-name' not in content:
                builds.append(content)
    got = collections.Counter()
    route_counts = collections.Counter()
    for action in actions:
        kind = action['kind']; route_counts[kind,action['invocation']] += 1
        target = action['explicit_target']
        actual = action['argv']
        assert actual[0] == str(installed/'bin/rustc')
        incoming = action['incoming'][1:] if action['invocation'] == 'wrapper' else action['incoming']
        add = maps(root) if kind == 'cargo-host-compile' or (kind == 'feature-probe' and target == host) else []
        assert actual[1:] == incoming + add, action
        if kind in ('cargo-wasm-compile','cargo-host-compile','feature-probe'):
            assert [x for x in actual if x.startswith('--remap-path-prefix')] == maps(root)
        if kind.startswith('cargo-') and kind.endswith('-compile'):
            got[tuple(action['incoming'])] += 1
    assert got == verbose, {'not_verbose':len(got-verbose),'not_actual':len(verbose-got)}
    assert all(route_counts[k,'wrapper'] > 0 for k in ('cargo-host-compile','cargo-wasm-compile','cargo-target-information-query'))
    assert route_counts['version-query','direct-RUSTC'] > 0
    wbgdir = root/'source'/inner_root/'vendor/wasm-bindgen-shared-0.2.100'
    assert len(builds) == 1 and f'CARGO_MANIFEST_DIR={wbgdir} ' in builds[0], builds
    fields = collections.Counter()
    probes = read_jsonl(r/'rustc-probes.jsonl')
    for probe in probes:
        assert probe['exit'] == probe['expected_exit']
        fields[probe['probe'],probe['source_sha256'],probe['explicit_target'],probe['exit']] += 1
    expected = {
        'proc-macro2-1.0.101:src/probe/proc_macro_span.rs':1,
        'proc-macro2-1.0.101:src/probe/proc_macro_span_location.rs':1,
        'proc-macro2-1.0.101:src/probe/proc_macro_span_file.rs':1,
        'anyhow-1.0.99:src/nightly.rs':1,
        'thiserror-1.0.69:build/probe.rs':1,
        'thiserror-2.0.16:build/probe.rs':1,
        'num-traits-0.2.19:autocfg-std':1,
        'num-traits-0.2.19:autocfg-total-cmp':1,
        'lock_api-0.4.13:autocfg-std':1,
    }
    keys = collections.Counter(p['probe'] for p in probes)
    assert keys == expected, (keys,expected)
    wbgtarget = 'wasm-bindgen-shared'
    selected = ('proc-macro2','anyhow','thiserror','num-traits','lock_api',wbgtarget)
    def receipts(target):
        collected = collections.Counter()
        for path in sorted(target.glob('**/release/build/*/output')):
            package = path.parent.name.rsplit('-',1)[0]
            if package not in selected:
                continue
            data = path.read_bytes()
            if package == wbgtarget and target == reviewed/'target':
                data = b''.join(l for l in data.splitlines(keepends=True) if not l.startswith(b'cargo:rustc-env=WBG_VERSION='))
            if package == wbgtarget:
                assert data == b'cargo:rustc-env=SCHEMA_FILE_HASH=6242250402756688161\n', (path,data)
            collected[package,data] += 1
        return collected
    cur = receipts(root/'target')
    old_receipts = receipts(reviewed/'target')
    assert cur == old_receipts, (cur-old_receipts,old_receipts-cur)
    before = (r/'source-before-build.jsonl').read_bytes()
    inventory(root,'source-after-build',root/'source')
    assert before == (r/'source-after-build.jsonl').read_bytes()
    with (r/'rustc-audit.json').open('x') as f:
        json.dump({'verbose_compiles_exact':sum(got.values()),'routes':[[*k,n] for k,n in sorted(route_counts.items())],
                   'schema_file_hash':6242250402756688161,'probe_signatures':[[*k,n] for k,n in sorted(fields.items())],
                   'build_script_outputs_matched_task67':sum(cur.values()), 'wasm_bindgen_running':builds[0]},f,indent=2)
    note('PASS Cargo -vv/actual argv, verified feature probe decisions, schema hash and immutable source',root,dict(route_counts))
    return fields


def compare(stage, rel):
    a,b = (r/'artifact'/rel for r in roots)
    x,y = a.read_bytes(),b.read_bytes()
    h1,h2 = digest(a),digest(b)
    delta = next(((i,f'{u:02x}',f'{v:02x}') for i,(u,v) in enumerate(zip(x,y)) if u != v),None) if x!=y else None
    if x != y and delta is None:
        n = min(len(x),len(y)); delta = (n,x[n:n+1].hex() or 'EOF',y[n:n+1].hex() or 'EOF')
    f = run/'comparison.tsv'
    with f.open('a',newline='') as report:
        w = csv.writer(report,delimiter='\t',lineterminator='\n')
        if report.tell() == 0:
            w.writerow(['stage','slot','status','a_bytes','b_bytes','a_sha256','b_sha256','first_offset_0_based','a_hex','b_hex'])
        w.writerow([stage,rel,'DIFFERENT' if delta else 'EQUAL',len(x),len(y),h1,h2,*(delta or ('','',''))])
    note('BYTE COMPARISON',stage,rel,'MATCH' if delta is None else delta,h1,h2)
    assert delta is None,(stage,rel,delta)
