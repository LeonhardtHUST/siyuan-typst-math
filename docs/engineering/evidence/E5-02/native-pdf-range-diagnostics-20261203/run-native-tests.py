"""Synthetic-only pinned native checks; writes fresh PDFs and per-case receipts."""
import json
import os
from pathlib import Path
import re
import shlex
import subprocess

s = Path(__file__).resolve().parent
outdir = s/'outputs'
binary = s/'target/debug/examples/e502_parity_probe'
font = s/'vendor/typst-dev-assets-0.13.0/files/fonts/NotoSerifCJKsc-Regular.otf'
env = {**os.environ, 'HOME': str(s/'home'), 'XDG_CACHE_HOME': str(s/'home'),
       'TMPDIR': str(s/'temp'), 'XDG_CONFIG_HOME': str(s/'home'),
       'XDG_DATA_HOME': str(s/'home'), 'TZ': 'UTC-14', 'RAYON_NUM_THREADS': '2'}

receipts = {}

def case(name, mode, first='-', last='-', *, date='preset', warn=False, embed=False,
         compiles=1, error=None):
    out = outdir/f'{name}.pdf'
    cmd = [str(binary), str(s/'fixtures'), str(font), 'yes' if embed else 'no',
           mode, str(first), str(last), date, 'yes' if warn else 'no', str(out)]
    print('$', shlex.join(cmd), flush=True)
    assert not out.exists(), name
    run = subprocess.run(cmd, capture_output=True, text=True, env=env)
    print(run.stdout + run.stderr, end='')
    print(f'exit={run.returncode} file_exists={out.exists()}', flush=True)
    assert run.returncode == (2 if error else 0), name
    assert run.stderr.count('compile_calls=1') == compiles, name
    assert ('layout_pages=3' in run.stderr) == bool(compiles), name
    assert out.exists() == (not error), name
    if error:
        assert error in run.stderr, name
    else:
        assert out.read_bytes().startswith(b'%PDF-1.'), name
        assert f'warning_count={int(warn)}' in run.stderr, name
    match = re.search(r'utc_window=(\d+)\.\.(\d+) injected_clock_calls=(\d+)', run.stderr)
    receipts[name] = dict(exit=run.returncode, compile_calls=compiles, expected_warning=warn,
                          utc_window=[int(i) for i in match.groups()[:2]] if match else None,
                          injected_clock_calls=int(match[3]) if match else 0, pdf=out.exists())

for date in ('auto', 'preset', 'none'):
    case(f'{date}-full-fixed', 'full-fixed', date=date)
    case(f'{date}-range-2-3', 'range', 2, 3, date=date)
    case(f'{date}-range-1-3', 'range', 1, 3, date=date)
    assert ((outdir/f'{date}-full-fixed.pdf').read_bytes()
            == (outdir/f'{date}-range-1-3.pdf').read_bytes()), date

case('auto-full-now', 'full', date='auto')
case('auto-range-now', 'range-now', 2, 3, date='auto')
case('auto-writer-no-timestamp', 'writer-control', date='auto')
case('preset-full', 'full')
case('preset-writer-control', 'writer-control')
assert ((outdir/'preset-full.pdf').read_bytes() == (outdir/'preset-writer-control.pdf').read_bytes()
        == (outdir/'preset-full-fixed.pdf').read_bytes())
case('preset-range-3-3', 'range', 3, 3)
case('warning-range-2-3', 'range', 2, 3, warn=True)
assert ((outdir/'warning-range-2-3.pdf').read_bytes() == (outdir/'preset-range-2-3.pdf').read_bytes())
case('preset-full-embedded', 'full', embed=True)
case('guard-embed-subset', 'range', 2, 3, embed=True, error='does not support embedded files')
case('guard-embed-all', 'range', 1, 3, embed=True, error='does not support embedded files')
for name, first, last, message in [
    ('zero-first', '0', '3', 'first must be'),
    ('zero-last', '2', '0', 'last must be'),
    ('negative', '-1', '3', 'first must be'),
    ('fraction', '1.5', '3', 'first must be'),
    ('nan', 'NaN', '3', 'first must be'),
    ('infinite', '2', 'inf', 'last must be'),
    ('overflow', '2', '4294967296', 'last must be'),
    ('reversed', '3', '2', 'first must not exceed last'),
]:
    case(name, 'range', first, last, compiles=0, error=message)
for first, last in [('2', '4'), ('4', '4')]:
    case(f'out-of-bounds-{first}-{last}', 'range', first, last,
         error='last page exceeds the document page count')

with (s/'native-receipts.json').open('x') as f:
    json.dump(receipts, f, indent=2)
print(f'{len(receipts)} cases passed, {sum(v["pdf"] for v in receipts.values())} PDFs, exit=0')
