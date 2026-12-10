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

/** @param {Code} code @param {Receipts} inputs */
function rejects(code, inputs) {
  // Exact shape: no archive/artifact ID, path, digest, or free-form diagnostic.
  assert.deepEqual(reconcile(...inputs), { ok: false, code });
}

/** @param {unknown} value */
function freezeData(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
}

/** @param {string} name @param {Code} code @param {(f: Fixture) => void} mutate */
function control(name, code, mutate) {
  test(name, () => {
    const f = fixture();
    mutate(f);
    const before = structuredClone(f);
    freezeData(f);
    rejects(code, receipts(f));
    assert.deepEqual(f, before);
  });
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

control('invalid capture digest', 'invalid', ({ capture }) => { capture.bunLock = sha('A'); });
control('invalid P0 lock digest', 'invalid', ({ ci }) => { ci.inputs.assetLock = 'x'; });
control('invalid P0 entry digest', 'invalid', ({ ci }) => { ci.artifact.entry = sha('e') + '\n'; });
control('invalid archive digest', 'invalid', ({ release }) => { release.archive.sha256 = sha('z'); });
control('invalid member digest', 'invalid', ({ release }) => { release.archive.fileMembers[0].sha256 = ''; });
control('unknown output stage', 'invalid', ({ capture }) => { capture.outputs[0].stage = 'main'; });
control('known stage at the other prescribed path', 'invalid', ({ capture }) => { capture.outputs[0].path = 'typst-worker.mjs'; });
control('case variant is not the prescribed output path', 'invalid', ({ capture }) => { capture.outputs[0].path = 'INDEX.js'; });

for (const size of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, '17']) {
  test(`invalid member size: ${size} (${typeof size})`, () => {
    const { capture, ci, release } = fixture();
    rejects('invalid', [{ ...capture, assetsBefore: [{ ...capture.assetsBefore[0], size }] }, ci, release]);
  });
}

for (const path of [
  '', '/root.bin', '//server/asset.bin', 'C:asset.bin', 'C:/asset.bin', 'assets\\file', 'assets/',
  'assets//file', './assets/file', 'assets/../file', 'assets\u0000/file', 'assets/evil\nfile', 'file\ud800',
  'assets/file?raw', 'assets/file#id', 'https://example.test/file', 'assets./file',
]) {
  test(`invalid receipt path: ${JSON.stringify(path)}`, () => {
    const { capture, ci, release } = fixture();
    capture.assetsBefore[0].path = path;
    rejects('invalid', [capture, ci, release]);
    capture.assetsBefore[0].path = 'wasm/compiler.wasm';
    release.archive.fileMembers[2].path = path;
    rejects('invalid', [capture, ci, release]);
  });
}

control('UTF-8 ZIP name length bound', 'invalid', ({ release }) => {
  release.archive.fileMembers[4].path = 'é'.repeat(32768);
});
control('asset lock row bound', 'invalid', ({ capture }) => {
  capture.assetsBefore = Array.from({ length: 513 }, () => capture.assetsBefore[0]);
});
control('ZIP file-member row bound', 'invalid', ({ release }) => {
  release.archive.fileMembers = Array.from({ length: 257 }, () => release.archive.fileMembers[0]);
});

for (const stage of fixture().capture.outputs.map((row) => row.stage)) {
  control(`missing ${stage}`, 'missing', ({ capture }) => {
    capture.outputs = capture.outputs.filter((row) => row.stage !== stage);
  });
  control(`duplicate ${stage}`, 'duplicate', ({ capture }) => {
    capture.outputs.push(capture.outputs.find((row) => row.stage === stage) ?? assert.fail('fixture stage missing'));
  });
  control(`${stage} size drifts`, 'drift', ({ capture }) => {
    const row = capture.outputs.find((row) => row.stage === stage) ?? assert.fail('fixture stage missing');
    row.size++;
  });
  control(`${stage} SHA-256 drifts`, 'drift', ({ capture }) => {
    const row = capture.outputs.find((row) => row.stage === stage) ?? assert.fail('fixture stage missing');
    row.sha256 = sha('f');
  });
}

control('no captured assets', 'missing', ({ capture }) => { capture.assetsBefore = []; });
control('no archive members', 'missing', ({ release }) => { release.archive.fileMembers = []; });
for (const path of ['index.js', 'typst-worker.mjs', 'wasm/compiler.wasm', 'fonts/Café.otf']) {
  control(`missing archive member: ${path}`, 'missing', ({ release }) => {
    release.archive.fileMembers = release.archive.fileMembers.filter((row) => row.path !== path);
  });
}
control('case folding is not used for lookup', 'missing', ({ release }) => { release.archive.fileMembers[3].path = 'fonts/CAFÉ.otf'; });
control('parent directories are not stripped for lookup', 'missing', ({ release }) => { release.archive.fileMembers[0].path = 'dist/index.js'; });
control('percent escapes are not decoded for lookup', 'missing', ({ release }) => { release.archive.fileMembers[0].path = '%69ndex.js'; });
control('a lone decomposed spelling is not canonical even when its NFC counterpart is in the other receipt', 'invalid', ({ release }) => {
  release.archive.fileMembers[3].path = 'fonts/Cafe\u0301.otf';
});

for (const [kind, name] of [
  ['identical', 'fonts/Café.otf'],
  ['case', 'fonts/CAFÉ.otf'],
  ['NFC', 'fonts/Cafe\u0301.otf'],
  ['case and NFC', 'fonts/CAFE\u0301.otf'],
]) {
  control(`duplicate asset path (${kind})`, 'duplicate', ({ capture }) => {
    capture.assetsBefore.unshift({ ...capture.assetsBefore[1], path: name });
  });
  control(`duplicate archive path (${kind})`, 'duplicate', ({ release }) => {
    release.archive.fileMembers.push({ ...release.archive.fileMembers[3], path: name });
  });
}

control('ambiguous Unicode alias for the prescribed Worker member', 'duplicate', ({ release }) => {
  release.archive.fileMembers.unshift({ ...release.archive.fileMembers[1], path: 'typst-worKer.mjs' });
});
control('P0 entry digest drifts despite agreeing output and member rows', 'drift', ({ ci }) => { ci.artifact.entry = sha('f'); });
control('P0 worker digest drifts despite agreeing Worker stages and member row', 'drift', ({ ci }) => { ci.artifact.worker = sha('f'); });
control('main archive member size drifts', 'drift', ({ release }) => { release.archive.fileMembers[0].size++; });
control('Worker archive member size drifts', 'drift', ({ release }) => { release.archive.fileMembers[1].size++; });
control('Worker stages agree with each other but not with the archive and P0', 'drift', ({ ci, release }) => {
  release.archive.fileMembers[1].sha256 = ci.artifact.worker = sha('f');
});
control('first asset size drifts without changing its name or digest', 'drift', ({ capture }) => { capture.assetsBefore[0].size++; });
control('later asset digest drifts without changing its name or size', 'drift', ({ release }) => { release.archive.fileMembers[3].sha256 = sha('f'); });
control('asset-lock digest drifts despite identical asset/member rows', 'drift', ({ ci }) => { ci.inputs.assetLock = sha('f'); });
control('raw ZIP digest drifts despite identical inventory', 'drift', ({ release }) => { release.archive.sha256 = sha('f'); });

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
  // Storage declaration row order is not significant; the archive is.
  const reversed = fixture();
  const reversedLock = bindAssetLock(reversed, assetLockBytes(declaredAssets(reversed)));
  const reversedStorage = lockEncoder.encode(JSON.stringify({
    schema: 1,
    assets: [{
      path: 'wasm/compiler.wasm',
      rawSize: 17,
      rawSha256: sha('3'),
      transport: { path: TRANSPORT_PATH, codec: 'gzip', size: 9, sha256: sha('a') },
    }],
  }));
  reversed.release.archive.fileMembers = reversed.release.archive.fileMembers
    .filter((row) => row.path !== 'wasm/compiler.wasm')
    .concat([TRANSPORT_MEMBER, { path: 'asset-storage.json', size: reversedStorage.length, sha256: digestBytes(reversedStorage) }]);
  assert.deepEqual(reconcileWithAssetLock(reversed.capture, reversed.ci, reversed.release, reversedLock, reversedStorage), passResult(reversed));
});

test('a packed archive without asset-storage.json in the archive is missing', () => {
  const f = fixture();
  const lockBytes = bindAssetLock(f, assetLockBytes(declaredAssets(f)));
  const storageBytes = packFixtureAssets(f);
  f.release.archive.fileMembers = f.release.archive.fileMembers.filter((row) => row.path !== 'asset-storage.json');
  rejectsPacked('missing', f, lockBytes, storageBytes);
});

test('a packed archive whose storage member bytes drift is drift', () => {
  const f = fixture();
  const lockBytes = bindAssetLock(f, assetLockBytes(declaredAssets(f)));
  const storageBytes = packFixtureAssets(f);
  const member = f.release.archive.fileMembers.find((row) => row.path === 'asset-storage.json');
  assert.ok(member);
  member.sha256 = sha('f');
  rejectsPacked('drift', f, lockBytes, storageBytes);

  const sized = fixture();
  const sizedLock = bindAssetLock(sized, assetLockBytes(declaredAssets(sized)));
  const sizedBytes = packFixtureAssets(sized);
  const sizedMember = sized.release.archive.fileMembers.find((row) => row.path === 'asset-storage.json');
  assert.ok(sizedMember);
  sizedMember.size += 1;
  rejectsPacked('drift', sized, sizedLock, sizedBytes);
});

test('a packed archive whose transport is missing or drifts is rejected', () => {
  const missing = fixture();
  const missingLock = bindAssetLock(missing, assetLockBytes(declaredAssets(missing)));
  const missingStorage = packFixtureAssets(missing);
  missing.release.archive.fileMembers = missing.release.archive.fileMembers.filter((row) => row.path !== TRANSPORT_PATH);
  rejectsPacked('missing', missing, missingLock, missingStorage);

  const shaDrift = fixture();
  const shaDriftLock = bindAssetLock(shaDrift, assetLockBytes(declaredAssets(shaDrift)));
  const shaDriftStorage = packFixtureAssets(shaDrift);
  const shaDriftMember = shaDrift.release.archive.fileMembers.find((row) => row.path === TRANSPORT_PATH);
  assert.ok(shaDriftMember);
  shaDriftMember.sha256 = sha('f');
  rejectsPacked('drift', shaDrift, shaDriftLock, shaDriftStorage);

  const sizeDrift = fixture();
  const sizeDriftLock = bindAssetLock(sizeDrift, assetLockBytes(declaredAssets(sizeDrift)));
  const sizeDriftStorage = packFixtureAssets(sizeDrift);
  const sizeDriftMember = sizeDrift.release.archive.fileMembers.find((row) => row.path === TRANSPORT_PATH);
  assert.ok(sizeDriftMember);
  sizeDriftMember.size += 1;
  rejectsPacked('drift', sizeDrift, sizeDriftLock, sizeDriftStorage);
});

test('shipping both the raw asset and its transport is duplicate', () => {
  const f = fixture();
  const lockBytes = bindAssetLock(f, assetLockBytes(declaredAssets(f)));
  const storageBytes = packFixtureAssets(f);
  // Re-add the raw member the packed layout removed.
  f.release.archive.fileMembers.push({ path: 'wasm/compiler.wasm', size: 17, sha256: sha('3') });
  rejectsPacked('duplicate', f, lockBytes, storageBytes);
});

test('an undeclared packed-assets member is drift', () => {
  const f = fixture();
  const lockBytes = bindAssetLock(f, assetLockBytes(declaredAssets(f)));
  const storageBytes = packFixtureAssets(f);
  f.release.archive.fileMembers.push({ path: 'packed-assets/extra.gz.bin', size: 3, sha256: sha('b') });
  rejectsPacked('drift', f, lockBytes, storageBytes);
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
