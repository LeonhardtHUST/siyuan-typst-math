"""Independently check the retained gate receipt and lossless PNG container."""
import hashlib
import json
from pathlib import Path
import struct
import sys
import zlib

p = Path(sys.argv[1])
r = json.loads((p / 'report.json').read_bytes())
assert (p / 'exit.txt').read_text().strip() == 'runner=0 tee=0'
assert r['passed'] is True and r['errors'] == [] and r['remainingAppProcesses'] == []
assert r['seed']['process']['exit'] == {'code': 0, 'signal': None}
b, = r['boots']
assert b['process']['exit'] == {'code': 0, 'signal': None} and b['quit'] == 'native Safe Quit'
iso = r['isolation']
assert iso['uid'] > 0 and set(iso['interfaces']) == {'lo'}
assert all(iso['namespaces'][k] != iso['hostNamespaces'][k] for k in ('mnt', 'net', 'pid'))
assert iso['readOnlyInputs'] == ['/opt/siyuan', '/opt/node', '/gate']
assert all(uids == [str(iso['uid'])] * 4 for uids in b['processUids'].values())
w = b['workerTargets']
assert w['baseline'] == w['afterIdle']
ids = {w[k] for k in ('initial', 'afterRasterRebuild', 'afterPdfRebuild')}
assert len(ids) == 3 and not ids.intersection(w['baseline'])
assert 0 < b['idleObservedMs'] < 42000 and b['afterIdle']['visibility'] == 'visible'
assert b['afterIdle']['png'] and b['afterIdle']['release']
assert b['png']['download']['end']['state'] == 'completed'
assert b['png']['download']['begin']['guid'] == b['png']['download']['end']['guid'] == b['png']['guid']
assert b['workerInstrumentationErrors'] == []
assert b['documentHashes'] == {k: v['sha256'] for k, v in r['seed']['docs'].items()}

png = (p / 'recovered.png').read_bytes()
assert len(png) == b['png']['bytes'] and hashlib.sha256(png).hexdigest() == b['png']['sha256']
assert png[:8] == b'\x89PNG\r\n\x1a\n'
chunks, pos = [], 8
while pos < len(png):
    n, = struct.unpack_from('>I', png, pos)
    k, payload = png[pos+4:pos+8], png[pos+8:pos+8+n]
    crc, = struct.unpack_from('>I', png, pos+8+n)
    assert zlib.crc32(k + payload) == crc
    chunks.append((k, payload))
    pos += n + 12
assert pos == len(png) and chunks[0][0] == b'IHDR' and chunks[-1] == (b'IEND', b'')
assert sum(k == b'IHDR' for k, _ in chunks) == sum(k == b'IEND' for k, _ in chunks) == 1
width, height, depth, color, compression, filt, interlace = struct.unpack('>IIBBBBB', chunks[0][1])
assert [width, height] == b['png']['size'] == [256, 144]
assert (depth, compression, filt, interlace) == (8, 0, 0, 0)
channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color]
dec = zlib.decompressobj()
raw = dec.decompress(b''.join(payload for k, payload in chunks if k == b'IDAT')) + dec.flush()
assert dec.eof and not dec.unused_data
stride = 1 + width * channels
assert len(raw) == height * stride and all(t <= 4 for t in raw[::stride])
print(f'PASS: gate/exit, isolation/shutdown, {len(ids)} workers, {b["idleObservedMs"]} ms idle, {width}x{height} PNG signature/chunks/CRC/IDAT ({len(png)} bytes)')
