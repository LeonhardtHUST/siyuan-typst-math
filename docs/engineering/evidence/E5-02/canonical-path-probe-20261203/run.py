#!/usr/bin/python3
"""Create and build a path-only fixture twice per mode, under a fresh run name."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tarfile
import tomllib

BASE = Path(__file__).resolve().parent
REPO = BASE.parent.parent
assert BASE == REPO / 'tmp/e502-canonical-path-probe'
S = REPO / 'tmp/e502-wasm-range-resume/installed'
A = REPO / 'tmp/e502-rust188-official-20261203'
CARGO, RUSTC = S / 'bin/cargo', S / 'bin/rustc'
HOST, TARGET = 'x86_64-unknown-linux-gnu', 'wasm32-unknown-unknown'
MAP = '/__e502_path_probe'
# Cargo walks process-CWD ancestors even with --config + a fresh CARGO_HOME.
# Use a neutral process CWD (no writes there) and an absolute --manifest-path.
CARGO_CWD = Path('/')
MODES = ('raw', 'target-only', 'both-literal', 'both-explicit')
ROOTS = ('a', 'second-real-root-deliberately-much-longer')
TOOL_RECEIPT = REPO / 'docs/engineering/evidence/E5-02/independent-rebuild-20261203/tools.log'
OFFICIAL_RECEIPT = REPO / 'docs/engineering/evidence/E5-02/wasm-rust188-tools-20261203/provenance.json'

SOURCE = {
    'Cargo.toml': '''[workspace]
members = ["probe", "prov-macro"]
resolver = "2"

[profile.release]
debug = 0
incremental = false
strip = "none"
''',
    'Cargo.lock': '''# Dependency-free except for a member of this workspace.
version = 4

[[package]]
name = "probe"
version = "0.1.0"
dependencies = ["prov-macro"]

[[package]]
name = "prov-macro"
version = "0.1.0"
''',
    'probe/Cargo.toml': '''[package]
name = "probe"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
prov-macro = { path = "../prov-macro" }
''',
    'probe/build.rs': '''use std::{env, fs, path::PathBuf};
include!(concat!(env!("CARGO_MANIFEST_DIR"), "/host-origin.rs"));

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=host-origin.rs");
    println!("cargo:rerun-if-env-changed=PROBE_VIRTUAL_ROOT");
    let physical_manifest = env::var("CARGO_MANIFEST_DIR").unwrap();
    assert_eq!(physical_manifest, format!("{}/probe", env::var("PROBE_INPUT_ROOT").unwrap()));
    let manifest = match env::var_os("PROBE_VIRTUAL_ROOT") {
        None => physical_manifest, // intentional control, arbitrary generated content
        Some(root) => format!("{}/probe", root.into_string().unwrap()), // explicit protocol
    };
    let generated = format!("BUILD_ENV={manifest}");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("provenance.txt"), format!("{HOST_BUILD_FILE}\\n{generated}\\n")).unwrap();
    println!("cargo:rustc-env=BUILD_ENV={generated}");
    println!("cargo:rustc-env=BUILD_SOURCE={HOST_BUILD_FILE}");
}
''',
    'probe/host-origin.rs': '''const HOST_BUILD_FILE: &str = concat!("HOST_BUILD_FILE=", file!());
''',
    'probe/src/lib.rs': '''include!(concat!(env!("CARGO_MANIFEST_DIR"), "/src/target-origin.rs"));
include!(concat!(env!("CARGO_MANIFEST_DIR"), "/src/panic-site.rs"));

static PATHS: [&str; 4] = [TARGET_FILE, env!("BUILD_SOURCE"), prov_macro::host_source!(), env!("BUILD_ENV")];

#[no_mangle]
pub extern "C" fn path_ptr(index: usize) -> *const u8 {
    PATHS.get(index).copied().unwrap_or("").as_ptr()
}

#[no_mangle]
pub extern "C" fn path_len(index: usize) -> usize {
    PATHS.get(index).copied().unwrap_or("").len()
}
''',
    'probe/src/target-origin.rs': '''const TARGET_FILE: &str = concat!("TARGET_FILE=", file!());
''',
    'probe/src/panic-site.rs': '''#[no_mangle]
pub extern "C" fn trigger_panic() {
    panic!("TASK69_PANIC_SITE");
}
''',
    'prov-macro/Cargo.toml': '''[package]
name = "prov-macro"
version = "0.1.0"
edition = "2021"

[lib]
proc-macro = true
''',
    'prov-macro/src/lib.rs': '''extern crate proc_macro;
use proc_macro::TokenStream;
include!(concat!(env!("CARGO_MANIFEST_DIR"), "/src/macro-origin.rs"));

#[proc_macro]
pub fn host_source(_: TokenStream) -> TokenStream {
    format!("{:?}", HOST_MACRO_FILE).parse().unwrap()
}
''',
    'prov-macro/src/macro-origin.rs': '''const HOST_MACRO_FILE: &str = concat!("HOST_MACRO_FILE=", file!());
''',
    'probe/src/diagnostic.rs': '''pub fn target_diagnostic() {
    let _: u8 = "TASK69_DIAGNOSTIC_CONTROL";
}
''',
}


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def log_command(cmd, cwd, env, log):
    with log.open('wb') as f:
        f.write(('cwd: ' + str(cwd) + '\n' + shlex.join(cmd) + '\n').encode())
        f.flush()
        done = subprocess.run(cmd, cwd=cwd, env=env, stdout=f, stderr=subprocess.STDOUT)
        f.write(f'\nEXIT {done.returncode}\n'.encode())
    return done.returncode


def clean_env(run):
    run.mkdir(parents=True)
    dirs = {'HOME': 'home', 'CARGO_HOME': 'cargo-home', 'CARGO_TARGET_DIR': 'target',
            'TMPDIR': 'tmp', 'XDG_CACHE_HOME': 'cache', 'XDG_CONFIG_HOME': 'xdg-config', 'XDG_DATA_HOME': 'xdg-data'}
    for dirname in dirs.values():
        (run / dirname).mkdir()
    return {**{k: str(run / v) for k, v in dirs.items()}, 'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8',
            'CARGO_NET_OFFLINE': 'true', 'CARGO_INCREMENTAL': '0', 'RUSTC': str(RUSTC)}


def preflight(run, env):
    with (run / 'preflight.log').open('w', encoding='utf-8') as log:
        def note(*args):
            print(*args, file=log, flush=True)

        for exe in (CARGO, RUSTC):
            hits = [line.split()[5] for line in TOOL_RECEIPT.read_text().splitlines()
                    if line.startswith('PASS installed task-17 binary SHA-256 ') and line.endswith(' ' + str(exe))]
            assert len(hits) == 1 and os.access(exe, os.X_OK) and digest(exe) == hits[0], exe
            note('PASS exact task-17 executable SHA-256', hits[0], exe)
        official = json.loads(OFFICIAL_RECEIPT.read_bytes())
        for name in ('manifest', 'checksum'):
            item = official[name]
            path = A / item['file']
            assert digest(path) == item['sha256'], path
            note('PASS official channel input SHA-256', item['sha256'], path)
        manifest = A / official['manifest']['file']
        assert (A / official['checksum']['file']).read_text().split()[0] == digest(manifest)
        channel = tomllib.loads(manifest.read_text())
        assert channel['date'] == official['manifest_date']
        for triple, expected_count in ((HOST, 35), (TARGET, 28)):
            package = f'rust-std-{triple}'
            archive = next(p for p in official['components'] if p['file'] == f'rust-std-1.88.0-{triple}.tar.xz')
            src = A / archive['file']
            h = digest(src)
            assert len(h) == 64 and h == archive['sha256'] == channel['pkg']['rust-std']['target'][triple]['xz_hash'], src
            assert archive['url'] == channel['pkg']['rust-std']['target'][triple]['xz_url']
            prefix = f'rust-std-1.88.0-{triple}/{package}/'
            total = 0
            with tarfile.open(src, mode='r|xz') as tar:
                for member in tar:
                    if member.name.startswith(prefix + 'lib/') and not member.isdir():
                        rel = Path(member.name.removeprefix(prefix))
                        assert member.isfile() and '..' not in rel.parts and not rel.is_absolute(), member
                        dst = S / rel
                        with tar.extractfile(member) as f:
                            assert hashlib.file_digest(f, 'sha256').hexdigest() == digest(dst), dst
                        total += 1
            assert total == expected_count, (triple, total)
            note('PASS local official std archive SHA-256 and all installed payload bytes', h, triple, total)
        for cmd, want in (
            ([str(CARGO), '-vV'], 'cargo 1.88.0 (873a06493 2025-05-10)'),
            ([str(RUSTC), '-vV'], 'rustc 1.88.0 (6b00bc388 2025-06-23)'),
            ([str(RUSTC), '--print', 'sysroot'], str(S)),
            *[([str(RUSTC), '--print', 'target-libdir', '--target', t], str(S / f'lib/rustlib/{t}/lib')) for t in (HOST, TARGET)],
        ):
            note('COMMAND', shlex.join(cmd))
            result = subprocess.run(cmd, cwd=run, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            note(result.stdout.strip())
            note('EXIT', result.returncode)
            assert result.returncode == 0 and result.stdout.splitlines()[0] == want, (cmd, result.stdout)


def guard_cargo_config(cwd):
    for ancestor in (cwd, *cwd.parents):
        for f in ('config', 'config.toml'):
            p = ancestor / '.cargo' / f
            assert not p.exists() and not p.is_symlink(), f'Ambient Cargo configuration: {p}'


def configure(run, root, env, mode):
    guard_cargo_config(CARGO_CWD)
    assert root.resolve() == root
    env['PROBE_INPUT_ROOT'] = str(root)
    config = '[net]\noffline = true\n[build]\nincremental = false\n'
    if mode != 'raw':
        mapping = f'--remap-path-prefix={root}={MAP}'
        config += f'[target.{TARGET}]\nrustflags = [{json.dumps(mapping)}]\n'
        if mode == 'target-only':
            # Attempt the same stable target config key for the host triple; read back host rustc flags.
            config += f'[target.{HOST}]\nrustflags = [{json.dumps(mapping)}]\n'
        else:
            env.update(RUSTC_WRAPPER=str(BASE / 'rustc-wrapper'), PROBE_MAP_ROOT=MAP,
                       PROBE_WRAPPER_LOG=str(run / 'rustc-wrapper.jsonl'))
    if mode == 'both-explicit':
        env['PROBE_VIRTUAL_ROOT'] = MAP
    (run / 'env.json').write_text(json.dumps(env, indent=2) + '\n')
    (run / 'cargo-config.toml').write_text(config)
    return ['--config', str(run / 'cargo-config.toml'), '--manifest-path', str(root / 'Cargo.toml'), '--locked', '--offline']


def verify_source(roots):
    hashes = []
    for root in roots:
        found = {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
        assert found == SOURCE.keys(), (root, sorted(found ^ SOURCE.keys()))
        for name, text in sorted(SOURCE.items()):
            h = digest(root / name)
            assert h == hashlib.sha256(text.encode()).hexdigest(), (root, name)
            hashes.append(f'{h}  {root.name}/{name}')
    return '\n'.join(hashes) + '\n'


def main():
    assert len(sys.argv) == 2 and re.fullmatch(r'run-[a-z0-9-]+', sys.argv[1]), 'Usage: run.py run-NAME (fresh)'
    run = BASE / sys.argv[1]
    run.mkdir()
    preflight(run, clean_env(run / 'preflight-env'))
    roots = [run / 'sources' / name for name in ROOTS]
    for root in roots:
        for name, text in SOURCE.items():
            p = root / name
            p.parent.mkdir(exist_ok=True, parents=True)
            p.write_text(text)
    assert len(str(roots[0])) != len(str(roots[1]))
    (run / 'inputs.before.sha256').write_text(verify_source(roots))
    statuses = []
    for nightly_flag in ('target-applies-to-host', 'host-config'):
        reject = run / 'stable-feature-tests' / nightly_flag
        env = clean_env(reject)
        opts = configure(reject, roots[0], env, 'raw')
        rc = log_command([str(CARGO), '-Z', nightly_flag, 'metadata', '--no-deps', '--format-version=1', *opts],
                         CARGO_CWD, env, reject / 'cargo.log')
        statuses.append((nightly_flag, '-', 'expected-stable-reject', rc))
    for mode in MODES:
        for root in roots:
            d = run / 'builds' / mode / root.name
            env = clean_env(d)
            opts = configure(d, root, env, mode)
            command = [str(CARGO), 'build', '--package', 'probe', '-vv', '--release', '--target', TARGET, '--jobs', '1', *opts]
            rc = log_command(command, CARGO_CWD, env, d / 'cargo-vv.log')
            statuses.append((mode, root.name, 'cargo', rc))
            if mode in ('raw', 'target-only'):
                cmd = [str(RUSTC), '--crate-name', 'diagnostic_control', '--crate-type', 'lib', '--target', TARGET,
                       '--emit=metadata', '--error-format=json', '-o', str(d / 'diagnostic.rmeta'),
                       str(root / 'probe/src/diagnostic.rs')]
                if mode != 'raw':
                    cmd.append(f'--remap-path-prefix={root}={MAP}')
                (d / 'diagnostic.command.txt').write_text(f'cwd: {root}\n{shlex.join(cmd)}\n')
                with (d / 'diagnostic.stdout').open('wb') as out, (d / 'diagnostic.stderr.jsonl').open('wb') as err:
                    rc = subprocess.run(cmd, cwd=root, env=env, stdout=out, stderr=err).returncode
                statuses.append((mode, root.name, 'expected-E0308-control', rc))
    (run / 'exits.tsv').write_text('mode\troot\tstep\texit\n' + ''.join('\t'.join(map(str, s)) + '\n' for s in statuses))
    (run / 'inputs.after.sha256').write_text(verify_source(roots))
    print(f'Receipts: {run}')
    return 0 if all(rc == (0 if step == 'cargo' else 1 if step == 'expected-E0308-control' else 101)
                    for _, _, step, rc in statuses) else 1


if __name__ == '__main__':
    sys.exit(main())
