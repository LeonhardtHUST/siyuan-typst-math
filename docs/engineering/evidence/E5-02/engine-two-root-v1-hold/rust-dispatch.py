#!/usr/bin/python3 -B
"""Strict argv router for this one reviewed Cargo graph (not a generic rustc wrapper)."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys

called = Path(__file__)
root = called.parent.parent
run = root.parent
rust = run.parent/'e502-wasm-range-resume/installed'
real = str(rust/'bin/rustc')
wasm, host = 'wasm32-unknown-unknown', 'x86_64-unknown-linux-gnu'
M = [f'--remap-path-prefix={root}=/__e502_engine_v1',f'--remap-path-prefix={rust}=/__e502_rust_1_88_0']
args = sys.argv[1:]
route = 'wrapper' if called.name == 'rustc-wrapper' else 'direct-RUSTC'
cwd = Path.cwd()
manifest = os.getenv('CARGO_MANIFEST_DIR')
record = dict(invocation=route, cwd=str(cwd), manifest=manifest, incoming=sys.argv[1:])

QUERY_ARGS = ['-','--crate-name','___','--print=file-names','--crate-type','bin','--crate-type','rlib','--crate-type','dylib',
              '--crate-type','cdylib','--crate-type','staticlib','--crate-type','proc-macro','--print=sysroot',
              '--print=split-debuginfo','--print=crate-name','--print=cfg','-Wwarnings']
WASM_QUERY_STDOUT_SHA256 = '6034a9cd5635262be0fc2bc29dbf664ab19dc89278389d8c002819a2255ea108'
WASM_QUERY_WARNINGS = (
    b'warning: dropping unsupported crate type `dylib` for target `wasm32-unknown-unknown`\n\n'
    b'warning: dropping unsupported crate type `proc-macro` for target `wasm32-unknown-unknown`\n\n'
    b'warning: 2 warnings emitted\n\n'
)


def validate_query_result(kind, target, forwarded, result):
    expected_argv = QUERY_ARGS[:4] + M + ['--target',wasm] + QUERY_ARGS[4:]
    exact_wasm_query = (kind == 'cargo-target-information-query' and target == wasm and forwarded == expected_argv)
    assert result.returncode == 0, (result.returncode,result.stderr)
    if exact_wasm_query:
        assert hashlib.sha256(result.stdout).hexdigest() == WASM_QUERY_STDOUT_SHA256, 'changed WASM target-information stdout'
        assert result.stderr in (b'',WASM_QUERY_WARNINGS), result.stderr
    else:
        assert not result.stderr, result.stderr


def log(which, data):
    payload = (json.dumps(data,ensure_ascii=True,separators=(',',':')) + '\n').encode()
    fd = os.open(root/'receipts'/which, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_CLOEXEC,0o600)
    assert os.write(fd,payload) == len(payload)
    os.close(fd)


def one(flag):
    hits = [args[i+1] if a == flag else a.split('=', 1)[1] for i,a in enumerate(args)
            if a == flag or a.startswith(flag+'=')]
    assert len(hits) <= 1, (flag,hits)
    return hits[0] if hits else None


def main():
    assert called in (root/'bin/rustc',root/'bin/rustc-wrapper') and called.resolve(strict=True) == called
    assert os.environ['RUSTC'] == str(root/'bin/rustc') and not os.getenv('RUSTC_WORKSPACE_WRAPPER')
    assert all(x not in os.environ for x in ('RUSTFLAGS','RUSTC_BOOTSTRAP','RUSTC_STAGE','WBG_VERSION','GIT_DIR','GIT_WORK_TREE'))
    if route == 'wrapper':
        assert args.pop(0) == os.environ['RUSTC']
    assert all(not a.startswith('@') for a in args)
    mapping = [a for a in args if a.startswith('--remap-path-prefix')]
    target = one('--target')
    assert target in (None,host,wasm), target
    emit = one('--emit')
    kind, expected, expected_diag, source = None, None, None, None
    if args in (['-vV'],['-V'],['--version'],['--version','--verbose'],['--verbose','--version']):
        kind = 'version-query'
    elif '--print=file-names' in args and not emit and route == 'wrapper' and cwd == Path('/'):
        kind = 'cargo-target-information-query'
        skip = set(M)
        if target:
            skip.update(('--target',target))
        assert [x for x in args if x not in skip] == QUERY_ARGS, args
        assert mapping == (M if target == wasm else []), mapping
    elif emit and '--error-format=json' in args and one('--crate-name') and '--crate-type' in args and route == 'wrapper': 
        kind = 'cargo-wasm-compile' if target == wasm else 'cargo-host-compile'
        assert target in (None,wasm) and one('--out-dir') and Path(one('--out-dir')).is_relative_to(root/'target')
        assert not any(a.startswith('--print') for a in args)
    elif emit and target in (host,wasm):
        assert manifest == str(cwd) and cwd.is_relative_to(root/'source') and cwd.parent.name == 'vendor'
        assert not any(a.startswith('--print') for a in args)
        assert Path(os.environ['OUT_DIR']).is_relative_to(root/'target')
        assert target == os.environ['TARGET']
        owner = cwd.name
        crate = one('--crate-name')
        out = Path(one('--out-dir'))
        if owner == 'proc-macro2-1.0.101':
            assert target == host and emit == 'dep-info,metadata' and '--cfg=procmacro2_build_probe' in args and crate == 'proc_macro2'
            key, = [a for a in args if re.fullmatch(r'src/probe/proc_macro_span(_file|_location)?\.rs',a)]
            expected = 1 if key == 'src/probe/proc_macro_span.rs' else 0
            expected_diag = b'E0554'
        elif owner in ('thiserror-1.0.69','thiserror-2.0.16','anyhow-1.0.99'):
            assert target == wasm and emit == 'dep-info,metadata' and crate == owner.split('-',1)[0]
            key = 'src/nightly.rs' if crate == 'anyhow' else 'build/probe.rs'
            assert key in args
            expected, expected_diag = 1, b'E0554'
        elif owner in ('num-traits-0.2.19','lock_api-0.4.13'):
            assert target == wasm and emit == 'llvm-ir' and re.fullmatch(r'autocfg_[0-9a-f]{16}_[0-9]+',crate)
            assert args[-1] == '-'
            source = sys.stdin.buffer.read(65537)
            assert source == b'' or (owner == 'num-traits-0.2.19' and source == b'pub fn probe() { let _ = 1f64.total_cmp(&2f64); }'), source
            key = 'autocfg-std' if not source else 'autocfg-total-cmp'
            expected = 0
        else:
            raise ValueError(f'unreviewed feature probe from {owner}')
        assert out == Path(os.environ['OUT_DIR']) / ('probe' if source is None else '')
        source_content = source if source is not None else (cwd/key).read_bytes()
        kind = 'feature-probe'
        record.update(probe=f'{owner}:{key}',source_sha256=hashlib.sha256(source_content).hexdigest(),expected_exit=expected,
                      stdin=None if source is None else base64.b64encode(source).decode())
    else:
        raise ValueError('unclassified rustc invocation')
    if kind in ('version-query','cargo-target-information-query'):
        if kind == 'version-query':
            assert not mapping
        forwarded = args
    elif target == wasm:
        assert mapping == M, mapping
        forwarded = args
    else:
        assert not mapping, mapping
        forwarded = args + M
    record.update(kind=kind, explicit_target=target, argv=[real,*forwarded])
    log('rustc-argv.jsonl',record)
    if kind in ('cargo-wasm-compile','cargo-host-compile'):
        os.execv(real,[real,*forwarded])
    if kind == 'feature-probe':
        p = subprocess.run([real,*forwarded],input=source,stderr=subprocess.PIPE)
        log('rustc-probes.jsonl',{**record,'exit':p.returncode,'stderr':p.stderr.decode(errors='backslashreplace')})
        if p.stderr:
            sys.stderr.buffer.write(p.stderr)
            sys.stderr.buffer.flush()
        assert p.returncode == expected and (expected == 0 or expected_diag in p.stderr), (p.returncode,p.stderr)
        return expected
    p = subprocess.run([real,*forwarded],capture_output=True)
    log('rustc-queries.jsonl', {**record,'exit':p.returncode,'stdout':p.stdout.decode(errors='backslashreplace'),
                              'stderr':p.stderr.decode(errors='backslashreplace')})
    validate_query_result(kind,target,forwarded,p)
    if kind == 'version-query':
        assert p.stdout.splitlines()[0] == b'rustc 1.88.0 (6b00bc388 2025-06-23)'
    sys.stdout.buffer.write(p.stdout)
    sys.stderr.buffer.write(p.stderr)
    return 0


if __name__ == '__main__':
    try:
        status = main()
    except Exception as e:
        log('rustc-holds.jsonl',{**record, 'hold':repr(e)})
        if os.environ.get('E502_ABORT_GROUP') == '1':
            os.killpg(os.getpgrp(), signal.SIGTERM)
        raise
    sys.exit(status)
