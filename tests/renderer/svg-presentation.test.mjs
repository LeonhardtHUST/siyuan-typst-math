import assert from "node:assert/strict";
import test from "node:test";
import {
  mountSanitizedSvg,
  secureExistingSvg,
  serializePresentedSvg,
  SvgPresentationError,
  svgPresentationMarkerAttribute,
  svgPresentationPolicyVersion,
  validatePresentedSvgGeometry,
} from "../../src/renderer/svg-presentation.ts";
import { sanitizeSvg } from "../../src/renderer/svg-sanitizer.ts";
import {
  applyBlockPresentationTheme,
  presentBlockMath,
} from "../../src/renderer/block-presentation.ts";
import { presentCompileDiagnostic } from "../../src/renderer/diagnostic-view.ts";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

class FakeElement {
  constructor(localName, namespaceURI, ownerDocument) {
    this.nodeType = 1;
    this.localName = localName;
    this.tagName = localName;
    this.namespaceURI = namespaceURI;
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.childNodes = [];
    this.bbox = null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  setAttributeNS(namespaceURI, name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  appendChild(node) {
    this.childNodes.push(node);
    node.parentNode = this;
    return node;
  }

  append(...nodes) {
    for (const node of nodes) {
      this.appendChild(node);
    }
  }

  get firstElementChild() {
    return this.childNodes.find((node) => node.nodeType === 1) ?? null;
  }

  get textContent() {
    return this.childNodes
      .map((node) => (node.nodeType === 3 ? node.data : node.textContent))
      .join("");
  }

  set textContent(value) {
    this.childNodes = [];
    if (value !== "") {
      this.appendChild({ nodeType: 3, data: String(value) });
    }
  }

  getBBox() {
    if (typeof this.bbox === "function") {
      return this.bbox();
    }
    throw new Error("fake element has no layout box");
  }
}

function createTextNode(data) {
  return { nodeType: 3, data: String(data) };
}

function createFakeOutputDocument() {
  const documentRef = {
    createElementNS(namespaceURI, qualifiedName) {
      return new FakeElement(qualifiedName, namespaceURI, documentRef);
    },
    createTextNode(data) {
      return createTextNode(data);
    },
  };
  documentRef.documentElement = new FakeElement("svg", SVG_NAMESPACE, documentRef);
  return documentRef;
}

function cloneHostNode(node, ownerDocument) {
  if (node.nodeType === 3 || node.nodeType === 4) {
    return createTextNode(node.data ?? "");
  }
  const clone = new FakeElement(node.localName, node.namespaceURI, ownerDocument);
  for (const [name, value] of node.attributes) {
    clone.attributes.set(name, value);
  }
  for (const child of node.childNodes) {
    clone.appendChild(cloneHostNode(child, ownerDocument));
  }
  return clone;
}

function createFakeHostDocument() {
  const state = {
    importCount: 0,
    importSource: null,
    imported: [],
    createElementCount: 0,
    importFailure: null,
  };
  const documentRef = {
    importNode(node, deep) {
      state.importCount += 1;
      state.importSource = node;
      if (state.importFailure !== null) {
        throw state.importFailure;
      }
      if (deep !== true) {
        throw new Error("importNode must import the subtree");
      }
      const imported = cloneHostNode(node, documentRef);
      state.imported.push(imported);
      return imported;
    },
    createElement() {
      state.createElementCount += 1;
      return new FakeElement("div", null, documentRef);
    },
  };
  return { documentRef, state };
}

function createFakeShadowRoot(documentRef) {
  const state = { replaceCount: 0, children: [], innerHTMLReads: 0, innerHTMLWrites: 0, replaceFailure: null };
  const target = {
    ownerDocument: documentRef,
    get firstElementChild() {
      return state.children.find((node) => node.nodeType === 1) ?? null;
    },
    get childNodes() {
      return state.children.slice();
    },
    replaceChildren(...nodes) {
      if (state.replaceFailure !== null) {
        throw state.replaceFailure;
      }
      state.replaceCount += 1;
      state.children = nodes.slice();
    },
  };
  Object.defineProperty(target, "innerHTML", {
    get() {
      state.innerHTMLReads += 1;
      throw new Error("innerHTML must not be read");
    },
    set() {
      state.innerHTMLWrites += 1;
      throw new Error("innerHTML must not be written");
    },
  });
  return { target, state };
}

function createFakeSvg(markerValue, geometryAttributes = {}, namespaceURI = SVG_NAMESPACE) {
  const element = new FakeElement("svg", namespaceURI, null);
  const attributes = {
    viewBox: "0 0 10 10",
    "data-width": "10",
    "data-height": "10",
    ...geometryAttributes,
  };
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== null && value !== undefined) {
      element.setAttribute(name, String(value));
    }
  }
  if (markerValue !== undefined) {
    element.setAttribute(svgPresentationMarkerAttribute, markerValue);
  }
  return element;
}

function createFakeSanitizer(resultOrFactory) {
  const calls = [];
  const sanitizer = (source) => {
    calls.push(source);
    if (resultOrFactory instanceof Error) {
      throw resultOrFactory;
    }
    return typeof resultOrFactory === "function" ? resultOrFactory(source) : resultOrFactory;
  };
  return { sanitizer, calls };
}

function createFakeSerializer(serialized) {
  const calls = [];
  const serializer = {
    serializeToString(node) {
      calls.push(node);
      if (serialized instanceof Error) {
        throw serialized;
      }
      return serialized;
    },
  };
  return { serializer, calls };
}

function expectPresentationError(callback, reason) {
  let captured = null;
  try {
    callback();
  } catch (error) {
    captured = error;
  }
  assert.ok(captured instanceof SvgPresentationError, `expected SvgPresentationError, received ${String(captured)}`);
  assert.equal(captured.reason, reason);
  return captured;
}

function createFakeMathElement() {
  const attributes = new Map();
  return {
    firstElementChild: { classList: { add() {}, remove() {}, contains: () => false } },
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
  };
}

test("imports the sanitized element and replaces the target in one step", () => {
  const { documentRef, state: documentState } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const { sanitizer, calls } = createFakeSanitizer({ ok: true, svg: "sanitized", element: createFakeSvg() });
  const mounted = mountSanitizedSvg(target, "<svg/>", { sanitizer });
  assert.deepEqual(calls, ["<svg/>"]);
  assert.equal(documentState.importCount, 1);
  assert.equal(documentState.importSource.tagName, "svg");
  assert.equal(state.replaceCount, 1);
  assert.equal(state.children.length, 1);
  assert.equal(state.children[0], mounted);
  assert.equal(mounted.getAttribute(svgPresentationMarkerAttribute), svgPresentationPolicyVersion);
});

test("never reads or writes innerHTML while mounting", () => {
  const { documentRef, state: documentState } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "sanitized", element: createFakeSvg() });
  mountSanitizedSvg(target, "<svg/>", { sanitizer });
  assert.equal(state.innerHTMLReads, 0);
  assert.equal(state.innerHTMLWrites, 0);
  assert.equal(documentState.createElementCount, 0);
});

test("keeps the previous target content when the sanitizer fails", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const previous = createFakeSvg(svgPresentationPolicyVersion);
  state.children = [previous];
  const { sanitizer } = createFakeSanitizer({ ok: false, reason: "active-content-forbidden", detail: "script" });
  const failure = expectPresentationError(() => mountSanitizedSvg(target, "<svg/>", { sanitizer }), "sanitize-failed");
  assert.equal(failure.detail, "active-content-forbidden");
  assert.equal(state.replaceCount, 0);
  assert.deepEqual(state.children, [previous]);
});

test("reports a throwing sanitizer without touching the target", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const { sanitizer } = createFakeSanitizer(new Error("parser exploded"));
  const failure = expectPresentationError(
    () => mountSanitizedSvg(target, "<svg/>", { sanitizer }),
    "sanitize-failed",
  );
  assert.equal(failure.detail, "parser exploded");
  assert.equal(state.replaceCount, 0);
});

test("rejects a sanitizer that produced no native element", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "<svg/>" });
  expectPresentationError(() => mountSanitizedSvg(target, "<svg/>", { sanitizer }), "missing-native-element");
  assert.equal(state.replaceCount, 0);
});

test("rejects a sanitizer element whose root is not an svg", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const htmlRoot = new FakeElement("div", null, null);
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "<div/>", element: htmlRoot });
  expectPresentationError(() => mountSanitizedSvg(target, "<div/>", { sanitizer }), "invalid-root");
  assert.equal(state.replaceCount, 0);
});

test("rejects an empty or non-string svg before calling the sanitizer", () => {
  const { documentRef } = createFakeHostDocument();
  const { target } = createFakeShadowRoot(documentRef);
  const { sanitizer, calls } = createFakeSanitizer({ ok: true, svg: "sanitized", element: createFakeSvg() });
  expectPresentationError(() => mountSanitizedSvg(target, "", { sanitizer }), "sanitize-failed");
  expectPresentationError(() => mountSanitizedSvg(target, 42, { sanitizer }), "sanitize-failed");
  assert.deepEqual(calls, []);
});

test("reports an importNode failure and keeps the old content", () => {
  const { documentRef, state: documentState } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const previous = createFakeSvg(svgPresentationPolicyVersion);
  state.children = [previous];
  documentState.importFailure = new Error("wrong document");
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "sanitized", element: createFakeSvg() });
  const failure = expectPresentationError(
    () => mountSanitizedSvg(target, "<svg/>", { sanitizer }),
    "import-failed",
  );
  assert.equal(failure.detail, "wrong document");
  assert.equal(state.replaceCount, 0);
  assert.deepEqual(state.children, [previous]);
});

test("fails when the target cannot replace its children", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  state.replaceFailure = new Error("read-only root");
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "sanitized", element: createFakeSvg() });
  const failure = expectPresentationError(
    () => mountSanitizedSvg(target, "<svg/>", { sanitizer }),
    "mount-failed",
  );
  assert.equal(failure.detail, "read-only root");
});

test("overwrites a stale policy marker on the sanitizer element", () => {
  const { documentRef } = createFakeHostDocument();
  const { target } = createFakeShadowRoot(documentRef);
  const { sanitizer } = createFakeSanitizer({
    ok: true,
    svg: "sanitized",
    element: createFakeSvg("stale-v0"),
  });
  assert.equal(svgPresentationPolicyVersion, "static-v2");
  const mounted = mountSanitizedSvg(target, "<svg/>", { sanitizer, policyVersion: "custom-policy" });
  assert.equal(mounted.getAttribute(svgPresentationMarkerAttribute), "custom-policy");
});

test("serializes the presented root through the injected XML serializer", () => {
  const { serializer, calls } = createFakeSerializer('<svg xmlns="http://www.w3.org/2000/svg"/>');
  const root = createFakeSvg(svgPresentationPolicyVersion);
  const serialized = serializePresentedSvg(root, { serializer });
  assert.equal(serialized, '<svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.deepEqual(calls, [root]);
});

test("rejects serializing a non-svg or empty serializer output", () => {
  const { serializer } = createFakeSerializer("");
  expectPresentationError(() => serializePresentedSvg(new FakeElement("div", null, null), { serializer }), "invalid-root");
  expectPresentationError(() => serializePresentedSvg(createFakeSvg(), { serializer }), "serialize-failed");
});

test("reports the missing Node XMLSerializer instead of hand-building cache text", () => {
  const failure = expectPresentationError(
    () => serializePresentedSvg(createFakeSvg(svgPresentationPolicyVersion)),
    "dom-unavailable",
  );
  assert.equal(failure.detail, "XMLSerializer");
});

test("reports a throwing XML serializer", () => {
  const { serializer } = createFakeSerializer(new Error("serializer exploded"));
  const failure = expectPresentationError(
    () => serializePresentedSvg(createFakeSvg(), { serializer }),
    "serialize-failed",
  );
  assert.equal(failure.detail, "serializer exploded");
});

test("reports the missing Node DOM instead of falling back to string parsing", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const failure = expectPresentationError(
    () => mountSanitizedSvg(target, '<svg xmlns="http://www.w3.org/2000/svg"/>'),
    "sanitize-failed",
  );
  assert.equal(failure.detail, "dom-parser-unavailable");
  assert.equal(state.replaceCount, 0);
});

test("secureExistingSvg ignores a non-svg first child", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  state.children = [new FakeElement("div", null, documentRef)];
  const { sanitizer, calls } = createFakeSanitizer({ ok: true, svg: "sanitized", element: createFakeSvg() });
  assert.equal(secureExistingSvg(target, { sanitizer }), "absent");
  assert.deepEqual(calls, []);
});

test("secureExistingSvg trusts a current-policy marker without sanitizing again", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const trusted = createFakeSvg(svgPresentationPolicyVersion);
  state.children = [trusted];
  const { sanitizer, calls } = createFakeSanitizer(new Error("must not sanitize"));
  assert.equal(secureExistingSvg(target, { sanitizer }), "trusted");
  assert.deepEqual(calls, []);
  assert.deepEqual(state.children, [trusted]);
});

test("secureExistingSvg re-sanitizes an unmarked existing svg", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  state.children = [createFakeSvg()];
  const replacement = createFakeSvg();
  const { sanitizer, calls } = createFakeSanitizer({ ok: true, svg: "sanitized", element: replacement });
  const { serializer, calls: serializerCalls } = createFakeSerializer("<svg/>");
  assert.equal(secureExistingSvg(target, { sanitizer, serializer }), "sanitized");
  assert.equal(serializerCalls.length, 1);
  assert.deepEqual(calls, ["<svg/>"]);
  assert.equal(state.replaceCount, 1);
  assert.equal(target.firstElementChild.getAttribute(svgPresentationMarkerAttribute), svgPresentationPolicyVersion);
});

test("secureExistingSvg clears an existing svg it cannot sanitize", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  state.children = [createFakeSvg()];
  const { sanitizer } = createFakeSanitizer({ ok: false, reason: "parse-failed", detail: null });
  const { serializer } = createFakeSerializer("<svg/>");
  assert.equal(secureExistingSvg(target, { sanitizer, serializer }), "cleared");
  assert.deepEqual(state.children, []);
});

function createInputNode(localName, attributes, children = []) {
  return {
    nodeType: 1,
    localName,
    namespaceURI: SVG_NAMESPACE,
    attributes,
    childNodes: children,
  };
}

function createInputAttribute(name, value, namespaceURI = null, localName = name) {
  return { name, localName, namespaceURI, value };
}

function createSyntheticInputDocument() {
  const root = createInputNode(
    "svg",
    [
      createInputAttribute("class", "typst-doc"),
      createInputAttribute("viewBox", "0 0 29 11"),
      createInputAttribute("data-width", "29"),
      createInputAttribute("data-height", "11"),
      createInputAttribute("width", "29"),
      createInputAttribute("height", "11"),
      createInputAttribute("style", "overflow: visible;"),
      createInputAttribute("xmlns", SVG_NAMESPACE, "http://www.w3.org/2000/xmlns/"),
    ],
    [
      createInputNode("defs", [createInputAttribute("class", "glyph")], [
        createInputNode("path", [
          createInputAttribute("id", "gA"),
          createInputAttribute("class", "outline_glyph"),
          createInputAttribute("d", "M0 0L1 1"),
        ]),
      ]),
      createInputNode("g", [createInputAttribute("class", "typst-group")], [
        createInputNode("use", [
          createInputAttribute("href", "#gA"),
          createInputAttribute("x", "0"),
          createInputAttribute("y", "11"),
        ]),
      ]),
    ],
  );
  return {
    documentElement: root,
    doctype: null,
    childNodes: [root],
    implementation: {
      createDocument() {
        return createFakeOutputDocument();
      },
    },
  };
}

function createParserErrorDocument() {
  return {
    documentElement: {
      nodeType: 1,
      localName: "parsererror",
      namespaceURI: null,
      attributes: [],
      childNodes: [],
    },
    doctype: null,
    childNodes: [],
  };
}

function escapeXmlAttribute(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeXmlText(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function serializeFakeElement(node) {
  if (node.nodeType === 3) {
    return escapeXmlText(node.data);
  }
  const parts = [];
  if (node.namespaceURI === SVG_NAMESPACE && node.localName === "svg") {
    parts.push(`xmlns="${SVG_NAMESPACE}"`);
  }
  for (const [name, value] of node.attributes) {
    parts.push(`${name}="${escapeXmlAttribute(value)}"`);
  }
  const open = parts.length > 0 ? `<${node.localName} ${parts.join(" ")}>` : `<${node.localName}>`;
  const inner = node.childNodes.map(serializeFakeElement).join("");
  return `${open}${inner}</${node.localName}>`;
}

const SYNTHETIC_SVG_SOURCE =
  '<svg class="typst-doc" viewBox="0 0 29 11" data-width="29" data-height="11" width="29" height="11" style="overflow: visible;" xmlns="http://www.w3.org/2000/svg"><defs class="glyph"><path id="gA" class="outline_glyph" d="M0 0L1 1"/></defs><g class="typst-group"><use href="#gA" x="0" y="11"/></g></svg>';

const MALFORMED_SVG_SOURCE = `<svg xmlns="${SVG_NAMESPACE}">`;

function withFakeNativeDom(callback) {
  const previousParser = globalThis.DOMParser;
  const previousSerializer = globalThis.XMLSerializer;
  const parserCalls = [];
  class FakeDomParser {
    parseFromString(input, mimeType) {
      parserCalls.push({ input, mimeType });
      if (input === MALFORMED_SVG_SOURCE) {
        return createParserErrorDocument();
      }
      return createSyntheticInputDocument();
    }
  }
  class FakeXmlSerializer {
    serializeToString(node) {
      return serializeFakeElement(node);
    }
  }
  globalThis.DOMParser = FakeDomParser;
  globalThis.XMLSerializer = FakeXmlSerializer;
  try {
    return { result: callback(parserCalls), parserCalls };
  } finally {
    if (previousParser === undefined) {
      delete globalThis.DOMParser;
    } else {
      globalThis.DOMParser = previousParser;
    }
    if (previousSerializer === undefined) {
      delete globalThis.XMLSerializer;
    } else {
      globalThis.XMLSerializer = previousSerializer;
    }
  }
}

test("production sanitizer path with a fake DOM factory mounts a scoped svg", () => {
  const { documentRef, state: documentState } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const { result, parserCalls } = withFakeNativeDom(() => {
    const mounted = mountSanitizedSvg(target, SYNTHETIC_SVG_SOURCE);
    const serialized = serializePresentedSvg(mounted);
    return { mounted, serialized };
  });
  assert.equal(parserCalls.length, 1);
  assert.equal(parserCalls[0].mimeType, "image/svg+xml");
  assert.equal(documentState.importCount, 1);
  assert.equal(state.replaceCount, 1);
  const mounted = result.mounted;
  assert.equal(mounted, target.firstElementChild);
  assert.equal(mounted.getAttribute(svgPresentationMarkerAttribute), svgPresentationPolicyVersion);
  const rootClass = mounted.getAttribute("class");
  assert.ok(rootClass.includes("typst-doc"));
  assert.match(rootClass, /typst-safe-[A-Za-z0-9]+/);
  const style = mounted.firstElementChild;
  assert.equal(style.localName, "style");
  assert.ok(style.textContent.startsWith(`.${rootClass.split(" ").find((token) => token.startsWith("typst-safe-"))}{fill:none}`));
  assert.ok(style.textContent.includes("fill:var(--glyph_fill," ));
  assert.ok(style.textContent.includes("stroke:var(--glyph_stroke," ));
  assert.ok(!style.textContent.includes("overflow"));
  assert.ok(result.serialized.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(result.serialized.includes(svgPresentationMarkerAttribute));
  assert.ok(result.serialized.includes("<defs"));
});

test("production sanitizer path rejects active content and preserves the old target", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  state.children = [createFakeSvg(svgPresentationPolicyVersion)];
  const evil = `<svg xmlns="${SVG_NAMESPACE}" onload="alert(1)"><script>alert(2)</script></svg>`;
  const { parserCalls } = withFakeNativeDom(() => {
    const failure = expectPresentationError(
      () => mountSanitizedSvg(target, evil),
      "sanitize-failed",
    );
    return failure;
  });
  assert.equal(parserCalls.length, 0);
  assert.equal(state.replaceCount, 0);
  assert.equal(state.children.length, 1);
});

test("production sanitizer path reports a parser error document", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const broken = MALFORMED_SVG_SOURCE;
  const { result: failure } = withFakeNativeDom(() =>
    expectPresentationError(() => mountSanitizedSvg(target, broken), "sanitize-failed"),
  );
  assert.equal(failure.detail, "parse-failed");
  assert.equal(state.replaceCount, 0);
});

test("production sanitizer output round-trips through the cache serialization", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const { result } = withFakeNativeDom(() => {
    const first = mountSanitizedSvg(target, SYNTHETIC_SVG_SOURCE);
    const cached = serializePresentedSvg(first);
    state.children = [];
    const second = mountSanitizedSvg(target, cached);
    return { first, second };
  });
  assert.equal(state.replaceCount, 2);
  assert.equal(result.second, target.firstElementChild);
  assert.equal(result.second.getAttribute(svgPresentationMarkerAttribute), svgPresentationPolicyVersion);
  assert.notEqual(
    result.second.getAttribute("class"),
    result.first.getAttribute("class"),
  );
  assert.equal(result.second.firstElementChild.localName, "style");
  assert.ok(result.second.firstElementChild.textContent.includes("var(--glyph_fill,"));
});

test("production sanitizer output presents block math with the scoped theme only", () => {
  const { documentRef } = createFakeHostDocument();
  const { target } = createFakeShadowRoot(documentRef);
  const { result } = withFakeNativeDom(() => {
    const mounted = mountSanitizedSvg(target, SYNTHETIC_SVG_SOURCE);
    mounted.bbox = () => ({ x: 0, y: -0.5, width: 29, height: 11.5 });
    const presentation = presentBlockMath(createFakeMathElement(), target, { raw: false });
    return { mounted, presentation };
  });
  assert.equal(result.presentation.state, "measured");
  const style = result.mounted.firstElementChild;
  assert.ok(style.textContent.includes("var(--typst-math-fill"));
  assert.ok(style.textContent.includes("var(--typst-math-stroke"));
  assert.ok(!style.textContent.includes("var(--glyph_fill)"));
  assert.equal(style.getAttribute("data-typst-theme"), "applied");
  assert.equal(result.mounted.getAttribute(svgPresentationMarkerAttribute), svgPresentationPolicyVersion);
  assert.notEqual(result.mounted.getAttribute("viewBox"), "0 0 29 11");
});

const invalidPresentationGeometry = [
  ["missing data-width", { "data-width": null }],
  ["non-numeric data-width", { "data-width": "1bad" }],
  ["NaN data-width", { "data-width": "NaN" }],
  ["infinite data-height", { "data-height": "Infinity" }],
  ["zero data-width", { "data-width": "0" }],
  ["negative data-height", { "data-height": "-10" }],
  ["underflowing em size", { "data-width": "1e-323" }],
  ["missing viewBox", { viewBox: null }],
  ["three-component viewBox", { viewBox: "0 0 10" }],
  ["non-numeric viewBox", { viewBox: "0 0 ten 10" }],
  ["zero-width viewBox", { viewBox: "0 0 0 10" }],
  ["negative-height viewBox", { viewBox: "0 0 10 -1" }],
  ["overflowing viewBox right edge", { viewBox: "1e308 0 1e308 10" }],
  ["overflowing viewBox bottom edge", { viewBox: "0 1e308 10 1e308" }],
];

test("rejects invalid presentation geometry before the target is replaced", () => {
  for (const [label, geometry] of invalidPresentationGeometry) {
    const { documentRef, state: documentState } = createFakeHostDocument();
    const { target, state } = createFakeShadowRoot(documentRef);
    const previous = createFakeSvg(svgPresentationPolicyVersion);
    state.children = [previous];
    const invalid = createFakeSvg(undefined, geometry);
    const { sanitizer } = createFakeSanitizer({ ok: true, svg: "invalid", element: invalid });
    const failure = expectPresentationError(
      () => mountSanitizedSvg(target, "<svg/>", { sanitizer }),
      "invalid-geometry",
    );
    assert.equal(typeof failure.detail, "string", label);
    assert.equal(documentState.imported.length, 1, label);
    assert.equal(
      documentState.imported[0].getAttribute(svgPresentationMarkerAttribute),
      svgPresentationPolicyVersion,
      label,
    );
    assert.equal(state.replaceCount, 0, label);
    assert.equal(state.children.length, 1, label);
    assert.equal(state.children[0], previous, label);
    assert.equal(
      previous.getAttribute(svgPresentationMarkerAttribute),
      svgPresentationPolicyVersion,
      label,
    );
  }
});

test("rejects a bad geometry payload before its marker can authorize the preview", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const previous = createFakeSvg(svgPresentationPolicyVersion);
  state.children = [previous];
  const invalid = createFakeSvg(undefined, { "data-width": "NaN" });
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "invalid", element: invalid });
  expectPresentationError(() => mountSanitizedSvg(target, "<svg/>", { sanitizer }), "invalid-geometry");
  const { sanitizer: trustedSanitizer, calls } = createFakeSanitizer(
    new Error("the last good preview must not be sanitized"),
  );
  assert.equal(secureExistingSvg(target, { sanitizer: trustedSanitizer }), "trusted");
  assert.deepEqual(calls, []);
  assert.equal(target.firstElementChild, previous);
});

test("accepts negative viewBox origins and finite decimal dimensions", () => {
  const { documentRef, state: documentState } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const valid = createFakeSvg(undefined, {
    viewBox: "-5 -2.5 29 11",
    "data-width": "29.",
    "data-height": "1.1e1",
  });
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "valid", element: valid });
  const mounted = mountSanitizedSvg(target, "<svg/>", { sanitizer });
  assert.equal(documentState.importCount, 1);
  assert.equal(state.replaceCount, 1);
  assert.equal(state.children[0], mounted);
  validatePresentedSvgGeometry(mounted);
});

test("rejects a presented svg outside the SVG namespace", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const invalid = createFakeSvg(undefined, {}, null);
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "invalid", element: invalid });
  expectPresentationError(() => mountSanitizedSvg(target, "<svg/>", { sanitizer }), "invalid-root");
  assert.equal(state.replaceCount, 0);
});

function appendGlyphStyle(element) {
  const style = new FakeElement("style", SVG_NAMESPACE, null);
  style.textContent = ".typst-safe-abc123{fill:var(--glyph_fill,var(--typst-math-fill,currentColor));stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))}";
  element.appendChild(style);
  return style;
}

function createCompileErrorOutcome() {
  return {
    status: "compile-error",
    result: null,
    diagnostics: [],
    diagnosticCount: 0,
    errorCount: 1,
    warningCount: 0,
    infoCount: 0,
    reason: null,
    message: "compile failed",
  };
}

test("keeps a trusted old preview themed when a later compile fails", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  const trusted = createFakeSvg(svgPresentationPolicyVersion);
  const style = appendGlyphStyle(trusted);
  state.children = [trusted];
  const { sanitizer, calls } = createFakeSanitizer(new Error("must not sanitize"));
  assert.equal(secureExistingSvg(target, { sanitizer }), "trusted");
  assert.deepEqual(calls, []);
  applyBlockPresentationTheme(target.firstElementChild);
  const view = presentCompileDiagnostic(target, createCompileErrorOutcome());
  assert.equal(view.stalePreview, true);
  assert.equal(target.firstElementChild, trusted);
  assert.ok(style.textContent.includes("var(--typst-math-fill"));
  assert.ok(!style.textContent.includes("var(--glyph_fill)"));
  assert.equal(style.getAttribute("data-typst-theme"), "applied");
});

test("keeps a sanitized old preview themed when a later compile fails", () => {
  const { documentRef } = createFakeHostDocument();
  const { target, state } = createFakeShadowRoot(documentRef);
  state.children = [createFakeSvg()];
  const replacement = createFakeSvg();
  appendGlyphStyle(replacement);
  const { sanitizer } = createFakeSanitizer({ ok: true, svg: "sanitized", element: replacement });
  const { serializer } = createFakeSerializer("<svg/>");
  assert.equal(secureExistingSvg(target, { sanitizer, serializer }), "sanitized");
  applyBlockPresentationTheme(target.firstElementChild);
  const view = presentCompileDiagnostic(target, createCompileErrorOutcome());
  assert.equal(view.stalePreview, true);
  const themedStyle = target.firstElementChild.firstElementChild;
  assert.equal(themedStyle.localName, "style");
  assert.ok(themedStyle.textContent.includes("var(--typst-math-fill"));
  assert.ok(!themedStyle.textContent.includes("var(--glyph_fill)"));
});
