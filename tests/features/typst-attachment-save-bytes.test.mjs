import test from 'node:test';
import assert from 'node:assert/strict';
import {
  openAttachmentSaveBytes,
  proposedAttachmentSaveByteLimit as limit,
} from '../../src/features/typst-document/attachment-save-bytes.ts';

const encode = text => new TextEncoder().encode(text);
const open = (bytes, byteLimit = limit) => {
  const base = openAttachmentSaveBytes(bytes, byteLimit);
  assert.equal(base.kind, 'base');
  return base;
};

test('BOM + mixed endings produce distinct exact bytes and an LF editor baseline', () => {
  const original = encode('\uFEFF一\r\n二\n三\r😀');
  const source = Buffer.concat([Buffer.of(0xff), original, Buffer.of(0xff)]);
  const base = open(source.subarray(1, -1));
  source.fill(0);
  assert.equal(base.editorBaseline, '一\n二\n三\n😀');
  assert.deepEqual(base.copyBaseBytes(), original);
  base.copyBaseBytes().fill(0);
  assert.deepEqual(base.copyBaseBytes(), original);
  assert.deepEqual(base.plan(base.editorBaseline), {kind: 'no-write'});

  const draft = base.editorBaseline + '改';
  const ask = base.plan(draft);
  assert.equal(ask.kind, 'needs-acknowledgment');
  assert.deepEqual(ask.disclosure, {removesBom: true, convertsLineEndings: 'mixed'});
  assert.equal('bytes' in ask, false);
  const acknowledgment = {accepted: true, request: ask.request};
  const ready = base.plan(draft, acknowledgment);
  assert.deepEqual(ready, {kind: 'ready', bytes: encode('一\n二\n三\n😀改')});
  ready.bytes.fill(0);
  assert.deepEqual(base.plan(draft, acknowledgment).bytes, encode(draft));
  assert.deepEqual(base.plan(base.editorBaseline, acknowledgment), {kind: 'no-write'});
  assert.deepEqual(base.copyBaseBytes(), original);
});

test('disclosure binds the exact draft and the particular opened snapshot', () => {
  const original = encode('\uFEFFold\r\n');
  const base = open(original);
  const ask = base.plan('new\n');
  assert.equal(ask.kind, 'needs-acknowledgment');
  assert.deepEqual(ask.disclosure, {removesBom: true, convertsLineEndings: 'crlf'});
  for (const acknowledgment of [
    undefined,
    {accepted: false, request: ask.request},
    {accepted: 1, request: ask.request},
    {accepted: true, request: {...ask.request}},
    {accepted: true},
  ]) assert.equal(base.plan('new\n', acknowledgment).kind, 'needs-acknowledgment');

  const accepted = {accepted: true, request: ask.request};
  const fresh = base.plan('NEW\n', accepted);
  assert.equal(fresh.kind, 'needs-acknowledgment');
  assert.equal(open(original).plan('new\n', accepted).kind, 'needs-acknowledgment');
  assert.deepEqual(base.plan('NEW\n', {accepted: true, request: fresh.request}),
    {kind: 'ready', bytes: encode('NEW\n')});
});

test('distinguishes CR, CRLF and BOM-only conversion; clean plans never request it', () => {
  for (const [source, baseline, disclosure] of [
    ['x\ry\r', 'x\ny\n', {removesBom: false, convertsLineEndings: 'cr'}],
    ['x\r\ny\r\n', 'x\ny\n', {removesBom: false, convertsLineEndings: 'crlf'}],
    ['\uFEFFx\n', 'x\n', {removesBom: true, convertsLineEndings: null}],
    ['\uFEFF', '', {removesBom: true, convertsLineEndings: null}],
  ]) {
    const base = open(encode(source));
    assert.equal(base.editorBaseline, baseline);
    assert.deepEqual(base.plan(baseline), {kind: 'no-write'});
    const plan = base.plan(baseline + 'x');
    assert.equal(plan.kind, 'needs-acknowledgment');
    assert.deepEqual(plan.disclosure, disclosure);
  }
  const base = open(encode('\uFEFF\uFEFFx'));
  assert.equal(base.editorBaseline, '\uFEFFx', 'only the initial signature is removed');
  assert.deepEqual(base.plan(base.editorBaseline), {kind: 'no-write'});
});

test('valid LF drafts serialize literally, including interior FEFF and decomposed Unicode', () => {
  const base = open(encode('😀\n'));
  assert.deepEqual(base.plan('😀\n'), {kind: 'no-write'}); // Exact bytes, also editor-clean.
  assert.deepEqual(open(encode('')).plan(''), {kind: 'no-write'});
  const draft = ' e\u0301\uFEFF\u0000\t😀  \n\n';
  assert.deepEqual(base.plan(draft), {kind: 'ready', bytes: Uint8Array.of(
    32, 101, 0xcc, 0x81, 0xef, 0xbb, 0xbf, 0, 9, 0xf0, 0x9f, 0x98, 0x80, 32, 32, 10, 10,
  )});
  assert.deepEqual(base.plan(''), {kind: 'ready', bytes: new Uint8Array()});
});

test('rejects malformed UTF-8 and drafts that cannot be encoded literally under the policy', () => {
  for (const bytes of [
    [0xff], [0xc0, 0xaf], [0xe2, 0x82], [0xe2, 0x28, 0xa1], [0xed, 0xa0, 0x80],
    [0xf4, 0x90, 0x80, 0x80], [0xef, 0xbb, 0xbf, 0x80],
  ]) assert.deepEqual(openAttachmentSaveBytes(Uint8Array.from(bytes), limit), {kind: 'invalid-utf8'});
  const base = open(encode('a\r\n'));
  for (const text of ['\ud800', 'a\udfff', '\udc00\ud800', '\uFEFFb', 'b\r', 'b\r\n']) {
    assert.deepEqual(base.plan(text), {kind: 'invalid-draft'});
  }
});

test('validates the caller limit and enforces it on actual input and output bytes', () => {
  assert.equal(limit, 256 * 1024);
  const atLimit = '😀'.repeat(limit / 4);
  const base = open(encode(atLimit));
  assert.equal(base.copyBaseBytes().length, limit);
  assert.deepEqual(base.plan(atLimit), {kind: 'no-write'});
  assert.deepEqual(base.plan(atLimit + 'x'), {kind: 'too-large'});
  assert.deepEqual(base.plan('x'.repeat(limit + 1)), {kind: 'too-large'});
  assert.deepEqual(open(encode('a')).plan(atLimit), {kind: 'ready', bytes: encode(atLimit)});
  assert.deepEqual(openAttachmentSaveBytes(encode(atLimit + 'x'), limit), {kind: 'too-large'});
  assert.deepEqual(openAttachmentSaveBytes(Uint8Array.of(0xff, 0xff), 1), {kind: 'too-large'});
  assert.deepEqual(open(encode('a'), 1).plan('¢'), {kind: 'too-large'});
  assert.deepEqual(open(encode('a'), 1).plan('b'), {kind: 'ready', bytes: encode('b')});
  for (const invalid of [undefined, '3', 0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(openAttachmentSaveBytes(new Uint8Array(), invalid), {kind: 'invalid-limit'});
  }
});
