# E5-02/task-135 — optimized WASM static link surface

**Result: the typed import/export surfaces match, including declaration order. Exact byte reproduction still fails (8 of 11 outputs equal; all three WASM stages differ).** This is a static readback, not a runtime or release gate.

## Exact inputs and corroboration

Both optimized files were checked as regular files at their exact local paths (no resolved-path substitution), then SHA-256 verified before parsing:

| Artifact | Size (bytes) | SHA-256 |
|---|---:|---|
| [task-17 optimized WASM](<../../../../../tmp/e502-wasm-range-resume/artifact/pipeline/pkg/typst_ts_web_compiler_bg.wasm>) | 21,779,129 | `050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f` |
| [task-67 optimized WASM](<../../../../../tmp/e502-matching-source-rebuild/artifact/pipeline/pkg/typst_ts_web_compiler_bg.wasm>) | 21,774,109 | `2b8e938329fd30ba21273a34803b835928c67df65c783032b93c42b500db209a` |

The [checkpoint](<CHECKPOINT.md#L26-L36>), [output hash receipt](<artifact/outputs.sha256#L6>) and [stage log](<checkpoints.log#L3-L5>) identify the task-67 `wasm-opt` output, not the raw Cargo or saved bindgen WASM. All 11 task-67 hashes in the [output receipt](<artifact/outputs.sha256>) agree with the actual-hash column in the [historical comparison](<comparison.tsv>); the latter records identical hashes on both sides for bindgen JS and both declarations, plus the debundled ESM, shim and three declarations. These are receipt cross-checks only: no live glue was read or loaded, and no JS/WASM pair was instantiated.

## Typed surface

| Declaration | Both artifacts |
|---|---|
| Imports | 80 functions, all in module `wbg`; no table, memory or global imports |
| Exports | 57 total: 55 functions, one memory, one table; no global exports |
| Memory export `memory` | 32-bit, unshared, 64 KiB pages, minimum 125 pages and no declared maximum |
| Table export `__wbindgen_export_4` | `funcref`, minimum and maximum both 10,890 entries |

The import and export multisets match exactly (zero unmatched typed records in either direction), and each on-disk vector is also equal in order (zero mismatched positions). Function signatures were resolved to ordered parameter and result types, not compared by type index. The canonical interface SHA-256 is **`03a2999eccf894da6294e86fe599f88169cf0e21414d3ebd571445d63c13d41c`** for each artifact.

## Order and internal topology (separate from the interface digest)

- Same section order: type, import, function, table, memory, global, export, element, data-count, code, data, then custom `producers`. Neither has a WASM Start section. This does not evaluate what JS initialization calls.
- Both have 213 type entries, 16,888 defined functions (matching code vector counts), two element segments, one defined table and memory (the exports above), and one unexported mutable `i32` global initialized by `i32.const 1048576`. The ordered type entries, function type-index vectors, and raw export kind/index vectors agree. The element section payload is byte-identical; its target function bodies were not compared semantically.
- Only the data-count, code and data section payloads differ. Declared/encoded data segment counts are 5,064 → 5,062. Code payload bytes are 14,673,408 → 14,673,411 and data payload bytes are 7,059,478 → 7,054,455 (task-17 → task-67). These changes are not claims about the meaning of instructions or segment contents.

## What this establishes

- **Byte reproduction:** still failed, 8/11 equal, 3/11 different, no missing outputs in the historical comparison. No normalization or substitution of WASM bytes.
- **Static linking:** no drift detected in externally named typed declarations for these exact optimized files. This does not prove the modules validate, link in a particular engine, or behave alike.
- **Runtime:** not tested. No compile/instantiate/execute step, JS glue behavior check, browser/Worker/SiYuan/CSP test, or PDF page-range/diagnostics comparison.
- **Release:** no release, provenance, corresponding-source or license acceptance decision follows from a matching static surface.

## Reproduce from the repository root

Run the Python 3 block via stdin (`python3 -B -`). It only reads the two pinned files. The reader uses bounded section slices, LEB128, and strict UTF-8 names; it consumes the declaration sections and resolves exports in each kind's combined imported-then-defined index space. For these pinned version-1 modules it supports the observed type/limit encodings, and rejects unsupported declaration encodings rather than guessing. Code, element and data are opaque beyond their section frames and leading vector counts; this is not a WASM validator.

Canonical records are `[module,name,kind,descriptor]` for imports and `[name,kind,descriptor]` for exports. Descriptors are `[params,results]` (function), `[ref,min,max]` (table), `[min,max,addressType,shared,pageBytes]` (memory), or `[valueType,mutable]` (global), with `null` for an absent max. Sort each vector lexicographically by its compact ASCII JSON record bytes, preserving duplicates; hash the compact ASCII JSON object with sorted keys (`exports`, `imports`), no trailing newline. The digest is of that metadata only: it excludes raw indices, vector order, Start and internal topology.

```python
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

PINS = (
    ('e502-wasm-range-resume', '050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f'),
    ('e502-matching-source-rebuild', '2b8e938329fd30ba21273a34803b835928c67df65c783032b93c42b500db209a'),
)
ORDER = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 10, 11]
VALUE = {127:'i32', 126:'i64', 125:'f32', 124:'f64', 123:'v128', 112:'funcref', 111:'externref'}
KIND = ['func', 'table', 'memory', 'global']


def need(ok, message='Unexpected or unsupported WASM structure'):
    if not ok:
        raise ValueError(message)


def verified(pin):
    prefix, expected = pin
    p = Path('tmp', prefix, 'artifact/pipeline/pkg/typst_ts_web_compiler_bg.wasm').absolute()
    need(p.resolve(strict=True) == p and p.is_file(), f'Unexpected path: {p}')
    data = p.read_bytes()
    need(sha256(data).hexdigest() == expected, f'Bad SHA-256: {p}')
    return data


class Cursor:
    def __init__(self, data):
        self.data, self.pos = memoryview(data), 0

    def take(self, n):
        p = self.pos
        self.pos += n
        need(0 <= n and self.pos <= len(self.data))
        return self.data[p:self.pos]

    def byte(self):
        return self.take(1)[0]

    def leb(self, signed=False):
        val = 0
        for shift in range(0, 32, 7):
            b = self.byte()
            val |= (b & 127) << shift
            if b < 128:
                if signed and b & 64:
                    val -= 1 << (shift + 7)
                need(-2**31 <= val < 2**31 if signed else 0 <= val < 2**32)
                return val
        raise ValueError('Overlong LEB')

    def vec(self, item):
        return [item() for _ in range(self.leb())]

    def name(self):
        return bytes(self.take(self.leb())).decode('utf-8')

    def end(self):
        return self.pos == len(self.data)


def signature(q):
    need(q.byte() == 0x60)
    return [q.vec(lambda: VALUE[q.byte()]), q.vec(lambda: VALUE[q.byte()])]


def desc(q, k, types):
    if k == 0:
        return types[q.leb()]
    if k == 3:
        v, mut = VALUE[q.byte()], q.byte()
        need(mut in (0, 1))
        return [v, bool(mut)]
    ref = VALUE[q.byte()] if k == 1 else None
    need(k == 2 or ref in ('funcref', 'externref'))
    flags = q.byte()
    need(flags in (0, 1))  # Ordinary 32-bit, unshared limits only.
    lo, hi = q.leb(), q.leb() if flags else None
    need(hi is None or hi >= lo)
    return [ref, lo, hi] if k == 1 else [lo, hi, 'i32', False, 65536]


def review(data):
    r = Cursor(data)
    need(bytes(r.take(8)) == b'\0asm\1\0\0\0')
    sections, payloads, custom, order = {}, [], [], []
    while not r.end():
        k, payload = r.byte(), r.take(r.leb())
        q = Cursor(payload)
        payloads.append((k, payload))
        if k == 0:
            custom.append(q.name())
        else:
            need(k in ORDER and (not order or ORDER.index(k) > ORDER.index(order[-1])))
            sections[k] = q
            order.append(k)

    def section(k, reader, default=None, complete=True):
        if k not in sections:
            return default
        q = sections[k]
        x = reader(q)
        need(not complete or q.end())
        return x

    types = section(1, lambda q: q.vec(lambda: signature(q)), [])
    spaces = [[] for _ in KIND]

    def imp(q):
        module, name, k = q.name(), q.name(), q.byte()
        d = desc(q, k, types)
        spaces[k].append(d)
        return [module, name, KIND[k], d]

    imports = section(2, lambda q: q.vec(lambda: imp(q)), [])
    function_types = section(3, lambda q: q.vec(q.leb), [])
    spaces[0].extend(types[i] for i in function_types)
    definitions = {KIND[k]: section(k+3, lambda q: q.vec(lambda: desc(q, k, types)), []) for k in (1, 2)}
    init = []

    def glob(q):
        d = desc(q, 3, types)
        need(d[0] == 'i32' and q.byte() == 0x41)  # Observed global initializer: i32.const
        init.append(q.leb(signed=True))
        need(q.byte() == 0x0b)
        return d

    definitions['global'] = section(6, lambda q: q.vec(lambda: glob(q)), [])
    for k in (1, 2, 3):
        spaces[k].extend(definitions[KIND[k]])
    export_indices = []

    def exp(q):
        name, k, i = q.name(), q.byte(), q.leb()
        export_indices.append((name, KIND[k], i))
        return [name, KIND[k], spaces[k][i]]

    exports = section(7, lambda q: q.vec(lambda: exp(q)), [])
    need(len({row[0] for row in exports}) == len(exports))
    start = section(8, lambda q: q.leb())
    if start is not None:
        need(spaces[0][start] == [[], []])
    counts = {k: section(k, lambda q: q.leb(), complete=(k==12)) for k in (9, 12, 10, 11)}
    need((counts[10] or 0) == len(function_types))
    need(counts[12] is None or counts[12] == (counts[11] or 0))
    return dict(imports=imports, exports=exports, export_indices=export_indices, types=types,
                function_types=function_types, payloads=payloads, definitions=definitions,
                global_init=init, start=start, counts=counts, custom=custom)


def enc(obj):
    return json.dumps(obj, ensure_ascii=True, sort_keys=True, separators=(',', ':')).encode('ascii')


inputs = [verified(pin) for pin in PINS]
a, b = map(review, inputs)
for label, r in zip(('task-17', 'task-67'), (a, b)):
    surface = {key: sorted(r[key], key=enc) for key in ('imports', 'exports')}
    print(label, sha256(enc(surface)).hexdigest())
    print('imports by kind and module:', Counter(x[2] for x in r['imports']), Counter(x[0] for x in r['imports']))
    print('exports by kind:', Counter(x[1] for x in r['exports']))
    print('non-function exports:', [x for x in r['exports'] if x[1] != 'func'])
    print('types/functions:', len(r['types']), len(r['function_types']))
    print('definitions and init:', r['definitions'], r['global_init'])
    print('start, counts, custom:', r['start'], r['counts'], r['custom'])
    print('section IDs and payload byte lengths:', [(k, len(p)) for k, p in r['payloads']])
for key in ('imports', 'exports'):
    ac, bc = (Counter(map(enc, r[key])) for r in (a, b))
    print(key, 'unmatched records:', sum((ac-bc).values()), sum((bc-ac).values()), 'ordered equal:', a[key] == b[key])
for key in ('types', 'function_types', 'export_indices'):
    print(key, 'ordered equal:', a[key] == b[key])
need([k for k, _ in a['payloads']] == [k for k, _ in b['payloads']], 'Section order mismatch')
print('different section payloads:', [k for (k, p), (_, q) in zip(a['payloads'], b['payloads']) if p != q])
```
