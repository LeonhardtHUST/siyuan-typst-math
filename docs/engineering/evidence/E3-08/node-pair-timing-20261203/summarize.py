import csv
import json
import math
import statistics
import sys
from pathlib import Path

base = Path(__file__).resolve().parent
run_name = sys.argv[1]
assert run_name.isascii() and run_name[0].isalpha() and all(c.islower() or c.isdecimal() or c == '-' for c in run_name)
run = base / run_name
assert run.resolve() == run
with (run / 'order.tsv').open() as stream:
    order = list(csv.DictReader(stream, delimiter='\t'))
assert [(r['block'], r['side'], r['exit']) for r in order] == [
    (f'{n:02}', side, '0') for n in range(1, 7)
    for side in (('old','new') if n % 2 else ('new','old'))]
raw = []
flat = {'old': {}, 'new': {}}
warm = {'old': {}, 'new': {}}
vector = {'old': {}, 'new': {}}
reference = {}


def stats(values):
    return {'n': len(values), 'median': statistics.median(values), 'p95': sorted(values)[math.ceil(0.95 * len(values)) - 1], 'max': max(values)}


def put(db, key, value):
    assert math.isfinite(value)
    db.setdefault(key, []).append(value)


for item in order:
    side = item['side']
    stem = f"{item['block']}-{side}"
    with (run / f'{stem}.json').open() as stream:
        result = json.load(stream)
    assert not (run / f'{stem}.stderr').stat().st_size
    assert result['block'] == int(item['block']) and result['side'] == side and result['node'] == 'v24.22.3'
    assert not result.get('failure') and not result['networkAttempts']
    assert result['fixedClock'] == '2025-01-02T03:04:05.000Z'
    raw.append({'file': f'{stem}.json', 'pid': result['pid']})
    for path, file in result['files'].items():
        pin = (file['sha256'], file['bytes'])
        assert reference.setdefault(path, pin) == pin
    values = result['phasesMs'].copy()
    for group in ('inputs', 'evidence'):
        for metric in ('readMs', 'hashMs'):
            key = f'{group}_{metric}'
            values[key] = result[key]
    values['nodeElapsedMs'] = result['elapsedSinceNodeStartMs']
    bases = {'rssStartMiB': result['memory'][0]['rssBytes'], 'rssAfterBuildMiB': next(p['rssBytes'] for p in result['memory'] if p['phase'] == 'renderer-built')}
    for label, key in (('rssSampleMaxMiB', 'rssBytes'), ('compilerWasmMaxMiB', 'compilerWasmBytes'), ('rendererWasmMaxMiB', 'rendererWasmBytes')):
        bases[label] = max(p[key] for p in result['memory'] if p[key] is not None)
    values.update({key: size / (1024 * 1024) for key, size in bases.items()})
    values['rssHighWaterMiB'] = result['maxRssKiB'] / 1024
    cases = result['cases']
    assert [(row['pass'], row['id']) for row in cases] == [(p, f) for p in range(16) for f in ('math', 'whole-pdf')]
    first = {r['id']: r for r in cases[:2]}
    assert all(row['matchesTask56FirstResult'] for row in first.values())
    assert all(row['matchesTask56FirstResult'] for row in cases if row['id'] == 'whole-pdf')
    assert all(row['svg'] == first['math']['svg'] for row in cases if row['id'] == 'math')
    for suffix, c, field in [('mathCompile', 'math', 'compileMs'), ('mathRender', 'math', 'renderMs'), ('mathCompileRender', 'math', 'compileRenderMs'), ('wholePdf', 'whole-pdf', 'compileMs')]:
        values['first_' + suffix] = first[c][field]
        sample = [row[field] for row in cases if row['id'] == c and row['pass'] >= 4]
        assert len(sample) == 12
        values['warm_' + suffix] = statistics.median(sample)
        warm[side].setdefault(suffix, []).extend(sample)
    for row in cases:
        if row['id'] == 'math':
            group = vector[side].setdefault(row['pass'], {'digests': {}, 'task56Matches': 0})
            put(group['digests'], row['result']['sha256'], row['result']['bytes'])
            group['task56Matches'] += row['matchesTask56FirstResult']
    for key, value in values.items():
        put(flat[side], key, value)

assert len({r['pid'] for r in raw}) == 12
assert flat['old'].keys() == flat['new'].keys()
summ = {}
for key, a in flat['old'].items():
    b = flat['new'][key]
    assert len(a) == len(b) == 6
    delta = [y-x for x,y in zip(a,b)]
    summ[key] = {'samplesInBlockOrder': {'old': a, 'new': b, 'newMinusOld': delta}, 'old': stats(a), 'new': stats(b), 'newMinusOld': stats(delta), 'blocksNewHigher': sum(d > 0 for d in delta)}

print(json.dumps({
    'status': 'measured', 'task': 'E3-08/task-66', 'order': raw, 'verifiedFiles': reference,
    'method': 'Median = midpoint of middle values if even; p95 = nearest rank. Warm group uses per-process medians for matched comparison. Pooled warm descriptive only.',
    'summary': summ,
    'warmPooled': {side: {key: stats(values) for key, values in by_case.items()} for side, by_case in warm.items()},
    'vectorByPass': vector,
}, indent=2))
