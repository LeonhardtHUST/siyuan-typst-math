import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { captureDocumentMarkup } from '../../../src/features/formula-export/document-export-host.ts';
import { createDocumentExportRunner } from '../../../src/features/formula-export/document-export-job.ts';
import { packageDocumentExport } from '../../../src/features/formula-export/document-export-files.ts';
import { createCompileContextKey } from '../../../src/renderer/cache.ts';
import { prepareMathSource } from '../../../src/renderer/math-source-template.ts';

const htmlNs = 'http://www.w3.org/1999/xhtml';
const svgNs = 'http://www.w3.org/2000/svg';
const xmlnsNs = 'http://www.w3.org/2000/xmlns/';
const text = data => ({ nodeType: 3, data, nodeValue: data });
function element(namespaceURI, localName, attrs = {}, ...children) {
  const values = new Map(Object.entries(attrs));
  const childNodes = children.map(child => typeof child === 'string' ? text(child) : child);
  return {
    nodeType: 1, localName, namespaceURI, childNodes,
    get attributes() {
      return Array.from(values, ([name, value]) => ({ name, value, namespaceURI: name === 'xmlns' ? xmlnsNs : null }));
    },
    getAttribute: name => values.get(name) ?? null,
    hasAttribute: name => values.has(name),
    setAttribute: (name, value) => values.set(name, value),
    setAttributeNS(namespace, name, value) {
      assert.equal(namespace, null); // The fixture uses unprefixed href, not xlink.
      values.set(name, value);
    },
    appendChild: child => childNodes.push(child),
  };
}
const htmlNode = (...args) => element(htmlNs, ...args);
const svgNode = (...args) => element(svgNs, ...args);
const escapeText = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function serializeFixture(node) {
  if (node.nodeType === 3) return escapeText(node.data);
  const attrs = node.attributes.map(({ name, value }) => ` ${name}="${escapeText(value).replaceAll('"', '&quot;')}"`).join('');
  return `<${node.localName}${attrs}>${node.childNodes.map(serializeFixture).join('')}</${node.localName}>`;
}

const id = n => `20261203000000-${String(n).padStart(7, '0')}`;
const meta = { docId: id(0), title: 'Synthetic saved equations' };
const math = (n, source, label) => htmlNode('div', {
  id: id(n), 'data-subtype': 'math', 'data-content': source,
  ...(label ? { 'custom-typst-equation-label': label } : {}),
}, htmlNode('div', { spin: '1' }));
const ref = (n, label, caption) => htmlNode('p', { id: id(n), 'custom-typst-equation-ref': label }, caption);
function capture(extraHeading) {
  const childNodes = [
    htmlNode('h1', { id: meta.docId }, meta.title), // Native preview title, not chapter 1.
    ...(extraHeading ? [htmlNode('h1', { id: id(9) }, 'New preceding chapter')] : []),
    htmlNode('h1', { id: id(1) }, 'Main chapter'),
    math(2, 'a+b', 'eq:first'), math(3, 'a+b', 'eq:second'),
    math(4, 'c+d'),
    ref(5, 'eq:second', 'See the second equation.'),
    math(6, 'a+b', 'eq:dup'), math(7, 'a+b', 'eq:dup'),
    ref(8, 'eq:dup', 'Ambiguous reference.'),
  ];
  const preview = childNodes.map(serializeFixture).join('');
  return captureDocumentMarkup({
    createElement(tag) {
      assert.equal(tag, 'template');
      let assigned = false;
      return {
        set innerHTML(value) { assert.equal(value, preview); assigned = true; },
        get content() { assert.ok(assigned); return { childNodes }; },
      };
    },
  }, preview, meta);
}

const vectors = [
  { width: 14, height: 9, path: 'M0 0L8 0L4 7Z' },
  { width: 19, height: 11, path: 'M0 0H9V8H0Z' },
];
function svgFixture({ width, height, path }) {
  return svgNode('svg', { xmlns: svgNs, viewBox: `0 0 ${width} ${height}` },
    svgNode('desc', {}, '合成 ink & path'),
    svgNode('defs', {},
      svgNode('path', { id: 'source+glyph', class: 'outline_glyph', d: path }),
      svgNode('clipPath', { id: 'frame' }, svgNode('rect', { width: String(width), height: String(height) }))),
    svgNode('use', { href: '#source+glyph', transform: 'translate(1 1)', style: 'clip-path:url(#frame)' }),
    svgNode('path', { d: 'M1 1H3V3Z', fill: '#123456' }));
}

// These are fixture DOMs, not HTML/XML parsers. The SVG adapter recognizes only
// exact fake-compiler inputs and serializes the real sanitizer's rebuilt tree.
function installSvgDom(t, roots) {
  const fixtures = new Map(roots.map(root => [serializeFixture(root), root]));
  for (const [name, value] of Object.entries({
    DOMParser: class {
      parseFromString(source, mime) {
        assert.equal(mime, 'image/svg+xml');
        const root = fixtures.get(source);
        assert.ok(root, 'sanitizer must parse a fake compiler SVG');
        return {
          documentElement: root, childNodes: [root],
          implementation: {
            createDocument(namespace, tag) {
              assert.equal(namespace, svgNs);
              assert.equal(tag, 'svg');
              return { documentElement: svgNode('svg', { xmlns: svgNs }), createElementNS: element, createTextNode: text };
            },
          },
        };
      }
    },
    XMLSerializer: class {
      serializeToString(root) { return serializeFixture(root); }
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
}

// Read STORE members via the ZIP central directory; cross-check local records.
function readZip(zip) {
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let central = zip.readUInt32LE(end + 16);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(zip.readUInt32LE(central), 0x02014b50);
    assert.equal(zip.readUInt16LE(central + 10), 0);
    const size = zip.readUInt32LE(central + 20);
    const nameLength = zip.readUInt16LE(central + 28);
    const name = zip.toString('utf8', central + 46, central + 46 + nameLength);
    const local = zip.readUInt32LE(central + 42);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    assert.equal(zip.readUInt16LE(local + 8), 0);
    assert.equal(zip.readUInt32LE(local + 18), size);
    assert.equal(zip.readUInt16LE(local + 26), nameLength);
    assert.equal(zip.toString('utf8', local + 30, local + 30 + nameLength), name);
    const start = local + 30 + nameLength + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    assert.equal(data.length, size);
    assert.equal(crc32(data), zip.readUInt32LE(central + 16));
    assert.ok(!files.has(name), `duplicate ZIP member ${name}`);
    files.set(name, data);
    central += 46 + nameLength + zip.readUInt16LE(central + 30) + zip.readUInt16LE(central + 32);
  }
  assert.equal(central, end);
  return files;
}

const formulaIds = ['f-1', 'f-2', 'f-3', 'f-4', 'f-5'];
const svgPaths = ['formula/f1.svg', 'formula/f2.svg'];
const vectorIndices = [0, 0, 1, 0, 0];
const equationAnchor = n => `typst-equation-${id(n)}`;
function inspectHtml(html, chapter) {
  const main = /<main>([\s\S]*?)<\/main>/.exec(html)?.[1];
  assert.ok(main);
  assert.match(html, /\.formula--block img\{display:block;margin:\.6em auto\}/);
  assert.doesNotMatch(main, /Formula unavailable/);
  assert.equal(main.includes('New preceding chapter'), chapter === 2);
  const images = [...main.matchAll(/<div class="formula--block" data-formula-id="([^"]+)"><img src="([^"]+)" width="(\d+)" height="(\d+)"[^>]*><\/div>/g)];
  assert.deepEqual(images.map(([, formulaId, , w, h]) => [formulaId, Number(w), Number(h)]),
    vectorIndices.map((index, i) => [formulaIds[i], vectors[index].width, vectors[index].height]));
  const annotation = (n, ordinal, label) => `<span class="equation-number" id="${equationAnchor(n)}">(T-${chapter}.${ordinal}) ${label}</span>`;
  assert.ok(main.includes(images[0][0] + annotation(2, 1, 'eq:first')));
  assert.ok(main.includes(images[1][0] + annotation(3, 2, 'eq:second')));
  assert.deepEqual([...main.matchAll(/id="(typst-equation-[^"]+)"/g)].map(m => m[1]), [equationAnchor(2), equationAnchor(3)]);
  assert.deepEqual([...main.matchAll(/href="([^"]+)"/g)].map(m => m[1]), [`#${equationAnchor(3)}`]);
  assert.ok(main.includes(`<a href="#${equationAnchor(3)}">(T-${chapter}.2) eq:second</a>`));
  assert.ok(main.includes('Ambiguous reference.</p><span class="equation-unavailable">[Unresolved equation reference: eq:dup]</span>'));
  return images.map(m => m[2]);
}

function inspectSvg(bytes, { width, height, path }) {
  const svg = bytes.toString('utf8');
  const scope = /class="typst-safe-([a-z0-9]+)"/.exec(svg)?.[1];
  assert.ok(scope);
  const selector = `.typst-safe-${scope}`;
  assert.deepEqual([...svg.matchAll(/<style>([^<]*)<\/style>/g)].map(m => m[1]),
    [`${selector}{fill:none}${selector} .outline_glyph path,${selector} path.outline_glyph{fill:#000;stroke:none}` +
      `${selector} .typst-text,${selector} .typst-text use{fill:#000!important;stroke:none!important}` +
      `${selector} .typst-shape{stroke:#000!important}` +
      `${selector} .typst-shape[fill]:not([fill="none"]){fill:#000!important}`]);
  const glyph = /<path\b[^>]* id="([^"]+)"[^>]*>/.exec(svg);
  const clip = /<clipPath\b[^>]* id="([^"]+)"[^>]*>/.exec(svg);
  assert.ok(glyph && clip);
  assert.ok(glyph[0].includes(`d="${path}"`) && glyph[0].includes('class="outline_glyph"'));
  assert.deepEqual([...svg.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]), [glyph[1], clip[1]]);
  assert.deepEqual([...svg.matchAll(/href="([^"]+)"/g)].map(m => m[1]), [`#${glyph[1]}`]);
  assert.deepEqual([...svg.matchAll(/url\(#([^)]+)\)/g)].map(m => m[1]), [clip[1]]);
  assert.ok(svg.includes(`viewBox="0 0 ${width} ${height}"`));
  assert.ok(svg.includes('transform="translate(1 1)"'));
  assert.ok(svg.includes('fill="#123456"'));
  assert.ok(svg.includes('<desc>合成 ink &amp; path</desc>'));
  assert.doesNotMatch(svg, /source\+glyph|\bvar\(/);
  return [glyph[1], clip[1]];
}

test('heading-only saved preview changes renumber HTML and ZIP links without recompiling or changing SVG bytes', async t => {
  const roots = vectors.map(svgFixture);
  installSvgDom(t, roots);
  const runner = createDocumentExportRunner();
  const signal = new AbortController().signal;
  const compiles = [];
  const preparedKeys = [];
  const prepare = formula => {
    const { source } = prepareMathSource({ content: formula.source, display: formula.display, raw: false });
    const key = createCompileContextKey({ source, display: formula.display, mode: 'math',
      surface: 'document-export', engine: 'typst', output: 'static-svg-v1' });
    preparedKeys.push(key);
    return { key, async render() {
      compiles.push(formula.id);
      const index = formula.source === 'a+b' ? 0 : 1;
      const { width, height } = vectors[index];
      return { svg: serializeFixture(roots[index]), width, height };
    } };
  };
  const before = capture(false);
  const after = capture(true);
  assert.deepEqual(before.snapshot.formulas, formulaIds.map((idOfFormula, i) => ({
    id: idOfFormula, source: i === 2 ? 'c+d' : 'a+b', display: 'block', blockId: id([2, 3, 4, 6, 7][i]),
  })));
  assert.deepEqual(after.snapshot, before.snapshot);
  assert.notDeepEqual(after.parts, before.parts);

  let cold, coldSvgBytes;
  for (const [captured, chapter, rendered, reused] of [[before, 1, 2, 3], [after, 2, 0, 5]]) {
    assert.deepEqual(captured.issues.map(issue => issue.code), [
      'conflicting-equation-label', 'conflicting-equation-label', 'equation-reference-conflict',
    ]);
    const result = await runner.run(captured.snapshot, { signal, prepare });
    assert.deepEqual(result.stats, { total: 5, failed: 0, rendered, reused });
    assert.deepEqual(compiles, ['f-1', 'f-3'], 'warm run adds zero fake compiler calls');
    const keys = result.rows.map(row => row.imageKey);
    assert.deepEqual(keys, preparedKeys.splice(0), 'runner preserves the prepared keys for every occurrence');
    const [repeatedKey, , distinctKey] = keys;
    assert.ok(repeatedKey && distinctKey && repeatedKey !== distinctKey);
    assert.deepEqual(keys, vectorIndices.map(i => [repeatedKey, distinctKey][i]));
    assert.deepEqual(result.images.map(({ key }) => key), [repeatedKey, distinctKey]);
    if (cold) {
      assert.deepEqual(result.rows, cold.rows);
      assert.deepEqual(result.images, cold.images);
    } else cold = result;

    const portable = await packageDocumentExport(captured, result, { signal, format: 'portable' });
    const compact = await packageDocumentExport(captured, result, { signal, format: 'compact' });
    const expectedReport = { formulas: 5, exportedFormulas: 5, failedFormulas: 0,
      cachedOrRepeated: reused, rendered, uniqueSvgFiles: 2, failures: captured.issues };
    assert.deepEqual(portable.report, expectedReport);
    assert.deepEqual(compact.report, expectedReport);
    const files = readZip(Buffer.from(await compact.blob.arrayBuffer()));
    assert.deepEqual([...files.keys()], ['index.html', 'report.json', ...svgPaths]);
    assert.deepEqual(JSON.parse(files.get('report.json').toString('utf8')), expectedReport);

    const dataUris = inspectHtml(await portable.blob.text(), chapter);
    const memberRefs = inspectHtml(files.get('index.html').toString('utf8'), chapter);
    assert.deepEqual(memberRefs, vectorIndices.map(i => svgPaths[i]));
    assert.deepEqual(dataUris, memberRefs.map(name => `data:image/svg+xml;base64,${files.get(name).toString('base64')}`));
    const svgBytes = svgPaths.map(name => files.get(name));
    assert.notDeepEqual(svgBytes[0], svgBytes[1]);
    assert.equal(new Set(svgBytes.flatMap((bytes, i) => inspectSvg(bytes, vectors[i]))).size, 4,
      'each SVG resolves its shared source definition names in a separate scope');
    if (coldSvgBytes) assert.deepEqual(svgBytes, coldSvgBytes, 'heading-only edits do not change packaged SVG bytes');
    else coldSvgBytes = svgBytes;
  }
});
