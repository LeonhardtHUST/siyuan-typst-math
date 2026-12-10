import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { packageDocumentExport } from '../../../src/features/formula-export/document-export-files.ts';
import { captureExportSnapshot } from '../../../src/features/formula-export/document-export-job.ts';
import { prepareNotePdfSource, readGeneratedNotePdf } from '../../../src/features/formula-export/note-pdf-source.ts';

const html = 'http://www.w3.org/1999/xhtml';
const math = 'http://www.w3.org/1998/Math/MathML';
const svg = 'http://www.w3.org/2000/svg';
const xmlns = 'http://www.w3.org/2000/xmlns/';
const live = () => new AbortController().signal;
const text = value => ({nodeType: 3, nodeValue: value, data: value, textContent: value, childNodes: []});
function element(namespaceURI, localName, attrs, ...content) {
  const values = new Map(Object.entries(attrs));
  const childNodes = content.map(child => typeof child === 'string' ? text(child) : child);
  return { nodeType: 1, namespaceURI, localName, childNodes,
    get textContent() { return childNodes.map(child => child.textContent).join(''); },
    get attributes() { return Array.from(values, ([name, value]) => ({name, localName: name, value, namespaceURI: name === 'xmlns' ? xmlns : null})); },
    getAttribute: name => values.get(name) ?? null,
    hasAttribute: name => values.has(name),
    setAttribute: (name, value) => values.set(name, value),
    setAttributeNS: (_namespace, name, value) => values.set(name, value),
    appendChild: node => childNodes.push(node),
  };
}
const h = (...args) => element(html, ...args);
const m = (...args) => element(math, ...args);
const s = (...args) => element(svg, ...args);
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function serialize(node) {
  if (node.nodeType === 3) return escape(node.data);
  const attrs = node.attributes.map(({name, value}) => ` ${name}="${escape(value)}"`).join('');
  return `<${node.localName}${attrs}>${node.childNodes.map(serialize).join('')}</${node.localName}>`;
}

// Data-only fixture DOM. The integration smoke uses Chromium's actual parser;
// here the only permitted operation is a template sink with our artifact bytes.
function inertDocument(handle, onAssign = () => {}) {
  return { createElement(tag) {
    assert.equal(tag, 'template');
    let contents;
    return {set innerHTML(value) { onAssign(value); contents = {children: handle(value)}; },
      get content() { assert.ok(contents); return contents; }};
  } };
}
function top(title, mainChildren, extra = []) {
  return [h('title', {}, title), h('style', {}, 'NOT NOTE CONTENT'), h('main', {}, ...mainChildren), ...extra];
}
async function proceed(artifact, tree, signal = live()) {
  const actual = await artifact.blob.text();
  return prepareNotePdfSource(inertDocument(value => {
    assert.equal(value, actual);
    return typeof tree === 'function' ? tree(value) : tree;
  }), artifact, signal);
}
async function packageFixture({title = 'Fixture', parts = [], assets = [], formulas = [], images = [], issues = [], loadAsset, format = 'portable'} = {}) {
  const snapshot = captureExportSnapshot({docId: 'fixture', title, formulas});
  const rows = snapshot.formulas.map((formula, i) => ({formula, imageKey: images[i]?.key ?? null}));
  return packageDocumentExport({snapshot, parts, assets, issues}, {snapshot, rows, images, failures: [],
    stats: {total: formulas.length, failed: 0, rendered: images.length, reused: 0}}, {signal: live(), format, loadAsset});
}

const noDom = { createElement() { assert.fail('must reject before creating even an inert template'); } };
test('only branded portable artifacts reach the inert template, and only private receipts can be read', async () => {
  const artifact = await packageFixture();
  const forged = {...artifact, blob: new Blob(['<img src="https://example.invalid/">'])};
  for (const input of [forged, await packageFixture({format: 'compact'})]) {
    await assert.rejects(prepareNotePdfSource(noDom, input, live()), {code: 'context'});
  }
  const control = new AbortController(); control.abort();
  await assert.rejects(prepareNotePdfSource(noDom, artifact, control.signal), {name: 'AbortError'});
  const receipt = await proceed(artifact, top('Fixture', []));
  assert.equal(receipt.filename, 'Fixture-math.pdf');
  assert.deepEqual(Object.keys(receipt).sort(), ['filename', 'report']);
  assert.ok(Object.isFrozen(receipt));
  assert.ok(Object.isFrozen(receipt.report));
  for (const fake of [null, 9, {...receipt}, Object.create(receipt), new Proxy(receipt, {})]) {
    assert.equal(readGeneratedNotePdf(fake), null);
  }
  assert.ok(Object.isFrozen(readGeneratedNotePdf(receipt)));
});

test('notes are structured and all authored Typst-like text stays inside typed literals', async () => {
  const injection = `title \\" ] #panic("marker") #image("external.png") $ x $ [unsafe]`;
  const code = `${injection}\t\n  研究`;
  const blocks = [h('h2', {}, 'Heading'), h('p', {align: 'right'}, 'before ', h('strong', {}, injection), h('em', {}, ' accented'), h('br', {}),
    h('a', {href: 'https://never.invalid/secret'}, 'visible anchor label')), h('pre', {}, h('code', {}, code)),
  h('blockquote', {}, h('p', {}, 'A quote')), h('ol', {start: '3'}, h('li', {}, 'Item', h('ul', {}, h('li', {}, 'Nested')))),
  h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Column A'), h('th', {}, 'Column B'))),
    h('tbody', {}, h('tr', {}, h('td', {}, 'first'), h('td', {}, 'second')))), h('details', {}, h('summary', {}, 'Fold'), 'Expanded text')];
  const original = {id: 'markup-42', code: 'unsupported-embed'};
  const artifact = await packageFixture({title: injection, parts: blocks.map(serialize), issues: [original]});
  const receipt = await proceed(artifact, top(injection, blocks, [h('section', {}, 'EXCLUDED EXPORT REPORT')]));
  const {source, resources} = readGeneratedNotePdf(receipt);
  assert.match(source, /#heading\(level: 2\)\[#text\("Heading"\)\]/);
  assert.match(source, /#strong\[|#emph\[/);
  assert.match(source, /#raw\(.*\\u\{9\}\\u\{a\}  研究", block: true\)/);
  assert.match(source, /#quote\(block: true, quotes: false\)\[#par\[/);
  assert.match(source, /#enum\(start: 3,|#list\(/);
  assert.match(source, /#table\(columns: \(1fr, 1fr, \),[\s\S]*#text\("second"\)/);
  assert.match(source, /visible anchor label/);
  assert.match(source, /Expanded text/);
  assert.doesNotMatch(source, /never\.invalid|export-report|EXCLUDED EXPORT REPORT|NOT NOTE CONTENT/);
  // Strip only complete Typst string literals. The injected tokens must not be
  // found in the remaining code, even for backslash-quote and bracket sequences.
  const outsideStrings = source.replace(/"(?:[^"\\]|\\(?:["\\]|u\{[0-9a-f]+\}))*"/g, '""');
  assert.doesNotMatch(outsideStrings, /#panic|#image\(""\)|\$|unsafe|external\.png/);
  assert.equal(resources.length, 0);
  assert.deepEqual(artifact.report.failures, [original]);
  assert.deepEqual(receipt.report.failures.map(x => x.code), [original.code, 'pdf-layout-attributes', 'pdf-link-as-text',
    'pdf-element-as-content', 'pdf-element-as-content']);
});

test('tables with unsupported spans or dimensions preserve cells and all following text with explicit loss', async () => {
  const spanned = h('table', {}, h('tbody', {}, h('tr', {}, h('td', {colspan: '2'}, 'span text'), h('td', {}, 'other cell'))));
  const wide = h('table', {}, h('tbody', {}, h('tr', {}, ...Array.from({length: 9}, (_, i) => h('td', {}, `cell-${i + 1}`)))));
  const end = h('p', {}, 'END OF NOTE');
  const artifact = await packageFixture({parts: [spanned, wide, end].map(serialize)});
  const receipt = await proceed(artifact, top('Fixture', [spanned, wide, end]));
  const {source} = readGeneratedNotePdf(receipt);
  assert.doesNotMatch(source, /#table\(/);
  assert.match(source, /span text[\s\S]+other cell[\s\S]+cell-9[\s\S]+END OF NOTE/);
  assert.deepEqual(receipt.report.failures.map(x => x.code), ['pdf-table-linearized', 'pdf-table-linearized']);
});

const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwrzj4HwAEygJw010K9QAAAABJRU5ErkJggg==', 'base64'));
const gif = Uint8Array.from(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
const jpeg = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAABP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVH//2Q==', 'base64'));
function imageSources(value) { return [...value.matchAll(/<img src="([^"]*)"/g)].map(([, src]) => src); }
function rasterFixture(names, loadAsset, parts = []) {
  const assets = names.map((path, i) => ({path: `assets/${path}`, id: `asset-${i + 1}`, alt: `label-${i + 1}`}));
  return packageFixture({assets, parts: [...assets.map(({id: assetId}) => ({assetId})), ...parts], loadAsset});
}
const shaOf = bytes => createHash('sha256').update(bytes).digest('hex');

test('only registered PNG/JPEG bytes enter VFS; duplicates share entries and external/unsupported images stay text', async () => {
  const touched = [];
  const external = 'https://never.invalid/open.png';
  const forged = `data:image/png;base64,${Buffer.from(jpeg).toString('base64')}`;
  const artifact = await rasterFixture(['one.png', 'same.png', 'photo.jpg', 'animation.gif'], async path => {
    touched.push(path);
    return path.endsWith('.gif') ? {mime: 'image/gif', bytes: gif} : path.endsWith('.jpg') ? {mime: 'image/jpeg', bytes: jpeg} :
      {mime: 'image/png', bytes: png};
  }, [`<img src="${forged}" alt="forged data">`, `<img src="${external}" alt="external file">`]);
  const output = await proceed(artifact, value => top('Fixture', imageSources(value).map((src, i) => h('img', {src, alt: `image label ${i + 1}`}))));
  const {source, resources} = readGeneratedNotePdf(output);
  assert.deepEqual(touched, ['assets/one.png', 'assets/same.png', 'assets/photo.jpg', 'assets/animation.gif']);
  assert.deepEqual(resources.map(({path, role, sha256, bytes}) => [path, role, sha256, bytes]), [
    ['pdf-assets/a1.png', 'asset', shaOf(png), png], ['pdf-assets/a2.jpg', 'asset', shaOf(jpeg), jpeg],
  ]);
  assert.ok(resources.every(({bytes}) => bytes.buffer instanceof ArrayBuffer));
  resources[0].bytes.fill(0);
  assert.deepEqual(readGeneratedNotePdf(output).resources[0].bytes, png);
  assert.equal([...source.matchAll(/pdf-assets\/a1\.png/g)].length, 2);
  assert.match(source, /image label 4.*image label 5.*image label 6/s);
  assert.doesNotMatch(source, /data:image|never\.invalid|assets\/one/);
  assert.deepEqual(output.report.failures.map(x => x.code), ['pdf-image-format', 'pdf-image-unavailable', 'pdf-image-unavailable']);
});

function withPngTag(index) {
  // A genuine PNG with a unique, CRC-protected ancillary tEXt chunk.
  const payload = Buffer.from(`id\0${index}`);
  const chunk = Buffer.alloc(payload.length + 12);
  chunk.writeUInt32BE(payload.length);
  chunk.write('tEXt', 4);
  chunk.set(payload, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return Uint8Array.from(Buffer.concat([png.slice(0, -12), chunk, png.slice(-12)]));
}

test('resource count overflow leaves explicit placeholders and does not drop later paragraphs or repeats', async () => {
  const names = Array.from({length: 65}, (_, i) => `${i}.png`).concat('0.png');
  const artifact = await rasterFixture(names, async path => ({mime: 'image/png', bytes: withPngTag(Number(path.match(/\d+/)[0]))}), ['<p>Tail</p>']);
  const receipt = await proceed(artifact, value => top('Fixture', [...imageSources(value).map((src, i) => h('img', {src, alt: `resource-${i + 1}`})),
    h('p', {}, 'Tail')]));
  const {source, resources} = readGeneratedNotePdf(receipt);
  assert.equal(resources.length, 64);
  assert.equal(resources.at(-1).path, 'pdf-assets/a64.png');
  assert.equal([...source.matchAll(/pdf-assets\/a1\.png/g)].length, 2);
  assert.match(source, /Image unavailable:[\s\S]+resource-65[\s\S]+#text\("Tail"\)/);
  assert.deepEqual(receipt.report.failures.map(x => x.code), ['pdf-image-budget']);
});

function installSerializerDom(t, sourceSvg, mathRoots) {
  function swap(key, value) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable: true});
    t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : delete globalThis[key]);
  }
  swap('DOMParser', class {
    parseFromString(raw, mime) {
      assert.equal(raw, serialize(sourceSvg));
      assert.equal(mime, 'image/svg+xml');
      return {documentElement: sourceSvg, childNodes: [sourceSvg], implementation: {createDocument() {
        return {documentElement: s('svg', {xmlns: svg}), createTextNode: text, createElementNS: (ns, tag) => element(ns, tag, {})};
      }}};
    }
  });
  swap('XMLSerializer', class { serializeToString(root) { return serialize(root); } });
  const treeBySource = new Map(mathRoots.map(root => [serialize(root), root]));
  swap('document', {createElement(tag) {
    assert.equal(tag, 'template');
    let root;
    return {set innerHTML(value) {root = treeBySource.get(value); assert.ok(root);},
      get content() {return {querySelectorAll: selector => {assert.equal(selector, 'math'); return [root];}};}};
  }});
}

test('vector SVG uses its serialized bytes and inline sizing; basic KaTeX maps typed math, and unsupported KaTeX retains TeX', async t => {
  const vector = s('svg', {xmlns: svg, viewBox: '0 0 22 11'}, s('path', {d: 'M0 0H20V10Z', fill: '#112233'}));
  const simple = m('math', {xmlns: math}, m('semantics', {}, m('mfrac', {}, m('mi', {}, 'x'), m('mn', {}, '2')),
    m('annotation', {encoding: 'application/x-tex'}, '\\frac{x}{2}')));
  const unsupportedTex = '\\begin{matrix} #panic("not a Typst command") \\end{matrix}';
  const unsupported = m('math', {xmlns: math, display: 'block'}, m('semantics', {}, m('mtable', {}, m('mtr', {}, m('mtd', {}, m('mi', {}, 'x')))),
    m('annotation', {encoding: 'application/x-tex'}, unsupportedTex)));
  installSerializerDom(t, vector, [simple, unsupported]);
  const formulas = [vector, simple, unsupported].map((_, i) => ({id: `f-${i + 1}`, display: i === 2 ? 'block' : 'inline', source: i === 0 ? 'vector alt' : 'math source'}));
  const images = [{svg: serialize(vector), width: 22, height: 11, baselineEm: .75}, {mathml: serialize(simple)}, {mathml: serialize(unsupported)}];
  const artifact = await packageFixture({formulas, images: images.map((image, i) => ({key: `key-${i}`, image})), parts: formulas.map(({id: formulaId}) => ({formulaId}))});
  const output = await proceed(artifact, value => top('Fixture', [h('span', {'data-formula-id': 'f-1'}, h('img', {
    src: imageSources(value)[0], width: '22', height: '11', style: 'width:2em;vertical-align:-0.25em', alt: 'vector alt',
  })), h('span', {'data-formula-id': 'f-2'}, simple), h('div', {'data-formula-id': 'f-3', class: 'formula--block'}, unsupported)]));
  const {source, resources} = readGeneratedNotePdf(output);
  assert.equal(resources.length, 1);
  assert.equal(resources[0].path, 'pdf-assets/a1.svg');
  assert.match(new TextDecoder().decode(resources[0].bytes), /<path d="M0 0H20V10Z" fill="#112233"/);
  assert.match(source, /#box\(baseline: 0\.2500em\)\[#image\("pdf-assets\/a1\.svg", width: 2\.0000em/);
  assert.match(source, /#math\.equation\(block: false, [\s\S]*math\.frac\(math\.italic\(text\("x"\)\), text\("2"\)\)/);
  assert.match(source, /#raw\("\\\\begin\{matrix\} #panic\(\\"not a Typst command\\"\) \\\\end\{matrix\}", block: true\)/);
  assert.deepEqual(output.report.failures, [{id: 'f-3', code: 'pdf-math-source'}]);
});

test('utf-8 source and recursion budgets fail atomically rather than returning a truncated note', async () => {
  const large = h('p', {}, '研'.repeat(88_000));
  let deep = h('p', {}, 'too deep');
  for (let i = 0; i < 50; i++) deep = h('div', {}, deep);
  for (const content of [large, deep]) {
    const artifact = await packageFixture({parts: [serialize(content)]});
    await assert.rejects(proceed(artifact, top('Fixture', [content])), {code: 'budget'});
  }
});

test('large walks yield to cancellation before publishing a credential', async () => {
  const control = new AbortController();
  const rows = Array.from({length: 300}, () => h('p', {}, 'row'));
  const artifact = await packageFixture({parts: rows.map(serialize)});
  const doc = inertDocument(() => top('Fixture', rows), () => setTimeout(() => control.abort(), 0));
  await assert.rejects(prepareNotePdfSource(doc, artifact, control.signal), {name: 'AbortError'});
});
