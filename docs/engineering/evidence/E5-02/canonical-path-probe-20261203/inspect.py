#!/usr/bin/python3
"""Compare unchanged artifact bytes, scan known paths, and audit rustc argv."""
import hashlib
import json
from pathlib import Path
import shlex
import sys

from run import BASE, HOST, MAP, MODES, ROOTS, RUSTC, S, TARGET

WASM = f'target/{TARGET}/release'
PATTERNS = {
    'host-build-exe': 'target/release/build/probe-*/build-script-build',
    'host-proc-macro': 'target/release/deps/libprov_macro-*.so',
    'generated-file': WASM + '/build/probe-*/out/provenance.txt',
    'cargo-build-script-output': WASM + '/build/probe-*/output',
    'raw-wasm': WASM + '/probe.wasm',
    'cargo-dep-info': WASM + '/probe.d',
    'rustc-target-dep-info': WASM + '/deps/probe.d',
}
FRAGMENTS = {
    'target-file': ('TARGET_FILE=', '/probe/src/target-origin.rs'),
    'panic-site': ('', '/probe/src/panic-site.rs'),
    'host-build-file': ('HOST_BUILD_FILE=', '/probe/host-origin.rs'),
    'host-macro-file': ('HOST_MACRO_FILE=', '/prov-macro/src/macro-origin.rs'),
    'build-env': ('BUILD_ENV=', '/probe'),
}
UNITS = {'build_script_build': 'host', 'prov_macro': 'host', 'probe': 'wasm'}


def pick(root, pattern):
    matches = sorted(root.glob(pattern))
    assert len(matches) == 1 and matches[0].is_file(), (root, pattern, matches)
    return matches[0]


def row(*values):
    return '\t'.join(map(str, values)) + '\n'


def first_diff(a, b):
    n = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), min(len(a), len(b)))
    return n if a != b else '-'


def argv_map(d, mode, root, report):
    vv = (d / 'cargo-vv.log').read_text()
    cargo_commands = [shlex.split(line.split('Running `', 1)[-1].removesuffix('`'))
                      for line in vv.splitlines() if 'Running `' in line and '--crate-name ' in line]
    assert len(cargo_commands) == 3, (d, cargo_commands)
    wrapper_records = []
    if mode.startswith('both-'):
        wrapper_records = [json.loads(line) for line in (d / 'rustc-wrapper.jsonl').read_text().splitlines()]
        assert len([r for r in wrapper_records if r['route'] != 'query']) == len(UNITS)
    units = set()
    expected_flag = f'--remap-path-prefix={root}={MAP}'
    for command in cargo_commands:
        idx = command.index(str(RUSTC))
        cargo_argv = command[idx:]
        crate = cargo_argv[cargo_argv.index('--crate-name') + 1]
        units.add(crate)
        route = UNITS[crate]
        assert (('--target' in cargo_argv) == (route == 'wasm'))
        if route == 'wasm':
            assert cargo_argv[cargo_argv.index('--target') + 1] == TARGET
        cargo_mapped = route == 'wasm' and mode != 'raw'
        cargo_flags = [a for a in cargo_argv if a.startswith('--remap-path-prefix')]
        assert cargo_flags == ([expected_flag] if cargo_mapped else []), (d, crate, cargo_flags)
        actual_argv = cargo_argv
        if wrapper_records:
            assert command[idx - 1] == str(BASE / 'rustc-wrapper')
            match = [r for r in wrapper_records if r['route'] == route and '--crate-name' in r['argv'] and
                     r['argv'][r['argv'].index('--crate-name') + 1] == crate]
            assert len(match) == 1, (d, crate, match)
            actual_argv = match[0]['argv']
            assert actual_argv == (cargo_argv + ([expected_flag] if route == 'host' else [])), (d, crate)
        actual_flags = [a for a in actual_argv if a.startswith('--remap-path-prefix')]
        report.write(row(mode, root.name, crate, route, 'wrapper-exec' if wrapper_records else 'cargo-vv',
                         ' '.join(cargo_flags) or '-', ' '.join(actual_flags) or '-'))
    assert units == UNITS.keys()


def main():
    assert len(sys.argv) == 2
    run = (BASE / sys.argv[1]).resolve()
    assert run.parent == BASE and run.name.startswith('run-')
    roots = [run / 'sources' / name for name in ROOTS]
    assert (run / 'inputs.before.sha256').read_bytes() == (run / 'inputs.after.sha256').read_bytes()
    for flag in ('target-applies-to-host', 'host-config'):
        reject = (run / 'stable-feature-tests' / flag / 'cargo.log').read_text()
        assert 'only accepted on the nightly channel' in reject and 'EXIT 101' in reject, reject
    with (run / 'comparisons.tsv').open('x') as comparisons, (run / 'scans.tsv').open('x') as scans, \
         (run / 'provenance.tsv').open('x') as prov, (run / 'rustc-flags.tsv').open('x') as commands, \
         (run / 'diagnostic-spans.tsv').open('x') as diag:
        comparisons.write(row('mode', 'stage', 'exact', 'A.size', 'B.size', 'A.sha256', 'B.sha256', 'first_diff_0based', 'A.path', 'B.path'))
        scans.write(row('mode', 'stage', 'source-root', 'self-root-count', 'other-root-count', 'self-build-dir-count', 'other-build-dir-count',
                        'scratch-prefix-count', 'virtual-root-count', 'task17-sysroot-count', 'panic-msg-count', 'path'))
        prov.write(row('mode', 'stage', 'source-root', 'fragment', 'physical-count', 'virtual-count'))
        commands.write(row('mode', 'source-root', 'crate', 'route', 'exec-evidence', 'cargo-vv-remap', 'actual-rustc-remap'))
        diag.write(row('mode', 'source-root', 'error-code', 'unmodified-json-primary-file-name'))
        for mode in MODES:
            dirs = [run / 'builds' / mode / root.name for root in roots]
            stages = dict(PATTERNS)
            if mode in ('raw', 'target-only'):
                stages.update({'diagnostic-stderr': 'diagnostic.stderr.jsonl', 'diagnostic-stdout': 'diagnostic.stdout'})
            for d, root in zip(dirs, roots):
                argv_map(d, mode, root, commands)
                if mode in ('raw', 'target-only'):
                    diagnostic = [json.loads(line) for line in (d / 'diagnostic.stderr.jsonl').read_text().splitlines()]
                    coded = [e for e in diagnostic if e.get('code') and e['code']['code'] == 'E0308']
                    assert len(coded) == 1 and coded[0]['level'] == 'error'
                    primary = [span for span in coded[0]['spans'] if span['is_primary']]
                    assert len(primary) == 1 and primary[0]['file_name'].endswith('/probe/src/diagnostic.rs')
                    diag.write(row(mode, root.name, 'E0308', primary[0]['file_name']))
            for stage, pattern in stages.items():
                files = [pick(d, pattern) for d in dirs]
                a, b = contents = [p.read_bytes() for p in files]
                comparisons.write(row(mode, stage, 'equal' if a == b else 'different', len(a), len(b),
                                      hashlib.sha256(a).hexdigest(), hashlib.sha256(b).hexdigest(), first_diff(a, b),
                                      *[p.relative_to(run) for p in files]))
                if stage == 'raw-wasm':
                    assert a.startswith(b'\0asm\x01\0\0\0') and b.startswith(b'\0asm\x01\0\0\0')
                    assert (a == b) == (mode == 'both-explicit'), (mode, stage)
                for i, blob in enumerate(contents):
                    def count(s):
                        return blob.count(str(s).encode())
                    scans.write(row(mode, stage, roots[i].name, count(roots[i]), count(roots[1-i]), count(dirs[i]),
                                    count(dirs[1-i]), count(BASE), count(MAP), count(S), count('TASK69_PANIC_SITE'),
                                    files[i].relative_to(run)))
                    for label, (prefix, suffix) in FRAGMENTS.items():
                        p = count(prefix + str(roots[i]) + suffix)
                        v = count(prefix + MAP + suffix)
                        if p or v or stage == 'raw-wasm':
                            prov.write(row(mode, stage, roots[i].name, label, p, v))
                        if stage == 'raw-wasm':
                            virtual = ((label in ('target-file', 'panic-site') and mode != 'raw') or
                                       (label in ('host-build-file', 'host-macro-file') and mode.startswith('both-')) or
                                       (label == 'build-env' and mode == 'both-explicit'))
                            assert (p > 0, v > 0) == (not virtual, virtual), (mode, roots[i].name, label, p, v)
                    if stage == 'raw-wasm':
                        assert count('TASK69_PANIC_SITE') > 0 and count(roots[1-i]) == 0
                        if mode == 'both-explicit':
                            assert not count(BASE), (mode, files[i], 'leaked scratch path')
    print(f'PASS byte and provenance assertions across all four modes; reports: {run}')


if __name__ == '__main__':
    main()
