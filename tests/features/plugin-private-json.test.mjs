import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { readPluginPrivateJson, privateSettingsMaxBytes } from '../../src/features/resources/plugin-private-json.ts';

const plugin = 'siyuan-typst';
const timeoutReason = () => new DOMException('controlled timeout', 'TimeoutError');
const encode = text => new TextEncoder().encode(text);

function controlledTimeout(t) {
  const controller = new AbortController();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => controller.signal);
  return { controller, timeout };
}

test('the request timeout cancels a stalled body once and releases its reader without waiting for cancel', async t => {
  const { controller } = controlledTimeout(t);
  const started = Promise.withResolvers();
  const cancelReasons = [];
  const response = new Response(new ReadableStream({
    pull() { started.resolve(); return new Promise(() => {}); },
    cancel(reason) { cancelReasons.push(reason); return new Promise(() => {}); },
  }, { highWaterMark: 0 }));
  const read = readPluginPrivateJson(async (_path, { signal }) => {
    assert.equal(signal, controller.signal);
    return response; // The transport intentionally ignores abort.
  }, plugin, 'settings.json');
  const settled = read.then(data => ({ data }), error => ({ error }));
  await started.promise;
  assert.equal(response.body.locked, true);
  const reason = timeoutReason();
  controller.abort(reason);
  // Check progress before awaiting the result so the unfixed reader fails rather than hanging.
  await nextTurn();
  assert.deepEqual(cancelReasons, [reason]);
  assert.equal(response.body.locked, false);
  assert.equal((await settled).error, reason);
});

test('invalid split UTF-8 cancels an open body and preserves the exact decoder error', async t => {
  controlledTimeout(t);
  const decode = TextDecoder.prototype.decode;
  let decoderError;
  t.mock.method(TextDecoder.prototype, 'decode', function (...args) {
    try { return decode.apply(this, args); }
    catch (error) { decoderError = error; throw error; }
  });
  const cancelReasons = [];
  let pulls = 0;
  const response = new Response(new ReadableStream({
    pull(stream) {
      stream.enqueue(Uint8Array.from(pulls++ === 0 ? [0xe2, 0x82] : [0x28]));
    },
    cancel(reason) { cancelReasons.push(reason); throw new Error('cleanup failure'); },
  }, { highWaterMark: 0 }));
  await assert.rejects(readPluginPrivateJson(async () => response, plugin, 'settings.json'), error => {
    assert.equal(error.code, 'ERR_ENCODING_INVALID_ENCODED_DATA');
    return error === decoderError;
  });
  assert.equal(pulls, 2);
  assert.deepEqual(cancelReasons, [decoderError]);
  assert.equal(response.body.locked, false);
});

test('abort at the end of a partial body forbids parsing even a valid JSON prefix', async t => {
  const { controller } = controlledTimeout(t);
  const reason = timeoutReason();
  const prefix = '{"validPrefixOnly":true}';
  const parse = t.mock.method(JSON, 'parse');
  let first = true;
  const response = new Response(new ReadableStream({
    pull(stream) {
      if (first) {
        first = false;
        stream.enqueue(encode(prefix));
      } else {
        stream.close(); // Resolve the pending read as done before the timeout is observed.
        controller.abort(reason);
      }
    },
  }, { highWaterMark: 0 }));
  await assert.rejects(readPluginPrivateJson(async () => response, plugin, 'settings.json'), error => error === reason);
  assert.equal(parse.mock.calls.some(call => call.arguments[0] === prefix), false);
  assert.equal(response.body.locked, false);
});

test('a late response is cancelled without reading, but abort does not race the request', async t => {
  const { controller } = controlledTimeout(t);
  const request = Promise.withResolvers();
  const reason = timeoutReason();
  const cancelReasons = [];
  let pulls = 0;
  const response = new Response(new ReadableStream({
    pull(stream) { pulls++; stream.enqueue(encode('{}')); stream.close(); },
    cancel(error) { cancelReasons.push(error); },
  }, { highWaterMark: 0 }));
  let settled = false;
  const read = readPluginPrivateJson(() => request.promise, plugin, 'settings.json');
  const outcome = read.then(data => ({ data }), error => ({ error })).finally(() => { settled = true; });
  controller.abort(reason);
  await nextTurn();
  assert.equal(settled, false);
  request.resolve(response);
  assert.equal((await outcome).error, reason);
  assert.equal(pulls, 0);
  assert.deepEqual(cancelReasons, [reason]);
  assert.equal(response.body.locked, false);
});

test('a pre-aborted timeout stops before dispatching the fake request', async t => {
  const { controller } = controlledTimeout(t);
  const request = t.mock.fn(async () => Response.json({}));
  const reason = timeoutReason();
  controller.abort(reason);
  await assert.rejects(readPluginPrivateJson(request, plugin, 'settings.json'), error => error === reason);
  assert.equal(request.mock.callCount(), 0);
});

test('healthy split Unicode preserves the request contract and per-file timeout budgets', async t => {
  const { controller, timeout } = controlledTimeout(t);
  const data = { title: 'é研究😀' };
  const bytes = encode(JSON.stringify(data));
  for (const [file, milliseconds] of [
    ['settings.json', 5000], ['snippet-preferences.json', 5000], ['presets.json', 5000],
    ['packages.json', 12000], ['fonts.json', 12000],
  ]) {
    const response = new Response(new ReadableStream({
      start(stream) {
        for (const byte of bytes) stream.enqueue(Uint8Array.of(byte));
        stream.close();
      },
    }));
    const request = t.mock.fn(async (path, init) => {
      assert.equal(path, '/api/file/getFile');
      assert.deepEqual(init, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        redirect: 'error', cache: 'no-store', signal: controller.signal,
        body: JSON.stringify({ path: `/data/storage/petal/${plugin}/${file}` }),
      });
      return response;
    });
    assert.deepEqual(await readPluginPrivateJson(request, plugin, file), { missing: false, data });
    assert.equal(request.mock.callCount(), 1);
    assert.deepEqual(timeout.mock.calls.at(-1).arguments, [milliseconds]);
    assert.equal(response.body.locked, false);
  }
});

test('explicit absence remains status- and file-dependent, after response validation', async t => {
  controlledTimeout(t);
  const absent = { code: 404, msg: 'absent' };
  const read = (file, status, data = absent) => readPluginPrivateJson(async () => Response.json(data, { status }), plugin, file);
  for (const status of [202, 404]) assert.deepEqual(await read('settings.json', status), { missing: true });
  for (const file of ['snippet-preferences.json', 'presets.json']) assert.deepEqual(await read(file, 200), { missing: true });
  for (const file of ['settings.json', 'packages.json', 'fonts.json']) {
    assert.deepEqual(await read(file, 200), { missing: false, data: absent });
  }
  await assert.rejects(read('settings.json', 500), { message: 'Private file read not confirmed' });
  await assert.rejects(read('settings.json', 404, { code: 404, msg: null }), { message: 'Private file read not confirmed' });
  await assert.rejects(readPluginPrivateJson(async () => new Response('{', { status: 404 }), plugin, 'settings.json'), SyntaxError);
  await assert.rejects(readPluginPrivateJson(async () => new Response(null, { status: 404 }), plugin, 'settings.json'),
    { message: 'Missing private file response' });
});

test('the declared and actual size limits still win over an explicit absence envelope', async t => {
  controlledTimeout(t);
  let cancelled = 0;
  const envelope = JSON.stringify({ code: 404, msg: 'absent' });
  for (const declared of [true, false]) {
    const response = new Response(new ReadableStream({
      start(stream) { stream.enqueue(encode(declared ? envelope : envelope.padEnd(privateSettingsMaxBytes + 1))); },
      cancel() { cancelled++; },
    }), { status: 404, headers: declared ? { 'content-length': String(privateSettingsMaxBytes + 1) } : {} });
    await assert.rejects(readPluginPrivateJson(async () => response, plugin, 'settings.json'),
      { message: 'Private file is too large' });
    assert.equal(response.body.locked, false);
  }
  assert.equal(cancelled, 2);
});
