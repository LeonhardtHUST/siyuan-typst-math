import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeSvg } from "../../src/renderer/svg-sanitizer.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

function decodeEntities(text) {
  return text.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (match, hex, decimal, named) => {
    if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (decimal !== undefined) return String.fromCodePoint(Number.parseInt(decimal, 10));
    if (named === "amp") return "&";
    if (named === "lt") return "<";
    if (named === "gt") return ">";
    if (named === "quot") return "\"";
    if (named === "apos") return "'";
    return match;
  });
}

function escapeText(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}

function createFakeOutputElement(namespaceURI, localName) {
  const attributes = new Map();
  return {
    nodeType: 1,
    namespaceURI,
    localName,
    childNodes: [],
    attributes,
    setAttribute(name, value) {
      attributes.set(name, { name, namespaceURI: null, value: String(value) });
    },
    setAttributeNS(namespaceURIValue, name, value) {
      attributes.set(name, { name, namespaceURI: namespaceURIValue ?? null, value: String(value) });
    },
    appendChild(node) {
      this.childNodes.push(node);
      return node;
    },
  };
}

function createFakeImplementation(stats) {
  return {
    createDocument(namespaceURI, qualifiedName) {
      stats.createdNamespace = namespaceURI;
      stats.createdName = qualifiedName;
      const root = createFakeOutputElement(namespaceURI, qualifiedName);
      stats.outputRoot = root;
      return {
        documentElement: root,
        createElementNS(elementNamespace, elementName) {
          return createFakeOutputElement(elementNamespace, elementName);
        },
        createTextNode(data) {
          return { nodeType: 3, data };
        },
      };
    },
  };
}

function readOpenTag(source, start) {
  let index = start + 1;
  let nameEnd = index;
  while (nameEnd < source.length && /[A-Za-z0-9_.:-]/.test(source.charAt(nameEnd))) nameEnd += 1;
  const qualifiedName = source.slice(index, nameEnd);
  if (qualifiedName.length === 0) throw new Error("missing element name");
  index = nameEnd;
  const attributes = [];
  let selfClosing = false;
  while (index < source.length) {
    while (index < source.length && /\s/.test(source.charAt(index))) index += 1;
    if (source.startsWith("/>", index)) {
      selfClosing = true;
      index += 2;
      break;
    }
    if (source.charAt(index) === ">") {
      index += 1;
      break;
    }
    let attributeEnd = index;
    while (attributeEnd < source.length && /[A-Za-z0-9_.:-]/.test(source.charAt(attributeEnd))) attributeEnd += 1;
    const name = source.slice(index, attributeEnd);
    if (name.length === 0) throw new Error("missing attribute name");
    index = attributeEnd;
    while (index < source.length && /\s/.test(source.charAt(index))) index += 1;
    if (source.charAt(index) !== "=") throw new Error("missing attribute equals");
    index += 1;
    while (index < source.length && /\s/.test(source.charAt(index))) index += 1;
    const quote = source.charAt(index);
    if (quote !== "\"" && quote !== "'") throw new Error("missing attribute quote");
    const valueEnd = source.indexOf(quote, index + 1);
    if (valueEnd < 0) throw new Error("unterminated attribute value");
    attributes.push({ name, value: decodeEntities(source.slice(index + 1, valueEnd)) });
    index = valueEnd + 1;
  }
  return { qualifiedName, attributes, selfClosing, endIndex: index };
}

function parseFakeXml(source, stats) {
  const documentNode = { nodeType: 9, childNodes: [], doctype: null };
  const stack = [{ node: documentNode, namespaces: Object.create(null) }];
  const append = (node) => stack[stack.length - 1].node.childNodes.push(node);
  const firstContent = source.search(/[^\s]/);
  let index = 0;
  while (index < source.length) {
    if (source.startsWith("<!--", index)) {
      const end = source.indexOf("-->", index + 4);
      if (end < 0) throw new Error("unterminated comment");
      append({ nodeType: 8, data: source.slice(index + 4, end) });
      index = end + 3;
      continue;
    }
    if (source.startsWith("<![CDATA[", index)) {
      const end = source.indexOf("]]>", index + 9);
      if (end < 0) throw new Error("unterminated CDATA");
      append({ nodeType: 4, data: source.slice(index + 9, end) });
      index = end + 3;
      continue;
    }
    if (source.slice(index, index + 9).toLowerCase() === "<!doctype") {
      const end = source.indexOf(">", index);
      if (end < 0) throw new Error("unterminated doctype");
      documentNode.doctype = { name: "doctype" };
      index = end + 1;
      continue;
    }
    if (source.startsWith("<?", index)) {
      const end = source.indexOf("?>", index + 2);
      if (end < 0) throw new Error("unterminated processing instruction");
      const body = source.slice(index + 2, end);
      if (!(index === firstContent && /^xml(?:\s|\?)/.test(body))) append({ nodeType: 7, data: body });
      index = end + 2;
      continue;
    }
    if (source.charAt(index) === "<") {
      if (source.charAt(index + 1) === "/") {
        const end = source.indexOf(">", index + 2);
        if (end < 0) throw new Error("unterminated closing tag");
        const name = source.slice(index + 2, end).trim();
        if (stack.length <= 1 || stack[stack.length - 1].node.nodeName !== name) {
          throw new Error("mismatched closing tag");
        }
        stack.pop();
        index = end + 1;
        continue;
      }
      const opening = readOpenTag(source, index);
      const inheritedNamespaces = stack[stack.length - 1].namespaces;
      const namespaces = { ...inheritedNamespaces };
      for (const attribute of opening.attributes) {
        if (attribute.name === "xmlns") namespaces[""] = attribute.value;
        else if (attribute.name.startsWith("xmlns:")) namespaces[attribute.name.slice(6)] = attribute.value;
      }
      const colonIndex = opening.qualifiedName.indexOf(":");
      const prefix = colonIndex >= 0 ? opening.qualifiedName.slice(0, colonIndex) : "";
      const localName = colonIndex >= 0 ? opening.qualifiedName.slice(colonIndex + 1) : opening.qualifiedName;
      const namespaceURI = namespaces[prefix] ?? null;
      const attributes = opening.attributes.map((attribute) => {
        if (attribute.name === "xmlns" || attribute.name.startsWith("xmlns:")) {
          return {
            name: attribute.name,
            localName: attribute.name === "xmlns" ? "xmlns" : attribute.name.slice(6),
            prefix: "xmlns",
            namespaceURI: XMLNS_NS,
            value: attribute.value,
          };
        }
        const attributeColon = attribute.name.indexOf(":");
        if (attributeColon >= 0) {
          const attributePrefix = attribute.name.slice(0, attributeColon);
          return {
            name: attribute.name,
            localName: attribute.name.slice(attributeColon + 1),
            prefix: attributePrefix,
            namespaceURI: namespaces[attributePrefix] ?? null,
            value: attribute.value,
          };
        }
        return { name: attribute.name, localName: attribute.name, prefix: null, namespaceURI: null, value: attribute.value };
      });
      const element = {
        nodeType: 1,
        nodeName: opening.qualifiedName,
        localName,
        prefix,
        namespaceURI,
        attributes,
        childNodes: [],
      };
      append(element);
      index = opening.endIndex;
      if (!opening.selfClosing) stack.push({ node: element, namespaces });
      continue;
    }
    let next = source.indexOf("<", index);
    if (next < 0) next = source.length;
    const text = source.slice(index, next);
    if (text.length > 0) append({ nodeType: 3, data: decodeEntities(text) });
    index = next;
  }
  if (stack.length !== 1) throw new Error("unclosed element");
  return {
    documentElement: documentNode.childNodes.find((node) => node.nodeType === 1) ?? null,
    childNodes: documentNode.childNodes,
    doctype: documentNode.doctype,
    implementation: createFakeImplementation(stats),
  };
}

function serializeFakeElement(node) {
  if (node.nodeType === 3) return escapeText(node.data);
  const serializedAttributes = Array.from(node.attributes.values());
  if (
    node.localName === "svg" &&
    node.namespaceURI === SVG_NS &&
    !serializedAttributes.some((attribute) => attribute.name === "xmlns")
  ) {
    serializedAttributes.push({ name: "xmlns", value: SVG_NS });
  }
  serializedAttributes.sort((left, right) => {
    if (left.name < right.name) return -1;
    if (left.name > right.name) return 1;
    return 0;
  });
  const attributeText = serializedAttributes
    .map((attribute) => ` ${attribute.name}="${escapeAttribute(attribute.value)}"`)
    .join("");
  const children = node.childNodes.map((child) => serializeFakeElement(child)).join("");
  return `<${node.localName}${attributeText}>${children}</${node.localName}>`;
}

let testScopeSequence = 0;

function nextTestScope() {
  testScopeSequence += 1;
  return `scope${testScopeSequence.toString(36)}test`;
}

function runSanitizer(source, options = {}) {
  const stats = {
    parseCalls: 0,
    serializeCalls: 0,
    createdNamespace: null,
    createdName: null,
    outputRoot: null,
  };
  const parserFactory =
    options.parserFactory ??
    (() => ({
      parseFromString(text) {
        stats.parseCalls += 1;
        if (options.rejectParse) throw new Error("fake parser rejected input");
        return parseFakeXml(text, stats);
      },
    }));
  const serializerFactory =
    options.serializerFactory ??
    (() => ({
      serializeToString(node) {
        stats.serializeCalls += 1;
        return serializeFakeElement(node);
      },
    }));
  const result = sanitizeSvg(source, {
    parserFactory,
    serializerFactory,
    limits: options.limits,
    themeStyle: options.themeStyle,
    typstStaticPage: options.typstStaticPage,
    scopeFactory: options.scopeFactory ?? nextTestScope,
  });
  return { result, stats };
}

function expectFailure(source, reason, options = {}) {
  const { result } = runSanitizer(source, options);
  assert.equal(result.ok, false, `expected a failure for ${source.slice(0, 120)}`);
  assert.equal(result.reason, reason);
  return result;
}

function expectPreflightFailure(source, detail) {
  const { result, stats } = runSanitizer(source);
  assert.equal(result.ok, false, `expected a failure for ${source.slice(0, 120)}`);
  assert.equal(result.reason, "invalid-source");
  if (detail !== undefined) assert.equal(result.detail, detail);
  assert.equal(stats.parseCalls, 0);
  return result;
}

function findOutputElement(node, localName) {
  if (!node || node.nodeType !== 1) return null;
  if (node.localName === localName) return node;
  for (const child of node.childNodes) {
    const found = findOutputElement(child, localName);
    if (found) return found;
  }
  return null;
}

function svg(content, rootAttributes = "") {
  return `<svg xmlns="${SVG_NS}"${rootAttributes}>${content}</svg>`;
}

function readScope(svgText) {
  const match = /class="[^"]*\btypst-safe-([A-Za-z0-9]+)/.exec(svgText);
  assert.ok(match, "expected a generated scope class");
  return match[1];
}

function readRootClass(svgText) {
  const match = /<svg\b[^>]*\bclass="([^"]*)"/.exec(svgText);
  assert.ok(match, "expected a root class attribute");
  return match[1];
}

function readIds(svgText) {
  return [...svgText.matchAll(/\bid="([^"]*)"/g)].map((match) => match[1]);
}

function readStyleText(svgText) {
  const match = /<style>([^<]*)<\/style>/.exec(svgText);
  assert.ok(match, "expected the trusted theme stylesheet");
  return match[1];
}

function themeFor(scope) {
  const rootSelector = `.typst-safe-${scope}`;
  return `${rootSelector}{fill:none}` +
    `${rootSelector} .outline_glyph path,${rootSelector} path.outline_glyph{fill:var(--glyph_fill,var(--typst-math-fill,currentColor));stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))}` +
    `${rootSelector} .typst-text,${rootSelector} .typst-text use{fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important;stroke:none!important}` +
    `${rootSelector} .typst-shape{stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))!important}` +
    `${rootSelector} .typst-shape[fill]:not([fill="none"]){fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important}`;
}

function assertScopedTheme(svgText) {
  const scope = readScope(svgText);
  assert.equal(readStyleText(svgText), themeFor(scope));
  assert.equal((svgText.match(/<style[\s>]/g) ?? []).length, 1);
  return scope;
}

test("reports dom-parser-unavailable when the ambient DOMParser is missing", () => {
  const result = sanitizeSvg(svg(""));
  assert.equal(result.ok, false);
  assert.equal(result.reason, "dom-parser-unavailable");
});

test("rejects non-string sources", () => {
  const result = sanitizeSvg(42);
  assert.equal(result.ok, false);
  assert.equal(result.reason, "invalid-source");
});

test("rejects XML control characters before parsing", () => {
  expectFailure(svg("<desc>\u0000</desc>"), "invalid-xml-character");
});

test("rejects unpaired surrogates before parsing", () => {
  expectFailure(svg("<desc>\ud800</desc>"), "invalid-xml-character");
});

test("bounds UTF-8 bytes rather than UTF-16 code units", () => {
  const source = svg("<text>ééé</text>");
  const byteLength = Buffer.byteLength(source, "utf8");
  const accepted = runSanitizer(source, { limits: { maxSourceBytes: byteLength } });
  assert.equal(accepted.result.ok, true);
  const rejected = runSanitizer(source, { limits: { maxSourceBytes: byteLength - 1 } });
  assert.equal(rejected.result.ok, false);
  assert.equal(rejected.result.reason, "source-too-large");
});

test("rejects oversized sources before XML parsing starts", () => {
  const { result, stats } = runSanitizer("x".repeat(64), { limits: { maxSourceBytes: 16 } });
  assert.equal(result.reason, "source-too-large");
  assert.equal(stats.parseCalls, 0);
});

test("accepts a leading XML declaration, including after whitespace", () => {
  for (const prefix of ["", "\n  "]) {
    const { result } = runSanitizer(`${prefix}<?xml version="1.0" encoding="UTF-8"?>${svg("<path d=\"M0 0\"/>")}`);
    assert.equal(result.ok, true);
    assert.ok(result.svg.startsWith("<svg"));
  }
});

test("rejects processing instructions that are not the XML declaration", () => {
  expectFailure(`<?xml-stylesheet href="https://evil.example/x"?>${svg("")}`, "processing-instruction-forbidden");
  expectFailure(`${svg("")}<?xml version="1.0"?>`, "processing-instruction-forbidden");
  expectFailure(svg("<g><?target data?></g>"), "processing-instruction-forbidden");
});

test("rejects DOCTYPE declarations before the browser parser sees entities", () => {
  expectFailure(`<!DOCTYPE svg [<!ENTITY payload "boom">]>${svg("<text>&payload;</text>")}`, "doctype-forbidden");
  expectFailure(`<!doctype svg>${svg("")}`, "doctype-forbidden");
});

test("reports parser failures and parsererror roots as parse-failed", () => {
  expectFailure(svg("<g>"), "parse-failed");
  expectFailure(svg(""), "parse-failed", {
    parserFactory: () => ({ parseFromString: () => null }),
  });
  expectFailure(`<parsererror xmlns="http://www.w3.org/1999/xhtml">boom</parsererror>`, "parse-failed");
});

test("rejects multiple roots and missing roots", () => {
  expectFailure(`${svg("")}${svg("")}`, "multiple-roots");
  expectFailure("   \n  ", "root-missing");
});

test("rejects non-SVG and wrongly namespaced roots", () => {
  expectFailure(`<g xmlns="${SVG_NS}"/>`, "root-not-svg");
  expectFailure(`<svg xmlns="urn:evil"/>`, "root-namespace-invalid");
});

test("keeps a benign Typst glyph shape and replaces its stylesheet with the scoped theme", () => {
  const source = `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" class="typst" data-width="138" data-height="13" viewBox="0 0 138 13" width="12.545454545454545em" height="1.1818181818181819em" preserveAspectRatio="xMidYMid meet" overflow="hidden" style="margin: 0 auto;display:block;"><style data-typst-theme="applied">path {fill: var(--b3-graph-doc-point); stroke: var(--b3-graph-doc-point);}</style><defs><symbol id="g1" viewBox="0 0 10 10"><path id="p1" d="M0 0L10 10Z" fill="#0f0" stroke="none"/></symbol><clipPath id="clip1"><rect x="0" y="0" width="10" height="10"/></clipPath><linearGradient id="grad1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs><g class="typst-text" transform="translate(0 10)"><use xlink:href="#g1" width="10" height="10"/><path d="M1 2L3 4" fill="currentColor" stroke="var(--glyph_stroke)" clip-path="url(#clip1)"/><path d="M5 6L7 8" fill="url(#grad1)" stroke="none"/></g></svg>`;
  const { result, stats } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 1);
  assert.equal(result.removedAttributes, 0);
  assert.equal(result.element, undefined);
  assert.equal(stats.createdNamespace, SVG_NS);
  assert.equal(stats.createdName, "svg");
  assert.equal(stats.parseCalls, 1);
  assert.equal(stats.serializeCalls, 1);
  assert.ok(result.svg.startsWith("<svg "));
  assert.ok(result.svg.endsWith("</svg>"));
  const scope = assertScopedTheme(result.svg);
  const classTokens = readRootClass(result.svg).split(" ");
  assert.deepEqual(classTokens, ["typst", `typst-safe-${scope}`]);
  assert.ok(result.svg.includes(`data-width="138"`));
  assert.ok(result.svg.includes(`data-height="13"`));
  assert.ok(result.svg.includes(`viewBox="0 0 138 13"`));
  assert.ok(result.svg.includes(`width="12.545454545454545em"`));
  assert.ok(result.svg.includes(`height="1.1818181818181819em"`));
  assert.ok(result.svg.includes(`preserveAspectRatio="xMidYMid meet"`));
  assert.ok(result.svg.includes(`overflow="hidden"`));
  assert.ok(result.svg.includes(`style="margin:0 auto;display:block"`));
  assert.ok(!result.svg.includes("b3-graph-doc-point"));
  const ids = readIds(result.svg);
  assert.equal(ids.length, 4);
  for (const id of ids) assert.ok(id.length <= 40);
  assert.ok(result.svg.includes(`xlink:href="#${ids[0]}"`));
  assert.ok(result.svg.includes(`clip-path="url(#${ids[2]})"`));
  assert.ok(result.svg.includes(`fill="url(#${ids[3]})"`));
  for (const original of ["g1", "p1", "clip1", "grad1"]) assert.ok(!readIds(result.svg).includes(original));
  assert.equal((result.svg.match(/<svg[\s>]/g) ?? []).length, 1);
});

test("removes unknown and forbidden elements with their whole subtrees", () => {
  const source = svg('<unknown><path d="M0 0"/></unknown><script>alert(1)</script><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject><a href="#x"/><image href="data:image/png;base64,AA"/><animate attributeName="x"/><set attributeName="y"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  // E3-03 起 `image` 不再是禁止标签：内嵌 data:image 会保留（见下一个用例）。
  assert.equal(result.removedElements, 8);
  for (const forbidden of ["unknown", "script", "foreignObject", "animate", "<set", "<a "]) {
    assert.ok(!result.svg.includes(forbidden), `output must not contain ${forbidden}`);
  }
});

test('static Typst export strips only the fixed non-paint overlay without relaxing SVG sanitization',()=>{
  const overlay='<foreignObject x="0" y="-55.5" width="10" height="62.5"><div xmlns="http://www.w3.org/1999/xhtml" class="tsel" style="font-size: 62px">中文 &amp; text</div></foreignObject>';
  const source=`<svg xmlns="${SVG_NS}" viewBox="0 0 100 75" style="overflow: visible;"><style type="text/css"></style><g data-tid="sdk+id"><path d="M0 0L1 1" fill="#123456"/><use href="#gBlankGlyph" x="10"/>${overlay}</g></svg>`;
  const options={themeStyle:'none',typstStaticPage:true};
  const {result}=runSanitizer(source,options);
  assert.equal(result.ok,true);assert.equal(result.removedElements,0);assert.equal(result.removedAttributes,0);
  assert.match(result.svg,/overflow="visible"/);assert.match(result.svg,/#123456/);
  assert.doesNotMatch(result.svg,/foreignObject|<style|data-tid|中文|gBlankGlyph/);
  const removedId=runSanitizer(source.replace('<style type="text/css"></style>','<unknown id="gBlankGlyph"/>'),options).result;
  assert.ok(removedId.ok&&removedId.removedAttributes>0&&removedId.removedElements>0);
  assert.ok(runSanitizer(source).result.removedElements>0);
  for(const altered of [source.replace('class="tsel"','class="other"'),source.replace('中文 &amp; text','<img src="https://example.invalid/x"/>'),source.replace('></style>','>path {fill: red}</style>')]){
    const output=runSanitizer(altered,options).result;
    assert.ok(!output.ok||output.removedElements>0);
    if(output.ok)assert.doesNotMatch(output.svg,/foreignObject|<style|<img|example.invalid/);
  }
});

test("rejects nested svg roots instead of emitting a second root", () => {
  const { result } = runSanitizer(svg('<svg><path d="M0 0"/></svg><path d="M1 1"/>'));
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 2);
  assert.equal((result.svg.match(/<svg[\s>]/g) ?? []).length, 1);
  assert.ok(result.svg.includes('d="M1 1"'));
});

test("drops elements in unknown namespaces and xmlns rewrites", () => {
  const source = svg('<foo:bar xmlns:foo="urn:evil"><path d="M0 0"/></foo:bar><g xmlns="urn:evil"><path d="M1 1"/></g><path d="M2 2"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 4);
  assert.ok(!result.svg.includes("foo:bar"));
  assert.ok(!result.svg.includes("urn:evil"));
  assert.ok(result.svg.includes('d="M2 2"'));
});

test("drops comments but keeps title, desc, text and tspan content", () => {
  const source = svg('<title>a &amp; b</title><!-- <script>alert(1)</script> --><desc>d</desc><text x="1" y="2">hi<tspan>there</tspan></text>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.ok(result.svg.includes("<title>a &amp; b</title>"));
  assert.ok(result.svg.includes("<desc>d</desc>"));
  assert.ok(result.svg.includes("<text"));
  assert.ok(result.svg.includes("hi"));
  assert.ok(result.svg.includes("there"));
  assert.ok(!result.svg.includes("script"));
});

test("keeps markup-looking text as escaped text with the stand-in serializer", () => {
  const { result } = runSanitizer(svg("<text>&lt;script&gt;alert(1)&lt;/script&gt;</text>"));
  assert.equal(result.ok, true);
  assert.ok(!result.svg.includes("<script"));
  assert.ok(result.svg.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("ignores trailing text after the root and never appends extra markup", () => {
  const { result } = runSanitizer(`${svg("")}alert(1)`);
  assert.equal(result.ok, true);
  assert.ok(result.svg.startsWith("<svg class="));
  assert.ok(result.svg.endsWith("</svg>"));
  assert.ok(!result.svg.includes("alert"));
  assertScopedTheme(result.svg);
});

test("rejects trailing markup after the root", () => {
  expectFailure(`${svg("")}<script>alert(1)</script>`, "multiple-roots");
});

test("rejects event handler attributes before the parser is created", () => {
  const sources = [
    svg('<g onclick="alert(1)"><path d="M0 0"/></g>'),
    svg('<path ONLOAD="javascript:alert(1)" d="M0 0"/>'),
    svg('<path onbegin="x" d="M0 0"/>'),
    svg('<path x:onclick="alert(1)" d="M0 0"/>'),
    svg('<path on="x" d="M0 0"/>'),
    svg('<path one="1" d="M0 0"/>'),
    svg('<path onload = "x"/>'),
    svg('<path onload="a>b"/>'),
    svg('<path onload="x"/>'),
  ];
  for (const source of sources) {
    const { result, stats } = runSanitizer(source);
    assert.equal(result.ok, false, source);
    assert.equal(result.reason, "active-content-forbidden", source);
    assert.equal(result.detail, "event-attribute");
    assert.equal(stats.parseCalls, 0);
  }
});

test("does not flag event-like text in values, comments, CDATA or script bodies", () => {
  const sources = [
    svg('<path d="M0 0" data-hint="onload=alert(1)"/>'),
    svg("<desc>onload=</desc>"),
    svg("<desc><![CDATA[onload=||foo]]></desc>"),
    svg('<!-- onload= --><path d="M0 0"/>'),
    svg('<script type="text/javascript">const value = "foo onload=";</script><path d="M0 0"/>'),
    svg('<text data-hint="a>b onload=\'x\'">onload=</text>'),
  ];
  for (const source of sources) {
    const { result, stats } = runSanitizer(source);
    assert.equal(result.ok, true, source);
    assert.equal(stats.parseCalls, 1);
  }
  const dataOnload = runSanitizer(svg('<path data-onload="x" d="M0 0"/>'));
  assert.equal(dataOnload.result.ok, true);
  assert.equal(dataOnload.result.removedAttributes, 1);
});

test("fails closed on malformed markup during the lexical preflight", () => {
  expectPreflightFailure(svg('<path d="M0 0>'), "attribute-quote");
  expectPreflightFailure(svg("<path/><<"), "element-name");
  expectPreflightFailure(svg("<script>const value = a<b;</script>"), "script-body");
  expectPreflightFailure("<svg><path/></sv", "end-tag");
  expectPreflightFailure("<svg><path d=M0 M0/></svg>", "attribute-quote");
});

test("keeps only same-document fragment references", () => {
  const source = svg('<symbol id="g1"><path d="M0 0"/></symbol><use href="https://evil.example/x"/><use href="//evil.example/x"/><use href="javascript:alert(1)"/><use href="data:image/svg+xml,x"/><use href="relative.svg"/><use href="#g1"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 5);
  assert.ok(!result.svg.includes("evil.example"));
  assert.ok(!result.svg.includes("javascript"));
  assert.ok(!result.svg.includes("data:image"));
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.ok(result.svg.includes(`href="#${ids[0]}"`));
});

test("validates xlink:href only in the official namespace", () => {
  const official = runSanitizer(`<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}"><symbol id="s"><path d="M0 0"/></symbol><use xlink:href="#s"/></svg>`);
  assert.equal(official.result.ok, true);
  assert.equal(official.result.removedAttributes, 0);
  const officialIds = readIds(official.result.svg);
  assert.equal(officialIds.length, 1);
  assert.ok(official.result.svg.includes(`xlink:href="#${officialIds[0]}"`));
  const useElement = findOutputElement(official.stats.outputRoot, "use");
  assert.equal(useElement.attributes.get("xlink:href").namespaceURI, XLINK_NS);
  assert.equal(useElement.attributes.get("xlink:href").value, `#${officialIds[0]}`);

  const hostile = runSanitizer(`<svg xmlns="${SVG_NS}" xmlns:xlink="urn:evil"><symbol id="s"><path d="M0 0"/></symbol><use xlink:href="#s"/></svg>`);
  assert.equal(hostile.result.ok, true);
  assert.equal(hostile.result.removedAttributes, 1);
  assert.ok(!hostile.result.svg.includes("xlink:href"));
});

test("checks decoded entity values instead of the raw attribute text", () => {
  const source = svg('<symbol id="g1"><path d="M0 0"/></symbol><use href="&#x23;g1"/><use href="&#106;avascript:alert(1)"/><use href="#&#32;g1"/><use href="&#9;#g1"/><use href="#g1&#32;"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 4);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.ok(result.svg.includes(`href="#${ids[0]}"`));
  assert.ok(!result.svg.includes("javascript"));
});

test("rejects href values with whitespace, controls or malformed fragments", () => {
  const source = svg('<use href="# a"/><use href=" #a"/><use href="#a b"/><use href="#"/><use href="##a"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 5);
});

test("removes attributes in unknown namespaces", () => {
  const source = `<svg xmlns="${SVG_NS}" xmlns:xml="http://www.w3.org/XML/1998/namespace"><path xml:space="preserve" d="M0 0"/></svg>`;
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 1);
  assert.ok(!result.svg.includes("xml:space"));
});

test("keeps known data attributes and rejects arbitrary ones", () => {
  const source = svg('<path d="M0 0" data-width="abc" data-height="13" data-typst-layout="bogus" data-typst-theme="applied" data-render-typst="key-1" data-unknown="x"/>', ' data-width="138" data-height="13" data-typst-layout="measured"');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 3);
  assert.ok(result.svg.includes('data-width="138"'));
  assert.ok(result.svg.includes('data-height="13"'));
  assert.ok(result.svg.includes('data-typst-layout="measured"'));
  assert.ok(result.svg.includes('data-typst-theme="applied"'));
  assert.ok(result.svg.includes('data-render-typst="key-1"'));
  assert.ok(!result.svg.includes("data-unknown"));
  assert.ok(!result.svg.includes("bogus"));
});

test("keeps the first valid id and drops duplicates and malformed ids", () => {
  const source = svg('<path id="dup" d="M0 0"/><path id="dup" d="M1 1"/><path id="has space" d="M2 2"/><use href="#dup"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 2);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.ok(!ids.includes("dup"));
  assert.ok(!result.svg.includes("has space"));
  assert.ok(result.svg.includes(`href="#${ids[0]}"`));
});

test("drops references to ids that do not survive sanitization", () => {
  const source = svg('<foreignObject><path id="hidden" d="M0 0"/></foreignObject><use href="#hidden"/><path fill="url(#hidden)" d="M1 1"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 2);
  assert.equal(result.removedAttributes, 2);
  assert.ok(!result.svg.includes("hidden"));
});

test("accepts local gradient and clip references that resolve", () => {
  const source = svg('<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient><clipPath id="c"><rect width="1" height="1"/></clipPath></defs><path d="M0 0" fill="url(#g)" clip-path="url(#c)"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 0);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 2);
  assert.ok(result.svg.includes(`fill="url(#${ids[0]})"`));
  assert.ok(result.svg.includes(`clip-path="url(#${ids[1]})"`));
});

test("allows only the closed paint grammar", () => {
  const source = svg(
    '<path fill="currentColor"/><path fill="none"/><path fill="#abc"/><path fill="#aabbcc"/><path fill="black"/>' +
      '<path fill="rgb(1, 2, 3)"/><path fill="rgb(1 2 3)"/><path fill="hsl(120, 50%, 50%)"/>' +
      '<path fill="rgb(300,0,0)"/><path fill="expression(alert(1))"/><path fill="url(https://evil.example/x)"/>' +
      '<path fill="url(#missing)"/><path fill="var(--glyph_fill)"/><path fill="var(--glyph_fill, red)"/><path fill="var(--evil)"/>',
  );
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 6);
  assert.ok(result.svg.includes('fill="currentcolor"'));
  assert.ok(result.svg.includes('fill="none"'));
  assert.ok(result.svg.includes('fill="#abc"'));
  assert.ok(result.svg.includes('fill="black"'));
  assert.ok(result.svg.includes('fill="rgb(1, 2, 3)"'));
  assert.ok(result.svg.includes('fill="var(--glyph_fill)"'));
  assert.ok(!result.svg.includes("expression"));
  assert.ok(!result.svg.includes("evil.example"));
  assert.ok(!result.svg.includes("var(--evil)"));
});

test("validates style attributes with the same declaration grammar", () => {
  const source = svg(
    '<path style="fill:var(--b3-graph-doc-point);stroke:currentColor;stroke-width:1.5;opacity:0.8" d="M0 0"/>' +
      '<path style="behavior:url(#x)" d="M1 1"/><path style="fill:url(https://evil.example/x)" d="M2 2"/>' +
      '<path style="background:url(javascript:alert(1))" d="M3 3"/><path style="fill:expression(alert(1))" d="M4 4"/>' +
      '<path style="fill:#fff;stroke:url(#missing)" d="M5 5"/><path style="color:\\75 rl(evil)" d="M6 6"/>' +
      '<path style="margin:0 auto;display:block;vertical-align:-0.6018em" d="M7 7"/>',
  );
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 6);
  assert.ok(result.svg.includes('style="fill:var(--b3-graph-doc-point);stroke:currentcolor;stroke-width:1.5;opacity:0.8"'));
  assert.ok(result.svg.includes('style="margin:0 auto;display:block;vertical-align:-0.6018em"'));
  assert.ok(!result.svg.includes("behavior"));
  assert.ok(!result.svg.includes("expression"));
  assert.ok(!result.svg.includes("evil.example"));
});

test("rejects host positioning declarations in style attributes", () => {
  const source = svg('<path d="M0 0" style="position:fixed;top:0;left:0;inset:0"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 1);
  assert.ok(!result.svg.includes("position"));
  assert.ok(!result.svg.includes("inset"));
});

test("maps url references inside style attributes to emitted fresh ids", () => {
  const source = svg('<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path d="M0 0" style="fill:url(#g);clip-path:url(#g)"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 0);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.ok(result.svg.includes(`style="fill:url(#${ids[0]});clip-path:url(#${ids[0]})"`));
});

test("removes every input stylesheet and emits one scoped trusted theme", () => {
  const source = svg('<style data-typst-theme="applied">path {fill: var(--b3-graph-doc-point); stroke: var(--b3-graph-doc-point);} .typst-text path { stroke-width: 0.5; }</style><path d="M0 0"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 1);
  assert.equal(result.removedAttributes, 0);
  assertScopedTheme(result.svg);
  assert.ok(!result.svg.includes("b3-graph-doc-point"));
  assert.ok(!result.svg.includes("typst-text path"));
  assert.ok(result.svg.indexOf("<style") < result.svg.indexOf("<path"));
});

test("removes unsafe author stylesheets before they can reach the host stylesheet scope", () => {
  const cases = [
    ["<style>@import url(https://evil.example/x);path{fill:red}</style>", "@import"],
    ["<style>path{fill:url(https://evil.example/x)}</style>", "evil.example"],
    ["<style>path:has(g){fill:red}</style>", ":has"],
    ["<style>div path{fill:red}</style>", "div path"],
    ["<style>path{fill:red}/* hidden */</style>", "hidden"],
    ["<style>path{fill:\\75 rl(red)}</style>", "rl("],
    ["<style><![CDATA[path{fill:red}<script>alert(1)</script>]]></style>", "<script"],
    ["<style><![CDATA[path{fill:var(--glyph_fill,red)}]]></style>", "red)"],
  ];
  for (const [stylesheet, forbidden] of cases) {
    const { result } = runSanitizer(svg(stylesheet));
    assert.equal(result.ok, true, stylesheet);
    assert.equal(result.removedElements, 1, stylesheet);
    assertScopedTheme(result.svg);
    assert.ok(!result.svg.includes(forbidden), `${stylesheet} must drop ${forbidden}`);
  }
});

test("does not import author stylesheet url references even when they resolve locally", () => {
  const local = runSanitizer(svg('<defs><linearGradient id="grad"><stop offset="0" stop-color="#fff"/></linearGradient></defs><style>path{fill:url(#grad)}</style><path d="M0 0"/>'));
  assert.equal(local.result.ok, true);
  assert.equal(local.result.removedElements, 1);
  assertScopedTheme(local.result.svg);
  assert.ok(!local.result.svg.includes("path{fill:url"));
  assert.equal(readIds(local.result.svg).length, 1);
  const missing = runSanitizer(svg("<style>path{fill:url(#missing)}</style>"));
  assert.equal(missing.result.ok, true);
  assert.equal(missing.result.removedElements, 1);
  assert.ok(!missing.result.svg.includes("url(#missing)"));
  assertScopedTheme(missing.result.svg);
});

test("does not keep a safe-looking author stylesheet", () => {
  const { result } = runSanitizer(svg('<style>path{fill:#fff}</style><path d="M0 0"/>'));
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 1);
  assertScopedTheme(result.svg);
  assert.ok(!result.svg.includes("path{fill:#fff}"));
});

test("never emits host-wide author selectors such as wildcard rules", () => {
  const source = svg('<style>*{opacity:0}</style><style>svg{display:none}</style><style>path{fill:red}</style><path d="M0 0"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 3);
  const scope = assertScopedTheme(result.svg);
  assert.ok(!result.svg.includes("*{"));
  assert.ok(!result.svg.includes("svg{"));
  assert.ok(!result.svg.includes("path{"));
  assert.ok(!result.svg.includes("opacity:0"));
  assert.ok(result.svg.includes(`.typst-safe-${scope}{fill:none}`));
});

test("removes nested author stylesheets while keeping the scoped theme", () => {
  const { result } = runSanitizer(svg('<defs><style>@import url(https://evil.example/x)</style></defs><path d="M0 0"/>'));
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 1);
  assertScopedTheme(result.svg);
  assert.ok(!result.svg.includes("evil.example"));
  assert.ok(!result.svg.includes("style>@import"));
});

test("replaces an empty author stylesheet with the scoped theme", () => {
  const { result } = runSanitizer(svg('<style></style><path d="M0 0"/>'));
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 1);
  assertScopedTheme(result.svg);
  assert.ok(result.svg.indexOf("<style") < result.svg.indexOf("<path"));
});

test("drops references whose targets existed only inside removed stylesheets", () => {
  const nested = runSanitizer(svg('<style><path id="hostTarget" d="M0 0"/></style><use href="#hostTarget"/><path fill="url(#hostTarget)" d="M1 1"/>'));
  assert.equal(nested.result.ok, true);
  assert.equal(nested.result.removedElements, 2);
  assert.equal(nested.result.removedAttributes, 2);
  assert.ok(!nested.result.svg.includes("hostTarget"));
  const unsafe = runSanitizer(svg('<style>@import url(https://evil.example/x)<path id="hostTarget"/></style><use href="#hostTarget"/>'));
  assert.equal(unsafe.result.ok, true);
  assert.equal(unsafe.result.removedElements, 2);
  assert.ok(!unsafe.result.svg.includes("hostTarget"));
  assert.ok(!unsafe.result.svg.includes("evil.example"));
});

test("maps forward references to the ids that are actually emitted", () => {
  const source = svg('<use href="#later"/><defs><path id="later" d="M0 0"/></defs>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 0);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.ok(result.svg.includes(`href="#${ids[0]}"`));
  assert.ok(result.svg.indexOf("<use") < result.svg.indexOf(`id="${ids[0]}"`));
});

test("uses a fresh id namespace for every sanitized output", () => {
  const source = svg('<defs><path id="shared" d="M0 0"/></defs><use href="#shared"/>');
  const first = runSanitizer(source).result;
  const second = runSanitizer(source).result;
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  const firstIds = readIds(first.svg);
  const secondIds = readIds(second.svg);
  assert.equal(firstIds.length, 1);
  assert.equal(secondIds.length, 1);
  assert.notEqual(firstIds[0], secondIds[0]);
  assert.ok(first.svg.includes(`href="#${firstIds[0]}"`));
  assert.ok(second.svg.includes(`href="#${secondIds[0]}"`));
  assert.ok(!first.svg.includes(secondIds[0]));
  assert.ok(!second.svg.includes(firstIds[0]));
});

test("does not resolve references to ids that exist only in the host document", () => {
  const source = svg('<use href="#hostGlyph"/><path fill="url(#hostGlyph)" d="M0 0"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 2);
  assert.deepEqual(readIds(result.svg), []);
  assert.ok(!result.svg.includes("hostGlyph"));
});

test("keeps repeated sanitize passes bounded and self-consistent", () => {
  const start = svg('<defs><path id="g0" d="M0 0"/></defs><use href="#g0"/><style>*{opacity:0}</style><g class="typst-text"><path id="g0" d="M1 1"/></g>');
  let current = start;
  let previousIds = [];
  for (let round = 0; round < 10; round += 1) {
    const { result } = runSanitizer(current);
    assert.equal(result.ok, true, `round ${round}`);
    current = result.svg;
    const ids = readIds(current);
    assert.equal(ids.length, 1, `round ${round}`);
    assert.match(ids[0], /^[A-Za-z][A-Za-z0-9]*-i\d+$/);
    assert.ok(ids[0].length <= 40);
    assert.ok(current.includes(`href="#${ids[0]}"`));
    for (const previousId of previousIds) assert.ok(!current.includes(previousId));
    previousIds = ids;
    assert.equal((current.match(/<style[\s>]/g) ?? []).length, 1);
    const scopeTokens = readRootClass(current).split(" ").filter((token) => token.startsWith("typst-safe-"));
    assert.equal(scopeTokens.length, 1);
    assert.equal(readStyleText(current), themeFor(scopeTokens[0].slice("typst-safe-".length)));
  }
});

test("keeps author classes, drops stale generated scopes and bounds class growth", () => {
  const source = svg('<path d="M0 0"/>', ' class="typst-doc typst-safe-stalescope outline_glyph"');
  const first = runSanitizer(source).result;
  assert.equal(first.ok, true);
  const firstTokens = readRootClass(first.svg).split(" ");
  assert.deepEqual(firstTokens.filter((token) => !token.startsWith("typst-safe-")), ["typst-doc", "outline_glyph"]);
  assert.equal(firstTokens.filter((token) => token.startsWith("typst-safe-")).length, 1);
  assert.ok(!first.svg.includes("stalescope"));
  const second = runSanitizer(first.svg).result;
  assert.equal(second.ok, true);
  const secondTokens = readRootClass(second.svg).split(" ");
  assert.equal(secondTokens.length, firstTokens.length);
  assert.equal(secondTokens.filter((token) => token.startsWith("typst-safe-")).length, 1);
  assert.notEqual(firstTokens.find((token) => token.startsWith("typst-safe-")), secondTokens.find((token) => token.startsWith("typst-safe-")));
  const nested = runSanitizer(svg('<g class="typst-safe-old"><path d="M0 0"/></g>')).result;
  assert.equal(nested.ok, true);
  assert.equal(nested.removedAttributes, 1);
  assert.ok(!nested.svg.includes("typst-safe-old"));
});

test("fails closed on invalid or unusable scope factories", () => {
  const invalidFactories = [() => "", () => "bad scope", () => "x", () => "*{opacity:0}", () => 42, () => undefined];
  for (const factory of invalidFactories) {
    const { result, stats } = runSanitizer(svg('<path d="M0 0"/>'), { scopeFactory: factory });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "unique-scope-unavailable");
    assert.equal(result.detail, "scope-factory");
    assert.equal(stats.parseCalls, 0);
  }
  const accepted = runSanitizer(svg('<path d="M0 0"/>'), { scopeFactory: () => "Custom12345" });
  assert.equal(accepted.result.ok, true);
  assert.ok(accepted.result.svg.includes(".typst-safe-Custom12345{fill:none}"));
});

test("fails closed when no cryptographic random source is available", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const parserFactory = () => ({ parseFromString: (text) => parseFakeXml(text, {}) });
  const serializerFactory = () => ({ serializeToString: (node) => serializeFakeElement(node) });
  try {
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    const result = sanitizeSvg(svg('<path d="M0 0"/>'), { parserFactory, serializerFactory });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "unique-scope-unavailable");
    assert.equal(result.detail, "crypto");
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "crypto", descriptor);
    else delete globalThis.crypto;
  }
});

test("uses the ambient crypto source for fresh default scopes", () => {
  const parserFactory = () => ({ parseFromString: (text) => parseFakeXml(text, {}) });
  const serializerFactory = () => ({ serializeToString: (node) => serializeFakeElement(node) });
  const source = svg('<defs><path id="shared" d="M0 0"/></defs><use href="#shared"/>');
  const first = sanitizeSvg(source, { parserFactory, serializerFactory });
  const second = sanitizeSvg(source, { parserFactory, serializerFactory });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  const firstIds = readIds(first.svg);
  const secondIds = readIds(second.svg);
  assert.equal(firstIds.length, 1);
  assert.equal(secondIds.length, 1);
  assert.notEqual(firstIds[0], secondIds[0]);
  assert.ok(!first.svg.includes("shared"));
  assert.ok(!second.svg.includes("shared"));
});

test("keeps the real SDK root shape while dropping foreign markup and rebuilding the stylesheet", () => {
  const source = `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" xmlns:h5="http://www.w3.org/1999/xhtml" class="typst-doc" data-width="138" data-height="13" data-page-width="793.7007874015749" data-page-height="1122.5196850393702" data-tid="1" viewBox="0 0 138 13" fill="none" style="overflow:visible"><style>.typst-text{pointer-events:bounding-box}.tsel span,.tsel a{position:fixed;color:transparent;transition:color .2s}@keyframes blink{from{opacity:1}to{opacity:0}}.outline_glyph path,path.outline_glyph{fill:var(--glyph_fill,var(--typst-math-fill,currentColor));stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor));}</style><defs><path id="g1" d="M0 0L1 1"/></defs><g class="typst-text" data-hint="glyph"><use xlink:href="#g1"/></g><foreignObject><h5:div>html</h5:div></foreignObject><script>alert(1)</script></svg>`;
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 4);
  assert.equal(result.removedAttributes, 1);
  const scope = assertScopedTheme(result.svg);
  assert.deepEqual(readRootClass(result.svg).split(" "), ["typst-doc", `typst-safe-${scope}`]);
  assert.ok(result.svg.includes('data-tid="1"'));
  assert.ok(result.svg.includes('data-page-width="793.7007874015749"'));
  assert.ok(result.svg.includes('data-page-height="1122.5196850393702"'));
  assert.ok(result.svg.includes('data-hint="glyph"'));
  assert.ok(result.svg.includes('fill="none"'));
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.ok(result.svg.includes(`xlink:href="#${ids[0]}"`));
  assert.ok(!result.svg.includes("xmlns:h5"));
  assert.ok(!result.svg.includes("foreignObject"));
  assert.ok(!result.svg.includes("script"));
  assert.ok(!result.svg.includes("position:fixed"));
  assert.ok(!result.svg.includes("@keyframes"));
  assert.ok(!result.svg.includes("pointer-events"));
  assert.ok(!result.svg.includes("overflow:visible"));
  assert.ok(result.svg.indexOf("<style") < result.svg.indexOf("<defs"));
});

test("rejects malformed values on the added Typst data attributes", () => {
  const longHint = "h".repeat(513);
  const source = svg(`<path d="M0 0" data-page-width="abc" data-page-height="-1" data-tid="bad id" data-hint="${longHint}"/>`);
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 4);
  assert.ok(!result.svg.includes("data-page-width"));
  assert.ok(!result.svg.includes("data-tid"));
});

test("counts a removed style element with nested markup", () => {
  const { result } = runSanitizer(svg('<style><path d="M0 0"/></style>'));
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 2);
  assert.ok(!result.svg.includes("<path"));
  assertScopedTheme(result.svg);
});

test("accepts CDATA stylesheet text and drops the author rule", () => {
  const { result } = runSanitizer(svg('<style><![CDATA[path{fill:#fff}]]></style>'));
  assert.equal(result.ok, true);
  assert.equal(result.removedElements, 1);
  assert.ok(!result.svg.includes("path{fill:#fff}"));
  assertScopedTheme(result.svg);
});

test("enforces node, depth, attribute and attribute-value budgets", () => {
  expectFailure(svg("<g><path/><rect/></g>"), "limit-exceeded", { limits: { maxNodes: 3 } });
  expectFailure(svg("<style><path/></style>"), "limit-exceeded", { limits: { maxNodes: 2 } });
  expectFailure(svg("<g><path/></g>"), "limit-exceeded", { limits: { maxDepth: 2 } });
  expectFailure(svg('<path x="1" y="2" d="M0 0"/>'), "limit-exceeded", { limits: { maxAttributesPerElement: 2 } });
  expectFailure(svg('<path d="M0 0L10 10Z"/>'), "limit-exceeded", { limits: { maxAttributeValueLength: 8 } });
});

test("reports the budget name as the failure detail", () => {
  const result = expectFailure(svg("<g><path/></g>"), "limit-exceeded", { limits: { maxDepth: 2 } });
  assert.equal(result.detail, "depth");
});

test("allows the documented budgets at their boundaries", () => {
  const nodes = runSanitizer(svg("<g><path/></g>"), { limits: { maxNodes: 3 } });
  assert.equal(nodes.result.ok, true);
  const depth = runSanitizer(svg("<g><path/></g>"), { limits: { maxDepth: 3 } });
  assert.equal(depth.result.ok, true);
  const attributes = runSanitizer(svg('<path x="1" y="2"/>'), { limits: { maxAttributesPerElement: 2 } });
  assert.equal(attributes.result.ok, true);
});

test("maps the SDK CJK glyph ID containing plus to a fresh safe fragment", () => {
  const source = svg('<defs><path id="gx6V1En+n" class="outline_glyph" d="M177 844L166 836Z"/></defs><use x="2000" href="#gx6V1En+n"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.match(ids[0], /^[A-Za-z][A-Za-z0-9]*-i\d+$/);
  assert.ok(result.svg.includes(`href="#${ids[0]}"`));
  assert.ok(result.svg.includes('d="M177 844L166 836Z"'));
  assert.ok(!result.svg.includes("gx6V1En+n"));
});

test("maps plus fragments consistently across forward xlink paint and clip references", () => {
  const source = `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}"><use href="#glyph+one"/><use xlink:href="#glyph+one"/><defs><path id="glyph+one" d="M0 0L3 4Z"/><linearGradient id="gradient+one"><stop offset="0" stop-color="#fff"/></linearGradient><clipPath id="clip+one"><rect width="3" height="4"/></clipPath></defs><path d="M1 1L2 2" fill="url(#gradient+one)" clip-path="url(#clip+one)" style="stroke:url(#gradient+one)"/></svg>`;
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 3);
  assert.ok(result.svg.includes(`href="#${ids[0]}"`));
  assert.ok(result.svg.includes(`xlink:href="#${ids[0]}"`));
  assert.ok(result.svg.includes(`fill="url(#${ids[1]})"`));
  assert.ok(result.svg.includes(`clip-path="url(#${ids[2]})"`));
  assert.ok(result.svg.includes(`style="stroke:url(#${ids[1]})"`));
});

test("plus support does not preserve external malformed encoded or removed fragment targets", () => {
  const invalid = ["/glyph+one", "../glyph+one", "glyph:one", "glyph%2Bone", "glyph one", "glyph(one)", "glyph\\one", "glyph&#34;one", "+glyph", "g".repeat(129)];
  for (const id of invalid) {
    const { result } = runSanitizer(svg(`<defs><path id="${id}" d="M0 0"/></defs><use href="#${id}"/>`));
    assert.equal(result.ok, true, id);
    assert.deepEqual(readIds(result.svg), [], id);
    assert.ok(!/<use\b[^>]*href=/.test(result.svg), id);
  }
  const source = svg('<foreignObject><path id="removed+one" d="M0 0"/></foreignObject><use href="#removed+one"/><defs><path id="safe+one" d="M0 0"/></defs><use href="https://evil.example/glyph+one"/><use href="//evil.example/glyph+one"/><use href="javascript:alert(1)"/><use href="#safe%2Bone"/><use href="#safe+one"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.equal((result.svg.match(/href=/g) ?? []).length, 1);
  assert.ok(result.svg.includes(`href="#${ids[0]}"`));
  assert.ok(!result.svg.includes("evil.example"));
  assert.ok(!result.svg.includes("removed+one"));
});

test("plus glyph targets respect the 128 character limit and survive repeated sanitization", () => {
  const id = `g${"+".repeat(127)}`;
  let source = svg(`<defs><path id="${id}" class="outline_glyph" d="M0 0L3 4Z"/></defs><use href="#${id}"/>`);
  const previousIds = [];
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const { result } = runSanitizer(source);
    assert.equal(result.ok, true);
    const ids = readIds(result.svg);
    assert.equal(ids.length, 1);
    assert.ok(result.svg.includes(`href="#${ids[0]}"`));
    assert.ok(result.svg.includes('d="M0 0L3 4Z"'));
    assert.ok(!previousIds.includes(ids[0]));
    previousIds.push(ids[0]);
    source = result.svg;
  }
});

test("maps standard unpadded base64 glyph IDs containing slash without emitting source tokens", () => {
  const glyphId = `g${Buffer.from([255, 239, 1]).toString("base64").replace(/=+$/, "")}`;
  assert.ok(glyphId.includes("/"));
  assert.ok(glyphId.includes("+"));
  let source = `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}"><use href="#${glyphId}"/><use xlink:href="#${glyphId}"/><defs><path id="${glyphId}" d="M0 0L3 4Z"/><linearGradient id="gradient/one"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path d="M1 2" fill="url(#gradient/one)" style="stroke:url(#gradient/one)"/></svg>`;
  for (let pass = 0; pass < 3; pass += 1) {
    const { result } = runSanitizer(source);
    assert.equal(result.ok, true);
    const ids = readIds(result.svg);
    assert.equal(ids.length, 2);
    for (const id of ids) assert.match(id, /^[A-Za-z][A-Za-z0-9]*-i\d+$/);
    assert.equal((result.svg.match(/href=/g) ?? []).length, 2);
    assert.ok(result.svg.includes(`href="#${ids[0]}"`));
    assert.ok(result.svg.includes(`xlink:href="#${ids[0]}"`));
    assert.ok(result.svg.includes(`fill="url(#${ids[1]})"`));
    assert.ok(result.svg.includes(`style="stroke:url(#${ids[1]})"`));
    assert.ok(!result.svg.includes(glyphId));
    assert.ok(!result.svg.includes("gradient/one"));
    source = result.svg;
  }
});

test("slash fragments still require an exact surviving target and cannot name another document", () => {
  const source = svg('<defs><path id="glyph/one" d="M0 0L1 1"/></defs><foreignObject><path id="removed/one" d="M0 0"/></foreignObject><use href="#glyph/one"/><use href="glyph/one"/><use href="/glyph/one"/><use href="../glyph/one"/><use href="https://evil.example/x#glyph/one"/><use href="//evil.example/x#glyph/one"/><use href="#glyph%2Fone"/><use href="#../glyph/one"/><use href="#removed/one"/><use href="#missing/one"/>');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  const ids = readIds(result.svg);
  assert.equal(ids.length, 1);
  assert.equal((result.svg.match(/href=/g) ?? []).length, 1);
  assert.ok(result.svg.includes(`href="#${ids[0]}"`));
  assert.ok(!result.svg.includes("evil.example"));
  assert.ok(!result.svg.includes("glyph/one"));
  const maxId = `g${"/".repeat(127)}`;
  const accepted = runSanitizer(svg(`<path id="${maxId}" d="M0 0"/><use href="#${maxId}"/>`)).result;
  assert.equal(accepted.ok, true);
  assert.equal(readIds(accepted.svg).length, 1);
  assert.equal((accepted.svg.match(/href=/g) ?? []).length, 1);
  const oversized = runSanitizer(svg(`<path id="${maxId}/" d="M0 0"/><use href="#${maxId}/"/>`)).result;
  assert.equal(oversized.ok, true);
  assert.deepEqual(readIds(oversized.svg), []);
  assert.ok(!/href=/.test(oversized.svg));
});

test("preserves negative viewBox geometry and inline vertical alignment", () => {
  const source = svg('<path d="M0 0" style="vertical-align:-0.6018em;display:inline;margin:0 auto"/>', ' viewBox="0 -0.7290411 138 13.7290411" data-width="138" data-height="13.7290411" overflow="hidden" data-typst-layout="measured" data-render-typst="f7a1c2d3e4b5"');
  const { result } = runSanitizer(source);
  assert.equal(result.ok, true);
  assert.equal(result.removedAttributes, 0);
  assert.ok(result.svg.includes('viewBox="0 -0.7290411 138 13.7290411"'));
  assert.ok(result.svg.includes('overflow="hidden"'));
  assert.ok(result.svg.includes('data-typst-layout="measured"'));
  assert.ok(result.svg.includes('data-render-typst="f7a1c2d3e4b5"'));
  assert.ok(result.svg.includes('style="vertical-align:-0.6018em;display:inline;margin:0 auto"'));
});

test("E3-03：内嵌图片放行，只接受 data:image base64 与片段引用", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const allowed = runSanitizer(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="data:image/png;base64,${png}" width="10" height="10"/></svg>`).result;
  assert.equal(allowed.ok, true);
  assert.equal(allowed.svg.includes("<image"), true, "内嵌 PNG 必须保留");
  assert.equal(allowed.svg.includes("data:image/png;base64,"), true);

  const blocked = [
    '<image href="https://example.com/a.png"/>',
    '<image href="http://example.com/a.png"/>',
    '<image href="file:///etc/passwd"/>',
    '<image href="javascript:alert(1)"/>',
    '<image href="data:text/html;base64,AAA"/>',
    '<image href="data:image/svg+xml;base64,AAA"/>',
  ];
  for (const image of blocked) {
    const result = runSanitizer(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${image}</svg>`).result;
    assert.equal(/data:image\/(png|jpeg|jpg|gif|webp);base64/i.test(result.svg), false, image);
    assert.equal(/(?:href|src)\s*=\s*["'](?!#)[^"']+/i.test(result.svg), false, `${image} 的 href 必须被剥掉`);
  }
});
