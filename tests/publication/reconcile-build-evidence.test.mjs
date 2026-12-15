// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { reconcile, reconcileWithAssetLock } from '../../scripts/publication/reconcile-build-evidence.mjs';

/** @param {string} digit */
const sha = (digit) => digit.repeat(64);

function fixture() {
  const main = { path: 'index.js', size: 40, sha256: sha('1') };
  const worker = { path: 'typst-worker.mjs', size: 91, sha256: sha('2') };
  const wasm = { path: 'wasm/compiler.wasm', size: 17, sha256: sha('3') };
  const font = { path: 'fonts/Café.otf', size: 0, sha256: sha('4') };
  const inputs = { bunLock: sha('5'), assetLock: sha('6') };
  const zip = sha('7');
  return {
    capture: {
      schema: 1,
      ...inputs,
      outputs: [
        { ...main, stage: 'main-chunk' },
        { ...worker, stage: 'worker-chunk' },
        { ...worker, stage: 'main-worker-asset' },
      ],
      assetsBefore: [{ ...wasm }, { ...font }],
    },
    ci: { pass: true, artifact: { archive: zip, entry: main.sha256, worker: worker.sha256 }, inputs },
    release: {
      ok: true,
      archive: {
        sha256: zip,
        fileMembers: [main, worker, wasm, font, { path: 'docs/NOTICE', size: 5, sha256: sha('8') }],
      },
    },
  };
}

/** @typedef {ReturnType<typeof fixture>} Fixture */
/** @typedef {Parameters<typeof reconcile>} Receipts */
/** @typedef {Extract<ReturnType<typeof reconcile>, {ok: false}>['code']} Code */

/** @param {Fixture} f @returns {Receipts} */
const receipts = ({ capture, ci, release }) => [capture, ci, release];

/** @param {Code} code @param {Receipts} inputs @param {string} [label] */
function rejects(code, inputs, label) {
  // Exact shape: no archive/artifact ID, path, digest, or free-form diagnostic.
  assert.deepEqual(reconcile(...inputs), { ok: false, code }, label);
}

/** @param {unknown} value */
function freezeData(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
}

// Keep the common receipts frozen. Each probe replaces only the affected
// records, so one failed check cannot contaminate the next comparison.
/** @param {Fixture} base */
function checkReceipts(base) {
  freezeData(base);
  /** @param {Code} code @param {Partial<Fixture>} changes @param {string} label */
  return (code, changes, label) => {
    freezeData(changes);
    rejects(code, receipts({ ...base, ...changes }), label);
  };
}

test('binds both outputs and all submitted assets, independent of property and row order', () => {
  const f = fixture();
  const expected = { ok: true, archiveSha256: f.ci.artifact.archive };
  assert.deepEqual(reconcile(...receipts(f)), expected);
  f.capture.outputs.reverse();
  f.capture.assetsBefore.reverse();
  f.release.archive.fileMembers.reverse();
  const asGateReports = [
    f.capture,
    {
      steps: [{ label: 'synthetic-only', log: '/example/private/step.log' }],
      inputs: { assetLock: f.ci.inputs.assetLock, bunLock: f.ci.inputs.bunLock },
      artifact: { worker: f.ci.artifact.worker, archive: f.ci.artifact.archive, entry: f.ci.artifact.entry },
      pass: true,
    },
    {
      root: '/example/private/dist',
      sourceRoot: '/example/source',
      archivePath: '/example/private/package.zip',
      archive: { ...f.release.archive, entries: 6, files: 5, directories: 1 },
      errors: [],
      warnings: [],
      ok: true,
    },
  ];
  const before = structuredClone(asGateReports);
  freezeData(asGateReports);
  assert.deepEqual(reconcile(asGateReports[0], asGateReports[1], asGateReports[2]), expected);
  assert.deepEqual(asGateReports, before);
});

test('sizes are nonnegative safe integers; byte budgets belong to the upstream parsers', () => {
  const f = fixture();
  f.capture.assetsBefore[0].size = Number.MAX_SAFE_INTEGER;
  f.release.archive.fileMembers[2].size = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(reconcile(...receipts(f)), { ok: true, archiveSha256: f.ci.artifact.archive });
});

test('requires present records, schema 1, own fields, and correctly typed arrays and flags', () => {
  const { capture, ci, release } = fixture();
  rejects('invalid', [null, ci, release]);
  rejects('invalid', [capture, [], release]);
  rejects('invalid', [capture, ci, undefined]);
  rejects('invalid', [{ ...capture, schema: 2 }, ci, release]);
  rejects('invalid', [{ ...capture, schema: '1' }, ci, release]);
  rejects('invalid', [{ schema: 1 }, ci, release]);
  rejects('invalid', [{ ...capture, outputs: {} }, ci, release]);
  rejects('invalid', [{ ...capture, assetsBefore: null }, ci, release]);
  rejects('invalid', [capture, { ...ci, pass: 1 }, release]);
  rejects('invalid', [capture, ci, { ...release, ok: 'true' }]);
  rejects('invalid', [capture, { pass: true }, release]);
  rejects('invalid', [capture, { ...ci, inputs: {} }, release]);
  rejects('invalid', [capture, ci, { ok: true, archive: null }]);
  rejects('invalid', [capture, ci, { ok: true, archive: { sha256: sha('7') } }]);
});

test('rejects non-JSON values and does not execute accessors or toJSON', () => {
  const { capture, ci, release } = fixture();
  let calls = 0;
  const getter = () => { calls++; throw new Error('must not run'); };
  const accessor = Object.defineProperty({ ...ci }, 'pass', { get: getter, enumerable: true });
  const accessorRow = { ...capture.outputs[0], get size() { return getter(); } };
  const cycle = { metadata: {} };
  cycle.metadata = cycle;
  rejects('invalid', [capture, accessor, release]);
  rejects('invalid', [{ ...capture, outputs: [accessorRow, ...capture.outputs.slice(1)] }, ci, release]);
  rejects('invalid', [capture, { ...ci, diagnostic: { toJSON: getter } }, release]);
  rejects('invalid', [capture, { ...ci, diagnostic: cycle }, release]);
  rejects('invalid', [capture, ci, { ...release, diagnostic: new Date(0) }]);
  rejects('invalid', [capture, Object.create(ci), release]);
  rejects('invalid', [capture, ci, { ...release, [Symbol('metadata')]: 1 }]);
  rejects('invalid', [{ ...capture, outputs: new Array(3) }, ci, release]);
  rejects('invalid', [{ ...capture, assetsBefore: Object.assign([...capture.assetsBefore], { extra: 1 }) }, ci, release]);
  assert.equal(calls, 0);
});

test('does not accept out-of-scope fields on capture or individual member rows', () => {
  const { capture, ci, release } = fixture();
  rejects('invalid', [{ ...capture, dist: '/example/private/dist' }, ci, release]);
  rejects('invalid', [{ ...capture, assetsBefore: [{ ...capture.assetsBefore[0], sourcePath: '/example/src' }] }, ci, release]);
  rejects('invalid', [capture, ci, {
    ...release, archive: { ...release.archive, fileMembers: [{ ...release.archive.fileMembers[0], directory: true }] },
  }]);
});

test('validate each digest, output identity and table bound before matching receipts', () => {
  const base = fixture();
  const { capture, ci, release: { archive } } = base;
  const check = checkReceipts(base);
  check('invalid', { capture: { ...capture, bunLock: sha('A') } }, 'capture digest');
  check('invalid', { ci: { ...ci, inputs: { ...ci.inputs, assetLock: 'x' } } }, 'P0 lock digest');
  check('invalid', { ci: { ...ci, artifact: { ...ci.artifact, entry: sha('e') + '\n' } } }, 'P0 entry digest');
  check('invalid', { release: { ok: true, archive: { ...archive, sha256: sha('z') } } }, 'archive digest');
  for (const change of [{ stage: 'main' }, { path: 'typst-worker.mjs' }, { path: 'INDEX.js' }]) {
    const outputs = [{ ...capture.outputs[0], ...change }, ...capture.outputs.slice(1)];
    check('invalid', { capture: { ...capture, outputs } }, JSON.stringify(change));
  }
  const assetsBefore = Array(513).fill(capture.assetsBefore[0]);
  const fileMembers = Array(257).fill(archive.fileMembers[0]);
  check('invalid', { capture: { ...capture, assetsBefore } }, 'asset count');
  check('invalid', { release: { ok: true, archive: { ...archive, fileMembers } } }, 'member count');
});

test('asset and ZIP member paths and sizes must be valid on both sides of reconciliation', () => {
  const { capture, ci, release } = fixture();
  const asset = capture.assetsBefore[0];
  const member = release.archive.fileMembers[2];
  for (const size of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, '17']) {
    const label = `${size} (${typeof size})`;
    rejects('invalid', [{ ...capture, assetsBefore: [{ ...asset, size }] }, ci, release], label);
    const fileMembers = release.archive.fileMembers.with(2, { ...member, size });
    rejects('invalid', [capture, ci, { ok: true, archive: { ...release.archive, fileMembers } }], label);
  }
  for (const path of [
    '', '/root.bin', '//server/asset.bin', 'C:asset.bin', 'C:/asset.bin', 'assets\\file', 'assets/',
    'assets//file', './assets/file', 'assets/../file', 'assets\u0000/file', 'assets/evil\nfile', 'file\ud800',
    'assets/file?raw', 'assets/file#id', 'https://example.test/file', 'assets./file',
  ]) {
    rejects('invalid', [{ ...capture, assetsBefore: [{ ...asset, path }] }, ci, release], JSON.stringify(path));
    const fileMembers = release.archive.fileMembers.with(2, { ...member, path });
    rejects('invalid', [capture, ci, { ok: true, archive: { ...release.archive, fileMembers } }], JSON.stringify(path));
  }
});

test('every captured stage must occur exactly once and match both size and bytes', () => {
  const base = fixture();
  const { outputs } = base.capture;
  const check = checkReceipts(base);
  for (const [index, row] of outputs.entries()) {
    const stage = row.stage;
    const missing = outputs.filter(other => other !== row);
    check('missing', { capture: { ...base.capture, outputs: missing } }, stage);
    check('duplicate', { capture: { ...base.capture, outputs: [...outputs, row] } }, stage);
    for (const change of [{ size: row.size + 1 }, { sha256: sha('f') }]) {
      const changed = outputs.with(index, { ...row, ...change });
      check('drift', { capture: { ...base.capture, outputs: changed } }, stage + ' ' + Object.keys(change));
    }
  }
});

test('archive lookup requires complete canonical paths and rejects ambiguous aliases', () => {
  const base = fixture();
  const { capture, release: { archive } } = base;
  const rows = archive.fileMembers;
  const check = checkReceipts(base);
  /** @param {typeof rows} fileMembers */
  const zip = fileMembers => ({ release: { ok: true, archive: { ...archive, fileMembers } } });
  check('missing', { capture: { ...capture, assetsBefore: [] } }, 'empty capture');
  check('missing', zip([]), 'empty archive');
  for (const row of rows.slice(0, 4)) {
    check('missing', zip(rows.filter(other => other !== row)), row.path);
  }
  for (const path of ['dist/index.js', '%69ndex.js']) {
    check('missing', zip(rows.with(0, { ...rows[0], path })), path);
  }
  check('missing', zip(rows.with(3, { ...rows[3], path: 'fonts/CAFÉ.otf' })), 'case');
  check('invalid', zip(rows.with(3, { ...rows[3], path: 'fonts/Cafe\u0301.otf' })), 'NFC');
  check('invalid', zip(rows.with(4, { ...rows[4], path: 'é'.repeat(32768) })), 'UTF-8 name limit');
  check('invalid', zip(rows.with(0, { ...rows[0], sha256: '' })), 'empty digest');
  for (const path of ['fonts/Café.otf', 'fonts/CAFÉ.otf', 'fonts/Cafe\u0301.otf', 'fonts/CAFE\u0301.otf']) {
    const assetsBefore = [{ ...capture.assetsBefore[1], path }, ...capture.assetsBefore];
    check('duplicate', { capture: { ...capture, assetsBefore } }, 'capture ' + path);
    check('duplicate', zip([...rows, { ...rows[3], path }]), 'archive ' + path);
  }
  check('duplicate', zip([{ ...rows[1], path: 'typst-worKer.mjs' }, ...rows]), 'worker alias');
});

test('detect drift between captured assets, both worker stages, CI and the raw archive', () => {
  const base = fixture();
  const { ci, capture, release: { archive } } = base;
  const check = checkReceipts(base);
  const rows = archive.fileMembers;
  for (const key of ['entry', 'worker']) {
    check('drift', { ci: { ...ci, artifact: { ...ci.artifact, [key]: sha('f') } } }, key);
  }
  for (const [i, row] of rows.entries()) {
    if (row.path === 'docs/NOTICE') continue; // Not part of the build capture.
    const fileMembers = rows.with(i, { ...row, size: row.size + 1 });
    check('drift', { release: { ok: true, archive: { ...archive, fileMembers } } }, row.path);
  }
  const worker = rows.with(1, { ...rows[1], sha256: sha('f') });
  check('drift', {
    release: { ok: true, archive: { ...archive, fileMembers: worker } },
    ci: { ...ci, artifact: { ...ci.artifact, worker: sha('f') } },
  }, 'P0 and archive agree but worker stages differ');
  const first = capture.assetsBefore[0];
  const assetsBefore = capture.assetsBefore.with(0, { ...first, size: first.size + 1 });
  check('drift', { capture: { ...capture, assetsBefore } }, 'first asset size');
  const fileMembers = rows.with(3, { ...rows[3], sha256: sha('f') });
  check('drift', { release: { ok: true, archive: { ...archive, fileMembers } } }, 'later asset digest');
  check('drift', { ci: { ...ci, inputs: { ...ci.inputs, assetLock: sha('f') } } }, 'asset lock');
  check('drift', { release: { ok: true, archive: { ...archive, sha256: sha('f') } } }, 'raw ZIP');
});

test('Bun lock bytes are bound even with unchanged package IDs and archive inventory', () => {
  const f = fixture();
  const ci = { ...f.ci, packageIds: ['fixture-package@1.0.0'] };
  assert.deepEqual(reconcile(f.capture, ci, f.release), { ok: true, archiveSha256: f.ci.artifact.archive });
  rejects('drift', [f.capture, { ...ci, inputs: { ...ci.inputs, bunLock: sha('f') } }, f.release]);
});

test('reports failed gates before examining incomplete or stale candidate payloads', () => {
  const { capture, ci, release } = fixture();
  rejects('unpassed', [capture, { pass: false }, release]);
  rejects('unpassed', [capture, ci, { ok: false, archive: null }]);
  rejects('unpassed', [capture, { ...ci, pass: false }, { ...release, ok: false }]);
  rejects('unpassed', [undefined, { pass: false }, { ok: false }]);
  rejects('invalid', [capture, { pass: false }, { ok: 0 }]);
  rejects('invalid', [capture, { artifact: ci.artifact }, { ok: false }]);
});

test('failure precedence is independent of table order', () => {
  const f = fixture();
  f.release.archive.sha256 = sha('f');
  f.capture.outputs.pop();
  rejects('missing', receipts(f));
  f.capture.outputs.push({ ...f.capture.outputs[0] });
  rejects('duplicate', receipts(f));
  f.capture.outputs[0].size = -1;
  rejects('invalid', receipts(f));
  f.capture.outputs.reverse();
  rejects('invalid', receipts(f));
});

// reconcileWithAssetLock: byte-bound asset-lock declarations. The JSON below
// mirrors what scripts/verify-assets.mjs validateManifest accepts
// ({ schemaVersion: 1, sourceObservation: 'local-snapshot', assets: [...] }).

const lockEncoder = new TextEncoder();

/** @typedef {{ path: string, size: number, sha256: string }} LockAsset */

/** @param {Uint8Array} bytes */
const digestBytes = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * @param {LockAsset[]} assets
 * @param {Record<string, unknown>} [extra]
 */
function assetLockBytes(assets, extra = {}) {
  return lockEncoder.encode(JSON.stringify({
    schemaVersion: 1,
    sourceObservation: 'local-snapshot',
    assets,
    ...extra,
  }));
}

/** @param {Fixture} f @returns {LockAsset[]} */
const declaredAssets = (f) => f.capture.assetsBefore.map((row) => ({ ...row }));

/**
 * Binds the supplied bytes to both receipt digests, as the gates would after
 * hashing the same lock file.
 * @param {Fixture} f
 * @param {Uint8Array} bytes
 * @returns {Uint8Array}
 */
function bindAssetLock(f, bytes) {
  const digest = digestBytes(bytes);
  f.capture.assetLock = digest;
  f.ci.inputs.assetLock = digest;
  return bytes;
}

/** @param {Code} code @param {Fixture} f @param {unknown} bytes */
function rejectsLock(code, f, bytes) {
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, bytes), { ok: false, code });
}

/** @param {Fixture} f */
const passResult = (f) => ({ ok: true, archiveSha256: f.ci.artifact.archive });

test('a base rejection is returned unchanged without inspecting the asset-lock bytes', () => {
  const drift = fixture();
  drift.release.archive.sha256 = sha('f');
  const driftReceipts = receipts(drift);
  assert.deepEqual(reconcile(...driftReceipts), { ok: false, code: 'drift' });
  assert.deepEqual(reconcileWithAssetLock(...driftReceipts, 'not a lock'), { ok: false, code: 'drift' });

  // No trap of any kind may fire on the supplied value: the lock is not read.
  let observed = 0;
  const spy = new Proxy(lockEncoder.encode('garbage'), {
    get(target, key, receiver) { observed++; return Reflect.get(target, key, receiver); },
    has(target, key) { observed++; return Reflect.has(target, key); },
    getOwnPropertyDescriptor(target, key) { observed++; return Reflect.getOwnPropertyDescriptor(target, key); },
    ownKeys(target) { observed++; return Reflect.ownKeys(target); },
    getPrototypeOf(target) { observed++; return Reflect.getPrototypeOf(target); },
  });
  assert.deepEqual(reconcileWithAssetLock(...driftReceipts, spy), { ok: false, code: 'drift' });
  assert.equal(observed, 0);

  const missing = fixture();
  missing.capture.outputs.pop();
  const missingReceipts = receipts(missing);
  assert.deepEqual(reconcile(...missingReceipts), { ok: false, code: 'missing' });
  // Both would be invalid if the lock were inspected at all.
  assert.deepEqual(reconcileWithAssetLock(...missingReceipts, new Uint8Array(0)), { ok: false, code: 'missing' });
  assert.deepEqual(reconcileWithAssetLock(...missingReceipts, new Uint8Array([0x7b, 0xff])), { ok: false, code: 'missing' });
});

test('a bound asset lock whose declaration matches assetsBefore passes', () => {
  const f = fixture();
  const bytes = bindAssetLock(f, assetLockBytes(declaredAssets(f), { totalBytes: 17 }));
  assert.equal(f.capture.assetLock, digestBytes(bytes));
  assert.equal(f.ci.inputs.assetLock, f.capture.assetLock);
  const expected = passResult(f);
  assert.deepEqual(reconcile(f.capture, f.ci, f.release), expected);
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, bytes), expected);
  // A Node Buffer is a Uint8Array view and must bind to the same digest.
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, Buffer.from(bytes)), expected);

  // Whole-byte binding must not depend on declaration row order.
  const reversed = fixture();
  const reversedBytes = bindAssetLock(reversed, assetLockBytes(declaredAssets(reversed).reverse(), { totalBytes: 17 }));
  assert.deepEqual(reconcileWithAssetLock(reversed.capture, reversed.ci, reversed.release, reversedBytes), passResult(reversed));
});

test('malformed asset-lock bytes are invalid, whichever layer rejects them', () => {
  const f = fixture();
  const good = assetLockBytes(declaredAssets(f));
  /** @param {Uint8Array} bytes @returns {Fixture} */
  const bound = (bytes) => {
    const target = fixture();
    bindAssetLock(target, bytes);
    return target;
  };
  const bomPrefix = lockEncoder.encode('\uFEFF');
  const bom = new Uint8Array(bomPrefix.length + good.length);
  bom.set(bomPrefix);
  bom.set(good, bomPrefix.length);
  const malformed = lockEncoder.encode('{');
  const wrongSchema = assetLockBytes(declaredAssets(f), { schemaVersion: 2 });
  const unsafePath = assetLockBytes([{ path: 'wasm\\compiler.wasm', size: 1, sha256: sha('3') }]);
  const emptyAssets = assetLockBytes([]);
  // A valid declaration packed into an over-budget view and into shared memory:
  // only the size and shared-buffer guards classify these as invalid, so a
  // dropped bound would surface as a pass/drift instead of a parse error.
  const overBudget = new Uint8Array((1024 * 1024) + 1);
  overBudget.set(good);
  overBudget.fill(0x20, good.length);
  const shared = new Uint8Array(new SharedArrayBuffer(good.length));
  shared.set(good);
  /** @type {Array<[string, Fixture, unknown]>} */
  const cases = [
    ['not a Uint8Array (string)', f, '{"schemaVersion":1,"assets":[]}'],
    ['buffer-like plain object', f, { length: 2, 0: 0x7b, 1: 0x7d }],
    ['zero-length view', f, new Uint8Array(0)],
    ['view above the 1 MiB bound', bound(overBudget), overBudget],
    ['SharedArrayBuffer-backed view', bound(shared), shared],
    ['invalid UTF-8 bytes', f, new Uint8Array([0x7b, 0xff])],
    ['BOM-prefixed JSON', bound(bom), bom],
    ['malformed JSON', bound(malformed), malformed],
    ['manifest schemaVersion mismatch', bound(wrongSchema), wrongSchema],
    ['validator-rejected path', bound(unsafePath), unsafePath],
    ['empty assets array', bound(emptyAssets), emptyAssets],
  ];
  for (const [label, target, bytes] of cases) {
    assert.deepEqual(reconcileWithAssetLock(target.capture, target.ci, target.release, bytes), { ok: false, code: 'invalid' }, label);
  }
});

test('a declaration that repeats a captured path through NFC normalization is duplicate', () => {
  const assets = declaredAssets(fixture());
  // 'fonts/Café.otf' (NFC) and 'fonts/Cafe\u0301.otf' (NFD) collide in
  // indexMembers after normalization; validateManifest only lowercases, so the
  // declaration is accepted there and classified here.
  const nfcBytes = assetLockBytes([...assets, { path: 'fonts/Cafe\u0301.otf', size: 0, sha256: sha('4') }]);
  const nfc = fixture();
  bindAssetLock(nfc, nfcBytes);
  rejectsLock('duplicate', nfc, nfcBytes);
  // Duplicate classification precedes the raw byte digest comparison.
  rejectsLock('duplicate', fixture(), nfcBytes);

  // Case plus NFC together also folds in indexMembers.
  const mixedBytes = assetLockBytes([...assets, { path: 'fonts/CAFE\u0301.otf', size: 0, sha256: sha('4') }]);
  const mixed = fixture();
  bindAssetLock(mixed, mixedBytes);
  rejectsLock('duplicate', mixed, mixedBytes);
});

test('an alias the manifest validator folds by case alone is invalid, not duplicate', () => {
  // The JSDoc says "additional NFC/case aliases within the declaration are
  // duplicate", but scripts/verify-assets.mjs validateManifest folds case and
  // throws ManifestError before indexMembers runs, so the observed result is
  // invalid. Assert the behavior the code actually has.
  const assets = declaredAssets(fixture());
  const caseBytes = assetLockBytes([...assets, { path: 'fonts/CAFÉ.otf', size: 0, sha256: sha('4') }]);
  const caseAlias = fixture();
  bindAssetLock(caseAlias, caseBytes);
  rejectsLock('invalid', caseAlias, caseBytes);

  // An identical repeat is also rejected by the validator's exact-path check.
  const exactBytes = assetLockBytes([...assets, { ...assets[1] }]);
  const exact = fixture();
  bindAssetLock(exact, exactBytes);
  rejectsLock('invalid', exact, exactBytes);
});

test('a declaration matching the capture still needs the exact lock-byte digest', () => {
  const f = fixture();
  const bytes = assetLockBytes(declaredAssets(f));
  assert.notEqual(digestBytes(bytes), f.capture.assetLock);
  rejectsLock('drift', f, bytes);

  // A semantically identical declaration (trailing JSON whitespace) hashes
  // differently, so the byte digest, not the parsed content, is authoritative.
  const boundF = fixture();
  const bound = bindAssetLock(boundF, bytes);
  rejectsLock('drift', boundF, new Uint8Array([...bound, 0x20]));
});

test('a bound declaration path absent from assetsBefore is missing', () => {
  const assets = declaredAssets(fixture());
  const extraBytes = assetLockBytes([...assets, { path: 'fonts/Extra.otf', size: 3, sha256: sha('9') }]);
  const extra = fixture();
  bindAssetLock(extra, extraBytes);
  rejectsLock('missing', extra, extraBytes);

  // Names are matched literally: a case variant is a declaration-only path.
  const variantBytes = assetLockBytes([assets[0], { ...assets[1], path: 'fonts/CAFÉ.otf' }]);
  const variant = fixture();
  bindAssetLock(variant, variantBytes);
  assert.equal(variant.capture.assetsBefore[1].path, 'fonts/Café.otf');
  rejectsLock('missing', variant, variantBytes);
});

test('a bound declaration drifts on orphan capture rows or row mismatches, and missing wins first', () => {
  const assets = declaredAssets(fixture());

  // Declaration covers both captured assets; capture has an extra orphan row.
  const orphan = fixture();
  orphan.capture.assetsBefore.push({ path: 'fonts/Extra.otf', size: 3, sha256: sha('9') });
  orphan.release.archive.fileMembers.push({ path: 'fonts/Extra.otf', size: 3, sha256: sha('9') });
  rejectsLock('drift', orphan, bindAssetLock(orphan, assetLockBytes(assets)));

  // Declaration omits a captured asset: the captured row is an orphan path.
  const subset = fixture();
  rejectsLock('drift', subset, bindAssetLock(subset, assetLockBytes([assets[0]])));

  // Same path, different size, then different digest.
  const sized = fixture();
  rejectsLock('drift', sized, bindAssetLock(sized, assetLockBytes([{ ...assets[0], size: 18 }, assets[1]])));
  const hashed = fixture();
  rejectsLock('drift', hashed, bindAssetLock(hashed, assetLockBytes([assets[0], { ...assets[1], sha256: sha('d') }])));

  // A declaration-only path outranks the orphan captured row: the declaration
  // lists 'fonts/Extra.otf' while capture still holds 'fonts/Café.otf'.
  const precedence = fixture();
  const precedenceBytes = assetLockBytes([assets[0], { path: 'fonts/Extra.otf', size: 3, sha256: sha('9') }]);
  rejectsLock('missing', precedence, bindAssetLock(precedence, precedenceBytes));
});

test('bound declarations leave the receipts and the lock bytes untouched', () => {
  const f = fixture();
  const bytes = bindAssetLock(f, assetLockBytes(declaredAssets(f)));
  const before = structuredClone(f);
  const bytesBefore = bytes.slice();
  freezeData(f);
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, bytes), passResult(f));
  assert.deepEqual(f, before);
  assert.deepEqual(bytes, bytesBefore);

  const drifted = fixture();
  const driftedBytes = bindAssetLock(drifted, assetLockBytes(declaredAssets(drifted)));
  drifted.capture.assetsBefore.push({ path: 'fonts/Extra.otf', size: 3, sha256: sha('9') });
  drifted.release.archive.fileMembers.push({ path: 'fonts/Extra.otf', size: 3, sha256: sha('9') });
  const driftedBefore = structuredClone(drifted);
  freezeData(drifted);
  assert.deepEqual(reconcileWithAssetLock(drifted.capture, drifted.ci, drifted.release, driftedBytes), { ok: false, code: 'drift' });
  assert.deepEqual(drifted, driftedBefore);
});

test('accepts lock bytes exactly at the 1 MiB bound', () => {
  const f = fixture();
  const body = assetLockBytes(declaredAssets(f));
  const padded = new Uint8Array(1024 * 1024);
  padded.set(body);
  padded.fill(0x20, body.length);
  assert.equal(padded.length, 1024 * 1024);
  bindAssetLock(f, padded);
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, padded), passResult(f));
});

// Packed releases: dist ships gzip transports plus asset-storage.json instead of
// the raw fonts/wasm members. The capture still records the raw locked identity,
// so the archive checks move into the storage witness (fifth argument).

const TRANSPORT_PATH = `packed-assets/wasm--compiler.wasm.${sha('a').slice(0, 16)}.gz.bin`;
const TRANSPORT_MEMBER = { path: TRANSPORT_PATH, size: 9, sha256: sha('a') };

/** @typedef {{ schema: 1, assets: Array<{path: string, rawSize: number, rawSha256: string, transport: {path: string, codec: 'gzip', size: number, sha256: string}}> }} StorageManifest */

/**
 * Pack the wasm fixture asset into a transport and keep the font raw, so one
 * receipt covers both archive branches. Returns the exact manifest bytes.
 * @param {Fixture} f
 * @param {StorageManifest} [storage]
 * @returns {Uint8Array}
 */
function packFixtureAssets(f, storage = {
  schema: 1,
  assets: [{
    path: 'wasm/compiler.wasm',
    rawSize: 17,
    rawSha256: sha('3'),
    transport: { path: TRANSPORT_PATH, codec: 'gzip', size: 9, sha256: sha('a') },
  }],
}) {
  const storageBytes = lockEncoder.encode(JSON.stringify(storage));
  f.release.archive.fileMembers = f.release.archive.fileMembers
    .filter((row) => row.path !== 'wasm/compiler.wasm')
    .concat([TRANSPORT_MEMBER, { path: 'asset-storage.json', size: storageBytes.length, sha256: digestBytes(storageBytes) }]);
  return storageBytes;
}

/** @param {Code} code @param {Fixture} f @param {unknown} lockBytes @param {unknown} storageBytes */
function rejectsPacked(code, f, lockBytes, storageBytes) {
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, lockBytes, storageBytes), { ok: false, code });
}

test('a packed archive binds the storage manifest and transports instead of raw members', () => {
  const f = fixture();
  const lockBytes = bindAssetLock(f, assetLockBytes(declaredAssets(f)));
  const storageBytes = packFixtureAssets(f);
  // Raw receipt rules cannot describe a packed archive: the captured raw rows are absent.
  assert.deepEqual(reconcile(f.capture, f.ci, f.release), { ok: false, code: 'missing' });
  // Without the storage witness the fifth argument is absent and the packed mode is not assumed.
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, lockBytes), { ok: false, code: 'missing' });
  const expected = passResult(f);
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, lockBytes, storageBytes), expected);
  // A Node Buffer is a Uint8Array view and must bind to the same digests.
  assert.deepEqual(
    reconcileWithAssetLock(f.capture, f.ci, f.release, Buffer.from(lockBytes), Buffer.from(storageBytes)),
    expected,
  );
  // Clone the receipt before each edit. In particular TRANSPORT_MEMBER is shared
  // by the fixture factory, so mutating it would poison subsequent cases.
  const members = f.release.archive.fileMembers;
  /** @param {typeof members} rows @param {Code} code @param {string} label */
  const check = (rows, code, label) => {
    const release = structuredClone(f.release);
    release.archive.fileMembers = rows;
    assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, release, lockBytes, storageBytes),
      { ok:false, code }, label);
  };
  for (const path of ['asset-storage.json', TRANSPORT_PATH]) {
    check(members.filter(row => row.path !== path), 'missing', path);
    for (const field of ['size', 'sha256']) {
      const rows = structuredClone(members);
      const member = rows.find(row => row.path === path);
      assert.ok(member);
      if (field === 'size') member.size++;
      else member.sha256 = sha('f');
      check(rows, 'drift', path + ' ' + field);
    }
  }
  check([...members, {path:'wasm/compiler.wasm', size:17, sha256:sha('3')}], 'duplicate', 'raw alongside packed');
  check([...members, {path:'packed-assets/extra.gz.bin', size:3, sha256:sha('b')}], 'drift', 'unlisted transport');
  assert.deepEqual(reconcileWithAssetLock(f.capture, f.ci, f.release, lockBytes, storageBytes), expected);
});

test('an invalid or non-byte storage witness is invalid', () => {
  const f = fixture();
  const lockBytes = bindAssetLock(f, assetLockBytes(declaredAssets(f)));
  const storageBytes = packFixtureAssets(f);
  const wrongRawSha = lockEncoder.encode(JSON.stringify({
    schema: 1,
    assets: [{
      path: 'wasm/compiler.wasm',
      rawSize: 17,
      rawSha256: sha('f'),
      transport: { path: TRANSPORT_PATH, codec: 'gzip', size: 9, sha256: sha('a') },
    }],
  }));
  const unknownPath = lockEncoder.encode(JSON.stringify({
    schema: 1,
    assets: [{
      path: 'fonts/Unknown.otf',
      rawSize: 17,
      rawSha256: sha('3'),
      transport: { path: TRANSPORT_PATH, codec: 'gzip', size: 9, sha256: sha('a') },
    }],
  }));
  const shared = new Uint8Array(new SharedArrayBuffer(storageBytes.length));
  shared.set(storageBytes);
  /** @type {Array<[string, unknown]>} */
  const cases = [
    ['invalid UTF-8 bytes', new Uint8Array([0x7b, 0xff])],
    ['zero-length view', new Uint8Array(0)],
    ['not a Uint8Array', '{"schema":1,"assets":[]}'],
    ['SharedArrayBuffer-backed view', shared],
    ['malformed JSON', lockEncoder.encode('{')],
    ['raw identity drift from the lock', wrongRawSha],
    ['undeclared locked path', unknownPath],
  ];
  for (const [label, bytes] of cases) {
    rejectsPacked('invalid', f, lockBytes, bytes);
  }
});

test('a packed archive still needs the capture rows bound to the lock by digest', () => {
  const f = fixture();
  const lockBytes = assetLockBytes(declaredAssets(f));
  const storageBytes = packFixtureAssets(f);
  // The storage witness is valid, but the capture was produced from another lock.
  rejectsPacked('drift', f, lockBytes, storageBytes);
});
