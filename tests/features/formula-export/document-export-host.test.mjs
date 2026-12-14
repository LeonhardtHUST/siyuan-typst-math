import assert from "node:assert/strict";
import test from "node:test";
import { captureDocumentMarkup, isOwnedRasterAssetPath } from "../../../src/features/formula-export/document-export-host.ts";

const htmlNs = "http://www.w3.org/1999/xhtml";
const meta = { docId: "20261129162311-rccnrvo", title: "Preview <title>" };
const text = (nodeValue) => ({ nodeType: 3, nodeValue });
const el = (localName, attrs = {}, ...children) => ({
  nodeType: 1, namespaceURI: htmlNs, localName,
  getAttribute: (name) => Object.hasOwn(attrs, name) ? attrs[name] : null,
  hasAttribute: (name) => Object.hasOwn(attrs, name),
  childNodes: children.map((node) => typeof node === "string" ? text(node) : node),
});
const foreign = (tag, namespace, ...children) => ({ ...el(tag, {}, ...children), namespaceURI: namespace });
const math = (tag, value, attrs = {}, ...children) => el(tag,
  { "data-subtype": "math", ...(value === null ? {} : { "data-content": value }), ...attrs }, ...children);

// This double represents DOM nodes already parsed by the browser (including
// the first attribute entity decode); it is deliberately not an HTML parser.
// Unmodeled DOM methods and any append/adopt/create of output nodes fail here.
function fixture(source, ...children) {
  let calls = 0, assigned = false;
  return {
    createElement(tag) {
      assert.equal(tag, "template");
      assert.equal(++calls, 1);
      return {
        set innerHTML(actual) { assert.equal(actual, source); assigned = true; },
        get content() { assert.ok(assigned); return { childNodes: children }; },
      };
    },
  };
}
const capture = (...children) => captureDocumentMarkup(fixture("fixture", ...children), "fixture", meta);
const showParts = (value) => value.parts.map((part) => typeof part === "string" ? part :
  "formulaId" in part ? `[${part.formulaId}]` : `[${part.assetId}]`).join("");
const issueCodes = (value) => value.issues.map(({ code }) => code);

test("capture follows frozen preview SPAN/DIV shape, preserving the raw DOM attribute and deterministic occurrence order", () => {
  const source = '<p>Start <span data-type="inline-math" data-subtype="math" data-content="  &amp;lt; &quot;x&quot;\n"></span>.</p>' +
    '<div data-content="a+b" data-subtype="math" id="native-block"><div spin="1"></div></div>' +
    '<table><tbody><tr><td><span data-type="inline-math" data-subtype="math" data-content="a+b"></span></td></tr></tbody></table>';
  const captureNative = () => captureDocumentMarkup(fixture(source,
    el("p", {}, "Start ", math("span", '  &lt; "x"\n', { "data-type": "inline-math" }), "."),
    math("div", "a+b", { id: "native-block" }, el("div", { spin: "1" })),
    el("table", {}, el("tbody", {}, el("tr", {}, el("td", {}, math("span", "a+b", { "data-type": "inline-math" }))))),
  ), source, meta);
  const captured = captureNative();
  assert.deepEqual(captured.snapshot, { ...meta, formulas: [
    { id: "f-1", display: "inline", source: '  &lt; "x"\n' },
    { id: "f-2", display: "block", source: "a+b" },
    { id: "f-3", display: "inline", source: "a+b" },
  ] });
  assert.equal(showParts(captured), '<p>Start [f-1].</p><div id="doc-anchor-1">[f-2]</div>' +
    "<table><tbody><tr><td>[f-3]</td></tr></tbody></table>");
  assert.deepEqual(captured.issues, []);
  assert.deepEqual(captureNative(), captured);
  assert.ok(Object.isFrozen(captured) && Object.isFrozen(captured.parts) && Object.isFrozen(captured.snapshot.formulas[0]));
});

test('saved equation numbers and internal references annotate static markup without rewriting native anchors',()=>{
  const id=n=>`20261202000000-${String(n).padStart(7,'0')}`;
  const common=[el('h1',{id:meta.docId},'Saved title'),el('h1',{id:id(1)},'First chapter')];
  const formula=math('div','a+b',{id:id(2),'custom-typst-equation-label':'eq:dft'});
  const ref=el('p',{id:id(3),'custom-typst-equation-ref':'eq:dft'},el('a',{href:`#${id(2)}`},'original native link'));
  const actual=capture(...common,formula,ref);
  assert.match(showParts(actual),new RegExp(`\\[f-1\\]<span class="equation-number" id="typst-equation-${id(2)}">\\(1\\.1\\) eq:dft</span>`));
  assert.match(showParts(actual),/<a href="#doc-anchor-3">original native link<\/a>/);
  assert.match(showParts(actual),new RegExp(`href="#typst-equation-${id(2)}">\\(1\\.1\\) eq:dft`));
  assert.equal(actual.snapshot.formulas[0].source,'a+b');
  const roman = math('div','a+b',{id:id(2),'custom-typst-equation-label':'eq:dft','custom-typst-equation-style':'roman'});
  assert.equal(showParts(capture(...common,roman,ref)).split('(ⅰ)').length,3);
  const reordered=capture(...common,el('h1',{id:id(4)},'Reordered'),formula,ref);
  assert.match(showParts(reordered),/\(2\.1\) eq:dft/);
  assert.notDeepEqual(actual.parts,reordered.parts,'canonical export snapshot changes with numbering');
  const changed=capture(...common,formula,el('p',{id:id(3),'custom-typst-equation-ref':'eq:missing'},'caption'));
  assert.ok(issueCodes(changed).includes('equation-reference-missing'));
  assert.doesNotMatch(showParts(changed),/href="#typst-equation-/);
});

test('static equation conflicts, untrusted label values and projected labels do not create destinations',()=>{
  const id=n=>`20261202000000-${String(n).padStart(7,'0')}`;
  const target=(i,value)=>math('div','a+b',{id:id(i),'custom-typst-equation-label':value});
  const ref=(i,value)=>el('p',{id:id(i),'custom-typst-equation-ref':value},'ref text');
  const bad=capture(target(2,'eq:dup'),target(3,'eq:dup'),target(4,'<script>fake</script>'),ref(5,'eq:dup'),ref(6,'<img src=x>'));
  assert.doesNotMatch(showParts(bad),/id="typst-equation-|href="#typst-equation-|<script|<img/);
  assert.equal(issueCodes(bad).filter(x=>x==='conflicting-equation-label').length,2);
  assert.ok(issueCodes(bad).includes('equation-reference-conflict'));
  assert.ok(issueCodes(bad).includes('invalid-equation-label')&&issueCodes(bad).includes('invalid-equation-reference'));
  const projected=capture(target(2,'eq:dft'),el('div',{'data-type':'NodeBlockQueryEmbed'},target(3,'eq:dft')),ref(4,'eq:dft'));
  assert.equal((showParts(projected).match(/id="typst-equation-/g)??[]).length,1);
  assert.ok(!issueCodes(projected).includes('conflicting-equation-label'));
});

test("only native exact subtype + tag create slots; ambiguous table encoding is reported without source rewrite", () => {
  const result = capture(
    math("span", null),
    math("span", "", {}, "discarded browser rendering"),
    el("span", { "data-subtype": "math display", "data-content": "not a slot" }, "text"),
    math("p", "not a slot", {}, "wrapped text"),
    el("pre", {}, el("code", {}, "$x$", math("span", "not a slot under code", {}, "literal"))),
    el("table", {}, el("tbody", {}, el("tr", {}, el("td", {}, math("span", " x|y<br/>z "))))),
    math("span", "x", {}, math("span", "this child makes an invalid formula subtree")),
  );
  assert.deepEqual(result.snapshot.formulas, [
    { id: "f-3", display: "inline", source: " x|y<br/>z " },
    { id: "f-4", display: "inline", source: "x" },
  ]);
  assert.deepEqual(result.issues.filter(({ id }) => id.startsWith("f-")), [
    { id: "f-1", code: "missing-math-source" }, { id: "f-2", code: "missing-math-source" },
    { id: "f-3", code: "math-source-encoding" }, { id: "f-4", code: "unexpected-math-content" },
  ]);
  assert.ok(issueCodes(result).includes("unsupported-math-node"));
  assert.match(showParts(result), /<pre>\n<code>\$x\$<span>literal<\/span><\/code><\/pre>/);
  assert.doesNotMatch(showParts(result), /data-(?:subtype|content)/);
});

test("formula render hints retain bounded native block identity and block-only override attributes", () => {
  const containing = "20261129162312-aaaaaaa", block = "20261129162313-bbbbbbb", disputed = "20261129162314-ccccccc";
  const result = capture(
    el("p", { id: containing, "custom-katexmath": "1" },
      el("span", { id: disputed }, math("span", "a+b", { id: disputed, "custom-katexmath": "1" }))),
    math("div", "a+b", { id: block, "data-node-id": block, "custom-typstmath": "true", "custom-katexmath": "0", "custom-secret": "secret" }),
    math("div", "?", { id: block, "data-node-id": disputed, "custom-katexmath": "x".repeat(129) }),
    math("div", "x", { id: "not-a-block-id", "data-node-id": "20261129162313-bbbbbbb\n" }),
  );
  assert.deepEqual(result.snapshot.formulas, [
    { id: "f-1", source: "a+b", display: "inline", blockId: containing },
    { id: "f-2", source: "a+b", display: "block", blockId: block, typstOverride: "true", katexOverride: "0" },
    { id: "f-3", source: "?", display: "block" },
    { id: "f-4", source: "x", display: "block" },
  ]);
  assert.ok(issueCodes(result).includes("ambiguous-block-id"));
  assert.ok(result.issues.some(({ id, code }) => id === "f-3" && code === "unsupported-math-override"));
  assert.doesNotMatch(showParts(result), /custom-|data-node-id|2026112916231[234]/);
});

test("safe document structure, native text marks, tasks, code and table span/alignment survive without host stylesheet", () => {
  const result = capture(
    el("h2", { lang: "zh-CN", title: '<header "title">' }, "标题 & 文档"),
    el("blockquote", {}, el("p", { dir: "rtl" }, el("span", { "data-type": "strong em" }, "formatted"), el("br"), "q")),
    el("ol", { start: "3", type: "I", reversed: "" }, el("li", { value: "4" },
      el("input", { type: "checkbox", disabled: "", checked: "", onchange: "no()", name: "active-control" }),
      el("ul", {}, el("li", {}, "child")))),
    el("pre", {}, el("code", {}, "if (a < b) {\n  call(\"x\");\n}\n")),
    el("table", {}, el("caption", {}, "caption"), el("colgroup", {}, el("col", { span: "2", style: "width: 42px" })),
      el("thead", {}, el("tr", {}, el("th", { colspan: "2", scope: "colgroup", style: "text-align: right;" }, "H"))),
      el("tbody", {}, el("tr", {}, el("td", { rowspan: "0", align: "left", style: "text-align: center; vertical-align: top" }, "A")))),
  );
  assert.deepEqual(result.issues, []);
  assert.equal(showParts(result), '<h2 title="&lt;header &quot;title&quot;&gt;" lang="zh-CN">标题 &amp; 文档</h2>' +
    '<blockquote><p dir="rtl"><span><strong><em>formatted</em></strong></span><br>q</p></blockquote>' +
    '<ol start="3" type="I" reversed><li value="4"><input type="checkbox" disabled checked><ul><li>child</li></ul></li></ol>' +
    '<pre>\n<code>if (a &lt; b) {\n  call(&quot;x&quot;);\n}\n</code></pre>' +
    '<table><caption>caption</caption><colgroup><col span="2" width="42"></colgroup>' +
    '<thead><tr><th colspan="2" scope="colgroup" align="right">H</th></tr></thead>' +
    '<tbody><tr><td rowspan="0" align="center" valign="top">A</td></tr></tbody></table>');
});

test("same-document fragments resolve only to distinct surviving targets; URL and clobbering attributes don't survive", () => {
  const result = capture(
    el("a", { href: "#later", ping: "https://other.invalid", target: "_blank", download: "x" }, "jump"),
    el("a", { href: "#duplicate" }, "ambiguous"),
    el("a", { href: "#not-copied" }, "missing"),
    el("a", { href: "https://other.invalid/path" }, "remote label"),
    el("a", { href: "siyuan://blocks/20261129162311-rccnrvo" }, "block label"),
    el("h2", { id: "later", name: "unsafe" }, "destination"),
    el("p", { id: "duplicate" }, "one"), el("p", { id: "duplicate" }, "two"),
    el("style", { id: "not-copied" }, "style resource"),
  );
  assert.equal(showParts(result), '<a href="#doc-anchor-1">jump</a><a>ambiguous</a><a>missing</a>' +
    '<a>remote label</a><a>block label</a><h2 id="doc-anchor-1">destination</h2><p id="doc-anchor-2">one</p><p>two</p>');
  assert.deepEqual(issueCodes(result), ["unsupported-resource", "unsupported-link", "unsupported-link", "duplicate-anchor",
    "unsupported-element", "unresolved-anchor", "unresolved-anchor"]);
});

test("workspace raster images are typed slots with decoded path and raw alt; native editor chrome is not content", () => {
  const image = el("img", { src: "assets/图集/%E7%A9%BA%20%E6%A0%BC.png", "data-src": "assets/图集/空 格.png", alt: '<图 & "说明">' });
  const result = capture(el("span", { "data-type": "img", class: "img", contenteditable: "false" },
    el("span", {}, " "), el("span", {},
      el("span", { class: "protyle-action protyle-icons" }, foreign("svg", "http://www.w3.org/2000/svg", el("use", { href: "#iconMore" }))),
      image, el("span", { class: "protyle-action__drag" }), el("span", { class: "protyle-action__title" }, el("span", {}, "caption")),
    ), el("span", {}, " ")), el("img", { src: "assets/repeat.jpeg", alt: "second" }), el("img", { src: "assets/repeat.jpeg" }));
  assert.deepEqual(result.assets, [
    { id: "asset-1", path: "assets/图集/空 格.png", alt: '<图 & "说明">' },
    { id: "asset-2", path: "assets/repeat.jpeg", alt: "second" },
    { id: "asset-3", path: "assets/repeat.jpeg", alt: "" },
  ]);
  assert.deepEqual(result.issues, []);
  assert.equal(showParts(result), "<span><span> </span><span>[asset-1]<span><span>caption</span></span></span><span> </span></span>[asset-2][asset-3]");
});

test("non-native, ambiguous, unsafe, or non-raster image sources are never emitted or scheduled; variants report loss", () => {
  const denied = ["/assets/a.png", "./assets/a.png", "https://other.invalid/assets/a.png", "//other.invalid/a.png", "assets//a.png",
    "assets/../a.png", "assets/%2E%2E/a.png", "assets/%252e%252e/a.png", "assets/a%2Fb.png", "assets/a%5Cb.png", "assets/a%00.png",
    "assets/a.png?download=1", "assets/a.png#x", "assets/%3F.png", "assets/a%zz.png", "assets/CON.png", "assets/image.svg",
    "data:image/png;base64,iVBORw0KGgo=", "data:image/svg+xml;base64,PHN2Zy8+", "file:///assets/a.png", "assets/a.png\n"];
  const result = capture(...denied.map((src) => el("img", { src, alt: '<missing & safe>' })),
    el("img", { "data-src": "assets/local.webp" }), el("img", { src: "assets/local.png", "data-src": "assets/other.png" }),
    el("img", { src: "assets/ok.gif", srcset: "https://other.invalid/variant.gif 2x" }));
  assert.deepEqual(result.assets, [{ id: "asset-1", path: "assets/ok.gif", alt: "" }]);
  assert.deepEqual(issueCodes(result), [...Array(denied.length + 2).fill("unsupported-image"), "unsupported-image-variant"]);
  assert.match(showParts(result), /^<span>&lt;missing &amp; safe&gt;<\/span>/);
  assert.doesNotMatch(showParts(result), /(?:src|srcset)=|https:|assets\//);
});

test("downstream asset validation uses decoded, bounded relative paths with raster extensions only", () => {
  for (const path of ["assets/图片/封 面.JPG", "assets/a&b (2).png", "assets/photo.webp", "assets/_x/a.gif"]) {
    assert.ok(isOwnedRasterAssetPath(path), path);
  }
  for (const path of ["/assets/a.png", "assets/.hidden/a.png", "assets/a./a.png", "assets/Z /a.png", "assets/../a.png",
    "assets/a%20b.png", "assets/a\\b.png", "assets/a.png\n", "assets/CON /a.png", "assets/a.svg",
    `assets/${"a/".repeat(24)}b.png`]) {
    assert.equal(isOwnedRasterAssetPath(path), false, path);
  }
});

test("allowlist strips DOM actions, styles and foreign content; active/unsupported resources report losses", () => {
  const result = capture(
    el("div", { onclick: "attribute code", style: "text-align:left;background:url(https://other.invalid/a)",
      data: "embedded", "data-unsafe": "unsafe", tabindex: "0", autofocus: "", contenteditable: "true" }, "<Safe & sound>"),
    el("script", { src: "https://other.invalid/script" }, "script content"), el("base", { href: "https://other.invalid/" }),
    el("iframe", { srcdoc: "iframe content" }), el("audio", { src: "assets/a.mp3" }), el("input", { type: "image", src: "assets/a.png" }),
    foreign("svg", "http://www.w3.org/2000/svg", el("div", {}, "foreign subtree")),
    el("custom-tag", {}, "preserve fallback"), el("div", { "data-type": "NodeAttributeView", "data-av-id": "db" }),
    el("div", { "data-subtype": "mermaid", "data-content": "a<b\n" }, el("div", { spin: "1" })),
  );
  assert.equal(showParts(result), '<div align="left">&lt;Safe &amp; sound&gt;</div>preserve fallback<div></div><pre><code>a&lt;b\n</code></pre>');
  assert.deepEqual(issueCodes(result), ["unsupported-style", ...Array(7).fill("unsupported-element"), "unsupported-embed", "unsupported-embed"]);
  assert.deepEqual(result.assets, []);
  assert.deepEqual(result.snapshot.formulas, []);
});

test("context and size bounds fail before parsing; depth throws rather than silently truncating", () => {
  const noDom = { createElement() { assert.fail("invalid input reached the DOM"); } };
  assert.throws(() => captureDocumentMarkup(noDom, "", { ...meta, docId: "../bad" }), { code: "context" });
  assert.throws(() => captureDocumentMarkup(noDom, 42, meta), { code: "context" });
  assert.throws(() => captureDocumentMarkup(noDom, "a".repeat(16 * 1024 * 1024 + 1), meta), { code: "budget" });
  let node = el("p", {}, "leaf");
  for (let i = 0; i < 128; i++) node = el("div", {}, node);
  assert.throws(() => capture(node), { code: "budget" });
});

test("a multi-equation block exports a separate internal anchor for each numbered row", () => {
  const block = "20261202000000-abcdefg";
  const source = "a /* <eq:a> */ \\ b \\ c /* <eq:c> */";
  const result = capture(
    math("div", source, {id:block}),
    el("p", {id:"20261202000000-aaaaaaa","custom-typst-equation-ref":"eq:c"}, "see the last row")
  );
  const markup = showParts(result);
  assert.ok(markup.includes(`id="typst-equation-${block}-row-1">(1) eq:a`));
  assert.ok(markup.includes(`id="typst-equation-${block}-row-3">(2) eq:c`));
  assert.ok(markup.includes(`href="#typst-equation-${block}-row-3">(2) eq:c`));
  assert.equal(result.snapshot.formulas[0].source, source);
  assert.deepEqual(result.issues, []);
});
