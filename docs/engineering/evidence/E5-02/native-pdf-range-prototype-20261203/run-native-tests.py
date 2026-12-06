import os
from pathlib import Path
import shlex
import subprocess
import time

s = Path(__file__).resolve().parent
binary = s/'target/debug/examples/e502_pdf_probe'
font = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
env = {**os.environ, 'HOME': str(s/'home'), 'XDG_CACHE_HOME': str(s/'home'), 'TMPDIR': str(s/'temp')}

# Expected result (exit), number of top-level compile calls, expected error.
cases = [
    ('full', 'no', 'full', '-', '-', 0, 1, None),
    ('range-2-3', 'no', 'range', '2', '3', 0, 1, None),
    ('range-3-3', 'no', 'range', '3', '3', 0, 1, None),
    ('range-1-3', 'no', 'range', '1', '3', 0, 1, None),
    ('full-embedded', 'yes', 'full', '-', '-', 0, 1, None),
    ('unguarded-range-embedded', 'yes', 'unsafe-probe', '-', '-', 0, 1, None),
    ('guarded-range-embedded', 'yes', 'range', '2', '3', 2, 1, 'does not support embedded files'),
    ('guarded-all-embedded', 'yes', 'range', '1', '3', 2, 1, 'does not support embedded files'),
    ('zero-first', 'no', 'range', '0', '3', 2, 0, 'first must be'),
    ('zero-last', 'no', 'range', '2', '0', 2, 0, 'last must be'),
    ('negative', 'no', 'range', '-1', '3', 2, 0, 'first must be'),
    ('fraction', 'no', 'range', '1.5', '3', 2, 0, 'first must be'),
    ('nan', 'no', 'range', 'NaN', '3', 2, 0, 'first must be'),
    ('infinite', 'no', 'range', '2', 'inf', 2, 0, 'last must be'),
    ('overflow', 'no', 'range', '2', '4294967296', 2, 0, 'last must be'),
    ('reversed', 'no', 'range', '3', '2', 2, 0, 'first must not exceed last'),
    ('out-of-bounds', 'no', 'range', '2', '4', 2, 1, 'last page exceeds the document page count'),
    ('out-of-bounds-single', 'no', 'range', '4', '4', 2, 1, 'last page exceeds the document page count'),
]
for name, embed, mode, first, last, exit_code, compiles, error in cases:
    out = s/'outputs'/f'{name}.pdf'
    cmd = [str(binary), str(s/'fixtures'), font, embed, mode, first, last, str(out)]
    print('$', shlex.join(cmd), flush=True)
    assert not out.exists(), f'{out}: expected a fresh output path'
    start = time.monotonic()
    run = subprocess.run(cmd, capture_output=True, text=True, env=env)
    print(run.stdout + run.stderr, end='')
    print(f'exit={run.returncode} file_exists={out.exists()} elapsed_seconds={time.monotonic()-start:.3f}', flush=True)
    assert run.returncode == exit_code, name
    assert run.stderr.count('compile_calls=1') == compiles, name
    assert ('layout_pages=3' in run.stderr) == bool(compiles), name
    assert out.exists() == (exit_code == 0), name
    if error:
        assert error in run.stderr, name
    else:
        assert out.read_bytes().startswith(b'%PDF-1.'), name
        assert 'warnings=[]' in run.stderr, name
print(f'{len(cases)} cases passed; exit=0')
