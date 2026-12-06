import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { buildPortableZip } from '../../../src/features/formula-export/portable-zip.ts';

const entry = (path, data = new Uint8Array()) => ({ path, data });

function decode(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (p) => view.getUint16(p, true);
  const u32 = (p) => view.getUint32(p, true);
  const end = bytes.length - 22;
  assert.equal(u32(end), 0x06054b50);
  assert.equal(u32(end + 4), 0);
  assert.equal(u16(end + 8), u16(end + 10));
  const count = u16(end + 10);
  const start = u32(end + 16);
  assert.equal(start + u32(end + 12), end);
  assert.equal(u16(end + 20), 0);
  let central = start;
  let nextLocal = 0;
  const result = [];
  for (let i = 0; i < count; i++) {
    assert.equal(u32(central), 0x02014b50);
    assert.equal(u16(central + 4), 20);
    const local = u32(central + 42);
    assert.equal(local, nextLocal);
    assert.equal(u32(local), 0x04034b50);
    assert.equal(u32(local + 4), 20 | (0x0800 << 16));
    assert.equal(u32(local + 8), 0); // STORE and midnight
    assert.equal(u16(local + 12), 0x21);
    assert.deepEqual(bytes.slice(local + 4, local + 28), bytes.slice(central + 6, central + 30));
    assert.equal(u32(central + 30), 0); // no extra or comment
    assert.equal(u16(central + 34), 0);
    assert.equal(u16(local + 28), 0);
    const length = u16(local + 26);
    const name = bytes.slice(local + 30, local + 30 + length);
    assert.deepEqual(name, bytes.slice(central + 46, central + 46 + length));
    const size = u32(local + 18);
    assert.equal(size, u32(local + 22));
    nextLocal = local + 30 + length + size;
    const data = bytes.slice(local + 30 + length, nextLocal);
    assert.equal(u32(local + 14), crc32(data));
    result.push(entry(new TextDecoder('utf-8', { fatal: true }).decode(name), data));
    central += 46 + length;
  }
  assert.equal(nextLocal, start);
  assert.equal(central, end);
  return result;
}

test('writes deterministic ZIP32 STORE records and CRCs for empty, Unicode and binary entries', () => {
  const entries = [entry('index.html'), entry('资源/公式😀.svg', Uint8Array.from({ length: 70_000 }, (_, i) => i % 256))];
  const first = buildPortableZip(entries);
  assert.deepEqual(decode(first), entries);
  assert.deepEqual(buildPortableZip(entries), first);
  assert.deepEqual(decode(buildPortableZip([])), []);
});

test('rejects unsafe names, path collisions and ZIP32 limits', () => {
  for (const path of ['', '/a', '../a', './a', 'a/../b', 'a//b', 'a/', 'a\\b', 'C:a', 'x\0y', 'x\ny', 'aux.txt', 'a. ', '\ud800']) {
    assert.throws(() => buildPortableZip([entry(path)]), /Invalid portable ZIP path/);
  }
  assert.throws(() => buildPortableZip([entry('a'), entry('a')]), /Duplicate/);
  assert.throws(() => buildPortableZip([entry('É'), entry('e\u0301')]), /Duplicate/);
  assert.throws(() => buildPortableZip([entry('a/b'), entry('a-'), entry('A')]), /Conflicting/);
  assert.throws(() => buildPortableZip([entry('界'.repeat(21_846))]), /too long/);
  assert.throws(() => buildPortableZip(new Array(65_535)), /Too many/);
  assert.throws(() => buildPortableZip([entry('a', new Uint8Array(128 * 1024 * 1024))]), /128 MiB/);
});

test('checks abort before inspecting entries and periodically during writing', () => {
  const reason = new Error('cancelled');
  const neverRead = { get length() { assert.fail('read entries before abort'); } };
  assert.throws(() => buildPortableZip(neverRead, AbortSignal.abort(reason)), (error) => error === reason);
  const controller = new AbortController();
  const data = new Uint8Array(200_000);
  const subarray = data.subarray.bind(data);
  data.subarray = (start, end) => {
    assert.equal(start, 0, 'should abort before processing the next block');
    controller.abort(reason);
    return subarray(start, end);
  };
  assert.throws(() => buildPortableZip([entry('a', data)], controller.signal), (error) => error === reason);
});
