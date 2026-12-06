import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {createDocumentCompilePanel} from '../../src/features/typst-document/compile-panel.ts';

class SyntheticElement extends EventTarget {
  attributes = new Map();
  children = [];
  textContent = '';
  disabled = false;
  hidden = false;

  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

const source = '#include "chapter.typ"\n';
const chapter = '= Synthetic chapter\n';
const fire = (element, type = 'click') => element.dispatchEvent(new Event(type));

function fixture(t) {
  const blobs = [], handoff = [], services = [], requests = [];
  t.mock.method(URL, 'createObjectURL', blob => {
    const url = `blob:fake-range-${blobs.length + 1}`;
    blobs.push(blob);
    handoff.push(['create', url]);
    return url;
  });
  t.mock.method(URL, 'revokeObjectURL', url => handoff.push(['revoke', url]));
  const document = Object.assign(new EventTarget(), {
    body: {append: anchor => handoff.push(['append', anchor.href])},
    createElement: tag => tag !== 'a' ? new SyntheticElement() : {
      click() { handoff.push(['click', this.href, this.download]); },
      remove() { handoff.push(['remove', this.href]); },
    },
  });
  const edit = document.createElement('textarea');
  edit.value = source;
  const bytes = new TextEncoder().encode(chapter);
  const deps = Object.freeze([Object.freeze({
    path: 'chapter.typ', role: 'source', bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })]);
  let selectedDeps = deps;
  const create = () => {
    const service = {
      disposals: 0,
      dispose() { service.disposals++; },
      compilePng(input, options, signal, dependencies) {
        const {promise, resolve} = Promise.withResolvers();
        const request = {service, input, options, signal, dependencies, resolve, aborts: 0};
        // Neither abort nor disposal settles the fake. Only the test releases a reply.
        signal.addEventListener('abort', () => { request.aborts++; });
        requests.push(request);
        return promise;
      },
    };
    services.push(service);
    return service;
  };
  const panel = createDocumentCompilePanel(document, edit, () => 'draft.typ', () => true, create, () => selectedDeps);
  t.after(() => panel.close()); // Clear the panel's real idle timer even on assertion failure.
  const control = name => {
    const element = panel.element.children.find(child => child.attributes.has(`data-typst-document-${name}`));
    assert.ok(element, `missing panel control: ${name}`);
    return element;
  };
  return {
    edit, deps, bytes, blobs, handoff, services, requests,
    setDeps: value => { selectedDeps = value; },
    range: control('range'), scale: control('scale'), build: control('build-range'),
    stop: control('cancel-compile'), zip: control('range-zip'), status: control('compile-status'),
    expectRequests(expected) {
      assert.deepEqual(requests.map(({options}) => options), expected.map(([page, scale]) => ({page, scale})));
      for (const request of requests) {
        assert.equal(request.input, source);
        assert.equal(request.dependencies, deps, 'reuse the exact dependency selection');
      }
    },
    expectNoZip() {
      assert.equal(this.zip.disabled, true);
      // Synthetic events reach the handler even on a disabled control; assert it cannot hand off anything.
      fire(this.zip);
      assert.deepEqual(blobs, []);
      assert.deepEqual(handoff, []);
    },
  };
}

// Opaque authored PNG payloads: distinct byte tags, no encoder or decoder.
const pngBytes = (page, scale) => Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, page, scale);
async function releasePng(request, page, scale) {
  request.resolve({kind: 'success', diagnostics: [], page: {
    format: 'png', page, scale, pageCount: 9, width: page * 100, height: scale * 80,
    bytes: pngBytes(page, scale).buffer,
  }});
  await setImmediate(); // Let the released callback drive the next request or final panel state.
}

function storedEntries(payload) {
  const zip = Buffer.from(payload), entries = [];
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(zip.readUInt16LE(offset + 8), 0, 'fixture expects stored ZIP data');
    const size = zip.readUInt32LE(offset + 18), nameLength = zip.readUInt16LE(offset + 26);
    const nameEnd = offset + 30 + nameLength;
    const start = nameEnd + zip.readUInt16LE(offset + 28);
    entries.push([zip.toString('utf8', offset + 30, nameEnd), zip.subarray(start, start + size)]);
    offset = start + size;
  }
  assert.equal(zip.readUInt32LE(offset), 0x02014b50);
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt16LE(end + 10), entries.length);
  assert.equal(zip.readUInt32LE(end + 16), offset);
  return entries;
}

for (const abortVia of ['cancel button', 'range input']) {
  test(`PNG range panel: ${abortVia} aborts a partial run and a late reply cannot replace the next ZIP`, async t => {
    const f = fixture(t);
    f.range.value = '2-4';
    fire(f.range, 'input');
    f.scale.value = '1';
    fire(f.scale, 'change');
    assert.equal(f.build.disabled, false);
    fire(f.build);
    f.expectRequests([[2, 1]]);
    assert.match(f.status.textContent, /2–4/);
    assert.equal(f.stop.hidden, false);
    assert.equal(f.build.disabled, true);
    await releasePng(f.requests[0], 2, 1);
    const a = [[2, 1], [3, 1]];
    f.expectRequests(a);
    const late = f.requests[1];
    assert.equal(late.signal.aborted, false);
    assert.match(f.status.textContent, /1\/3/);
    f.expectNoZip();

    if (abortVia === 'cancel button') fire(f.stop);
    else {
      f.range.value = '5-7';
      fire(f.range, 'input');
    }
    assert.equal(f.status.textContent, abortVia === 'cancel button' ? '已取消编译。' : '');
    assert.equal(late.signal.aborted, true);
    assert.equal(late.aborts, 1);
    assert.equal(late.service.disposals, 1);
    assert.equal(f.stop.hidden, true);
    assert.equal(f.build.disabled, false);
    f.expectNoZip();

    f.range.value = ' 5 - 7 ';
    fire(f.range, 'input');
    f.scale.value = '3';
    fire(f.scale, 'change');
    await setImmediate();
    f.expectRequests(a); // Selection changes alone must not start rendering.
    assert.equal(f.services.length, 1);
    f.expectNoZip();

    fire(f.build);
    f.expectRequests([...a, [5, 3]]);
    assert.equal(f.services.length, 2);
    const fresh = f.requests[2];
    assert.notEqual(fresh.service, late.service);
    assert.match(f.status.textContent, /5–7/);
    assert.equal(f.stop.hidden, false);
    const b = [[5, 3], [6, 3], [7, 3]];
    for (const [index, [page, scale]] of b.entries()) {
      await releasePng(f.requests[a.length + index], page, scale);
      f.expectRequests([...a, ...b.slice(0, index + 2)]);
      if (index < b.length - 1) {
        assert.match(f.status.textContent, new RegExp(`${index + 1}/3`));
        f.expectNoZip();
      }
    }
    const ready = '已生成第 5–7 页 PNG ZIP；未下载。';
    assert.equal(f.status.textContent, ready);
    assert.equal(f.zip.disabled, false);

    await releasePng(late, 3, 1); // A's second success arrives after B owns the ready state.
    f.expectRequests([...a, ...b]); // In particular, never render A's page 4.
    assert.equal(late.aborts, 1);
    assert.equal(late.service.disposals, 1);
    assert.equal(fresh.signal.aborted, false);
    assert.equal(fresh.service.disposals, 0);
    assert.equal(f.build.disabled, false);
    assert.equal(f.stop.hidden, true);
    assert.equal(f.zip.disabled, false);
    assert.equal(f.status.textContent, ready);
    assert.deepEqual(f.handoff, []);
    assert.equal(f.edit.value, source);

    // Change values without clear-triggering DOM events to exercise the handoff's own guards.
    const expectBlocked = () => {
      fire(f.zip);
      assert.equal(f.status.textContent, ready);
      assert.deepEqual(f.handoff, []);
    };
    for (const notB of ['6-7', '5-6']) {
      f.range.value = notB;
      expectBlocked();
    }
    f.range.value = '5-7';
    f.scale.value = '2';
    expectBlocked();
    f.scale.value = '3';
    f.edit.value = `${source}// edited\n`;
    expectBlocked();
    f.edit.value = source;
    f.setDeps(Object.freeze([...f.deps])); // Equal contents are not the compiled selection identity.
    expectBlocked();
    f.setDeps(f.deps);

    fire(f.zip);
    assert.deepEqual(f.handoff, [
      ['create', 'blob:fake-range-1'], ['append', 'blob:fake-range-1'],
      ['click', 'blob:fake-range-1', 'draft-working-copy-p5-7-216dpi.zip'],
      ['remove', 'blob:fake-range-1'], ['revoke', 'blob:fake-range-1'],
    ]);
    assert.equal(f.blobs.length, 1);
    assert.equal(f.blobs[0].type, 'application/zip');
    const entries = storedEntries(await f.blobs[0].arrayBuffer());
    assert.deepEqual(entries.map(([name]) => name), ['page-05.png', 'page-06.png', 'page-07.png', 'pages.json']);
    for (const [index, [page, scale]] of b.entries()) {
      assert.deepEqual(entries[index][1], Buffer.from(pngBytes(page, scale)));
    }
    assert.deepEqual(JSON.parse(entries[3][1].toString('utf8')), {
      version: 1, first: 5, last: 7, pageCount: 9, pixelsPerPoint: 3,
      pages: [
        {page: 5, file: 'page-05.png', width: 500, height: 240},
        {page: 6, file: 'page-06.png', width: 600, height: 240},
        {page: 7, file: 'page-07.png', width: 700, height: 240},
      ],
    });
    assert.equal(f.edit.value, source);
    assert.equal(f.deps[0].bytes, f.bytes);
    assert.equal(new TextDecoder().decode(f.bytes), chapter);
    f.expectRequests([...a, ...b]);
  });
}
