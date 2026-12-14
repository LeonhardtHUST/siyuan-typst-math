import assert from "node:assert/strict";
import test from "node:test";
import {
  clearBlockPresentation,
  beginBlockPresentation,
  blockPresentationClassToken,
  blockPresentationRenderKeyAttribute,
  blockPresentationRenderingAttribute,
  blockPresentationStateAttribute,
  blockPresentationThemeAttribute,
  guardBlockPresentationPreview,
  isBlockPresentationSettled,
  presentBlockMath,
  shouldSkipBlockPresentation,
} from "../../src/renderer/block-presentation.ts";
import {
  SvgPresentationError,
  svgPresentationMarkerAttribute,
  svgPresentationPolicyVersion,
} from "../../src/renderer/svg-presentation.ts";

const closeTolerance = 1e-9;

function assertAlmostEqual(actual, expected, label) {
  assert.ok(Number.isFinite(actual), `${label}: expected a finite number, received ${String(actual)}`);
  assert.ok(
    Math.abs(actual - expected) <= closeTolerance,
    `${label}: expected ${expected}, received ${actual}`,
  );
}

function countOccurrences(text, search) {
  return text.split(search).length - 1;
}

function parseViewBox(value) {
  const components = value.trim().split(/\s+/);
  assert.equal(components.length, 4, `viewBox must keep four components, received ${value}`);
  return components.map(Number);
}

function readEmValue(value, label) {
  assert.ok(value.endsWith("em"), `${label}: expected an em unit, received ${value}`);
  const numericPart = Number(value.slice(0, -2));
  assert.ok(Number.isFinite(numericPart), `${label}: expected a finite em value, received ${value}`);
  return numericPart;
}

function createBlockAttributes(overrides = {}) {
  return {
    viewBox: "0 0 138 13",
    "data-width": "138",
    "data-height": "13",
    width: "12.545454545454545em",
    height: "1.1818181818181819em",
    overflow: "hidden",
    preserveAspectRatio: "xMidYMid meet",
    ...overrides,
  };
}

function createMeasuredInk() {
  return {
    x: 0,
    y: -0.7290410995,
    width: 137.9730072,
    height: 13.7290410995,
    top: -0.7290410995,
    left: 0,
    right: 137.9730072,
    bottom: 13,
  };
}

function createClassList(initialTokens = []) {
  const tokens = new Set(initialTokens);
  return {
    add(token) {
      tokens.add(token);
    },
    remove(token) {
      tokens.delete(token);
    },
    contains(token) {
      return tokens.has(token);
    },
    values() {
      return Array.from(tokens);
    },
    size() {
      return tokens.size;
    },
  };
}

function createMathElement(initialAttributes = {}, initialClasses = []) {
  const attributeStore = new Map(Object.entries(initialAttributes));
  const childClassList = createClassList(initialClasses);
  const removedNames = [];
  return {
    firstElementChild: { classList: childClassList },
    childClassList,
    getAttribute(name) {
      return attributeStore.has(name) ? attributeStore.get(name) : null;
    },
    setAttribute(name, value) {
      if (typeof value !== "string") {
        throw new TypeError("setAttribute requires a string value");
      }
      attributeStore.set(name, value);
    },
    removeAttribute(name) {
      attributeStore.delete(name);
      removedNames.push(name);
    },
    snapshot() {
      return Object.fromEntries(attributeStore);
    },
    removedNames() {
      return removedNames.slice();
    },
  };
}

function createSvgStandIn({
  attributes = createBlockAttributes(),
  styleText = "path { fill: var(--glyph_fill); stroke: var(--glyph_stroke); }",
  styleAttributes = {},
  withStyle = true,
  styleTagName = "style",
  ink = createMeasuredInk(),
  inkError,
} = {}) {
  const attributeStore = new Map(Object.entries(attributes));
  const styleStore = new Map(Object.entries(styleAttributes));
  let bboxCallCount = 0;
  let currentInk = ink;
  let currentInkError = inkError;
  const styleNode = withStyle
    ? {
        tagName: styleTagName,
        textContent: styleText,
        getAttribute(name) {
          return styleStore.has(name) ? styleStore.get(name) : null;
        },
        setAttribute(name, value) {
          styleStore.set(name, value);
        },
      }
    : null;
  const root = {
    tagName: "svg",
    firstElementChild: styleNode,
    getAttribute(name) {
      return attributeStore.has(name) ? attributeStore.get(name) : null;
    },
    setAttribute(name, value) {
      if (typeof value !== "string") {
        throw new TypeError("setAttribute requires a string value");
      }
      attributeStore.set(name, value);
    },
    getBBox() {
      bboxCallCount += 1;
      if (currentInkError !== undefined) {
        throw currentInkError;
      }
      return currentInk;
    },
  };
  return {
    root,
    styleNode,
    shadowRoot: { firstElementChild: root },
    bboxCallCount() {
      return bboxCallCount;
    },
    setInk(nextInk) {
      currentInk = nextInk;
      currentInkError = undefined;
    },
    snapshot() {
      return Object.fromEntries(attributeStore);
    },
    styleSnapshot() {
      if (styleNode === null) {
        return null;
      }
      return { text: styleNode.textContent, attributes: Object.fromEntries(styleStore) };
    },
  };
}

function createPreviewTarget() {
  const state = { child: null, replaceCalls: [] };
  return {
    get firstElementChild() {
      return state.child;
    },
    replaceChildren(...nodes) {
      state.replaceCalls.push(nodes.slice());
      state.child = nodes.length > 0 ? nodes[0] : null;
    },
    state,
  };
}

test("replaces the glyph paint variables once and stays byte-identical on a second pass", () => {
  const standIn = createSvgStandIn();
  const element = createMathElement();
  const first = presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(first.state, "measured");
  const firstAttributes = standIn.snapshot();
  const firstStyle = standIn.styleSnapshot();
  assert.equal(
    firstStyle.text,
    "path { fill: var(--typst-math-fill); stroke: var(--typst-math-stroke); }" +
      "svg .typst-text,svg .typst-text use{fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important;stroke:none!important}" +
      "svg .typst-shape{stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))!important}" +
      "svg .typst-shape[fill]:not([fill=\"none\"]){fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important}",
  );
  assert.equal(countOccurrences(firstStyle.text, "path {"), 1);
  assert.ok(!firstStyle.text.includes("var(--glyph_fill)"));
  assert.ok(!firstStyle.text.includes("var(--glyph_stroke)"));
  assert.equal(firstStyle.attributes[blockPresentationThemeAttribute], "applied");
  const second = presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(second.state, "measured");
  assert.equal(second.layoutStatus, "unchanged");
  assert.deepEqual(standIn.snapshot(), firstAttributes);
  assert.deepEqual(standIn.styleSnapshot(), firstStyle);
});

test("adds the katex-display token without replacing existing classes", () => {
  const standIn = createSvgStandIn();
  const element = createMathElement({}, ["protyle-math-block"]);
  presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.deepEqual(
    element.childClassList.values().sort(),
    ["katex-display", "protyle-math-block"].sort(),
  );
});

test("clearBlockPresentation removes only the token this plugin added", () => {
  const standIn = createSvgStandIn();
  const element = createMathElement({}, ["protyle-math-block"]);
  presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(element.childClassList.contains("katex-display"), true);
  clearBlockPresentation(element);
  assert.deepEqual(element.childClassList.values(), ["protyle-math-block"]);

  // 宿主自己就带这个类时不得被摘掉。
  const hostOwned = createMathElement({}, ["katex-display"]);
  presentBlockMath(hostOwned, createSvgStandIn().shadowRoot, { raw: false });
  clearBlockPresentation(hostOwned);
  assert.deepEqual(hostOwned.childClassList.values(), ["katex-display"]);

  // 重复清理安全。
  clearBlockPresentation(hostOwned);
  assert.deepEqual(hostOwned.childClassList.values(), ["katex-display"]);
});

test("ignores a shadow root whose first element is not the root svg", () => {
  const nested = createSvgStandIn();
  const card = {
    tagName: "div",
    firstElementChild: nested.root,
    querySelector() {
      throw new Error("the helper must not search for nested svg elements");
    },
  };
  const element = createMathElement();
  const result = presentBlockMath(
    element,
    { firstElementChild: card },
    {
      raw: false,
      onWarning: () => {
        throw new Error("a diagnostic card must not warn");
      },
    },
  );
  assert.equal(result.state, "absent");
  assert.equal(nested.bboxCallCount(), 0);
  assert.deepEqual(nested.snapshot(), createBlockAttributes());
  assert.equal(nested.styleSnapshot().text.includes("var(--glyph_fill)"), true);
  assert.equal(nested.styleSnapshot().attributes[blockPresentationThemeAttribute], undefined);
  assert.equal(element.childClassList.size(), 0);
  assert.equal(element.snapshot()[blockPresentationStateAttribute], undefined);
});

test("reports absent for an empty shadow root without touching the element", () => {
  const element = createMathElement();
  const result = presentBlockMath(element, { firstElementChild: null }, { raw: false });
  assert.equal(result.state, "absent");
  assert.equal(element.childClassList.size(), 0);
  assert.deepEqual(element.removedNames(), [blockPresentationStateAttribute]);
});

test("keeps a hidden unmeasured block retryable until a later measurement succeeds", () => {
  const standIn = createSvgStandIn({ inkError: new Error("the block is hidden") });
  const element = createMathElement();
  const hidden = presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(hidden.state, "unmeasured");
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "unmeasured");
  assert.equal(isBlockPresentationSettled("unmeasured"), false);
  assert.equal(
    shouldSkipBlockPresentation(
      {
        renderedKey: "block:source",
        layoutState: element.snapshot()[blockPresentationStateAttribute],
        hasShadowRoot: true,
      },
      "block:source",
    ),
    false,
  );
  assert.equal(standIn.snapshot().viewBox, createBlockAttributes().viewBox);
  assert.equal(standIn.snapshot().width, `${138 / 11}em`);
  standIn.setInk(createMeasuredInk());
  const visible = presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(visible.state, "measured");
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "measured");
  const [viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight] = parseViewBox(
    standIn.snapshot().viewBox,
  );
  assertAlmostEqual(viewBoxX, 0, "viewBox x");
  assertAlmostEqual(viewBoxY, -0.7290410995, "viewBox y");
  assertAlmostEqual(viewBoxWidth, 138, "viewBox width");
  assertAlmostEqual(viewBoxHeight, 13.7290410995, "viewBox height");
});

test("never records measured when getBBox throws", () => {
  const standIn = createSvgStandIn({ inkError: new Error("no layout box") });
  const element = createMathElement();
  const result = presentBlockMath(element, standIn.shadowRoot, {
    raw: false,
    onWarning: () => undefined,
  });
  assert.equal(result.state, "unmeasured");
  assert.equal(result.layoutStatus, "unmeasured");
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "unmeasured");
  assert.equal(isBlockPresentationSettled(element.snapshot()[blockPresentationStateAttribute]), false);
});

test("raw keeps its deliberate crop without measuring geometry", () => {
  const standIn = createSvgStandIn();
  const element = createMathElement();
  const result = presentBlockMath(element, standIn.shadowRoot, { raw: true });
  assert.equal(result.state, "skipped");
  assert.equal(result.layoutStatus, null);
  assert.equal(standIn.bboxCallCount(), 0);
  const snapshot = standIn.snapshot();
  assert.equal(snapshot.viewBox, createBlockAttributes().viewBox);
  assert.equal(snapshot.width, `${138 / 11}em`);
  assert.equal(snapshot.height, `${13 / 11}em`);
  assert.equal(snapshot.style, "margin: 0 auto;display:block;");
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "skipped");
  assert.equal(isBlockPresentationSettled("skipped"), true);
});

test("expands the block viewport in proportion and keeps the aspect ratio", () => {
  const standIn = createSvgStandIn();
  const element = createMathElement();
  const result = presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(result.state, "measured");
  assert.equal(result.layoutChanged, true);
  const snapshot = standIn.snapshot();
  const [viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight] = parseViewBox(snapshot.viewBox);
  assertAlmostEqual(viewBoxX, 0, "viewBox x");
  assertAlmostEqual(viewBoxY, -0.7290410995, "viewBox y");
  assertAlmostEqual(viewBoxWidth, 138, "viewBox width");
  assertAlmostEqual(viewBoxHeight, 13.7290410995, "viewBox height");
  assertAlmostEqual(Number(snapshot["data-width"]) / 138, 1, "data-width ratio");
  assertAlmostEqual(
    Number(snapshot["data-height"]) / 13,
    13.7290410995 / 13,
    "data-height ratio",
  );
  const widthEm = readEmValue(snapshot.width, "width");
  const heightEm = readEmValue(snapshot.height, "height");
  assertAlmostEqual(widthEm, 138 / 11, "width em");
  assertAlmostEqual(heightEm, 13.7290410995 / 11, "height em");
  assertAlmostEqual(widthEm / heightEm, viewBoxWidth / viewBoxHeight, "aspect ratio");
  assert.equal(snapshot.style, "margin: 0 auto;display:block;");
  assert.equal(snapshot.overflow, "hidden");
});

test("reports invalid geometry once per element and resumes after a success", () => {
  const standIn = createSvgStandIn({ attributes: createBlockAttributes({ viewBox: "invalid" }) });
  const element = createMathElement();
  const warnings = [];
  const onWarning = (warning) => warnings.push(warning);
  presentBlockMath(element, standIn.shadowRoot, { raw: false, onWarning });
  presentBlockMath(element, standIn.shadowRoot, { raw: false, onWarning });
  assert.equal(warnings.length, 1);
  assert.deepEqual(Object.keys(warnings[0]).sort(), ["reason", "state"]);
  assert.equal(warnings[0].state, "invalid");
  assert.equal(typeof warnings[0].reason, "string");
  assert.ok(!JSON.stringify(warnings[0]).includes("block:source"));
  standIn.root.setAttribute("viewBox", createBlockAttributes().viewBox);
  assert.equal(
    presentBlockMath(element, standIn.shadowRoot, { raw: false, onWarning }).state,
    "measured",
  );
  standIn.root.setAttribute("viewBox", "invalid");
  presentBlockMath(element, standIn.shadowRoot, { raw: false, onWarning });
  assert.equal(warnings.length, 2);
});

function delayedLayout() {
  const view = createSvgStandIn({ ink: {x: 0, y: 0, width: 0, height: 0} });
  const element = createMathElement({[blockPresentationRenderKeyAttribute]: "block:source"});
  let callback, disconnected = false;
  class ResizeObserver {
    constructor(run) { callback = run; }
    observe(node) { assert.equal(node, view.root); }
    disconnect() { disconnected = true; }
  }
  view.root.ownerDocument = { defaultView: { ResizeObserver } };
  view.root.isConnected = true;
  const result = presentBlockMath(element, view.shadowRoot, {raw: false, onWarning: assert.fail});
  assert.equal(result.state, "unmeasured");
  return {
    view, element, disconnected: () => disconnected,
    notify: (size = 10) => callback([{contentRect: {width: size, height: size}}]),
  };
}

test("zero ink quietly waits for a positive size and remeasures the same SVG once", () => {
  const {view, element, disconnected, notify} = delayedLayout();
  const previous = {
    renderedKey: "block:source", layoutState: "unmeasured", hasShadowRoot: true, element, svg: view.root,
  };
  assert.equal(shouldSkipBlockPresentation(previous, "block:source"), true);
  assert.equal(shouldSkipBlockPresentation({...previous, svg: {}}, "block:source"), false);
  assert.equal(shouldSkipBlockPresentation(previous, "block:new"), false);
  notify(0);
  assert.equal(view.bboxCallCount(), 1);
  view.root.setAttribute("style", "max-width:100%");
  view.setInk(createMeasuredInk());
  notify();
  notify();
  assert.equal(view.bboxCallCount(), 2);
  assert.equal(view.snapshot().style, "max-width:100%");
  assert.equal(view.snapshot().viewBox, "0 -0.7290410995 138 13.7290410995");
  assert.equal(element.getAttribute(blockPresentationStateAttribute), "measured");
  assert.equal(disconnected(), true);
});

test("a pending layout cannot affect a new render, replaced preview or released block", () => {
  for (const change of [
    ({element}) => beginBlockPresentation(element, "block:new"),
    ({view}) => { view.shadowRoot.firstElementChild = null; },
    ({element}) => clearBlockPresentation(element),
  ]) {
    const job = delayedLayout();
    change(job);
    job.view.setInk(createMeasuredInk());
    job.notify();
    assert.equal(job.disconnected(), true);
    assert.equal(job.view.bboxCallCount(), 1);
    assert.equal(job.element.getAttribute(blockPresentationStateAttribute), "unmeasured");
  }
});

test("skips only a measured same-source layout and retries unsettled or changed sources", () => {
  const measured = {
    renderedKey: "block:source",
    layoutState: "measured",
    hasShadowRoot: true,
  };
  assert.equal(shouldSkipBlockPresentation(measured, "block:source"), true);
  assert.equal(
    shouldSkipBlockPresentation({ ...measured, layoutState: "unmeasured" }, "block:source"),
    false,
  );
  assert.equal(
    shouldSkipBlockPresentation({ ...measured, layoutState: "invalid" }, "block:source"),
    false,
  );
  assert.equal(shouldSkipBlockPresentation({ ...measured, layoutState: null }, "block:source"), false);
  assert.equal(shouldSkipBlockPresentation({ ...measured, hasShadowRoot: false }, "block:source"), false);
  assert.equal(shouldSkipBlockPresentation(measured, "block:other-source"), false);
  assert.equal(
    shouldSkipBlockPresentation(
      { renderedKey: "block:source", layoutState: "skipped", hasShadowRoot: true },
      "block:source",
    ),
    true,
  );
  assert.equal(isBlockPresentationSettled("measured"), true);
  assert.equal(isBlockPresentationSettled("skipped"), true);
  assert.equal(isBlockPresentationSettled("unmeasured"), false);
  assert.equal(isBlockPresentationSettled("invalid"), false);
  assert.equal(isBlockPresentationSettled("absent"), false);
  assert.equal(isBlockPresentationSettled(null), false);
});

test("keeps presentation sizing but reports invalid for a malformed viewBox", () => {
  const attributes = createBlockAttributes();
  delete attributes.viewBox;
  const standIn = createSvgStandIn({ attributes });
  const element = createMathElement();
  const warnings = [];
  const result = presentBlockMath(element, standIn.shadowRoot, {
    raw: false,
    onWarning: (warning) => warnings.push(warning),
  });
  assert.equal(result.state, "invalid");
  assert.equal(result.layoutStatus, "invalid");
  assert.equal(standIn.bboxCallCount(), 0);
  const snapshot = standIn.snapshot();
  assert.equal(snapshot.viewBox, undefined);
  assert.equal(snapshot.width, `${138 / 11}em`);
  assert.equal(snapshot.height, `${13 / 11}em`);
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "invalid");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].state, "invalid");
});

test("clears a previous layout state when the root is no longer an svg", () => {
  const standIn = createSvgStandIn();
  const element = createMathElement();
  presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "measured");
  const card = { tagName: "div", firstElementChild: null };
  const result = presentBlockMath(element, { firstElementChild: card }, { raw: false });
  assert.equal(result.state, "absent");
  assert.equal(element.snapshot()[blockPresentationStateAttribute], undefined);
  assert.ok(element.removedNames().includes(blockPresentationStateAttribute));
  assert.deepEqual(element.childClassList.values(), [blockPresentationClassToken]);
});

test("replays a cached presentation without re-adding the legacy global rule", () => {
  const first = createSvgStandIn();
  presentBlockMath(createMathElement(), first.shadowRoot, { raw: false });
  const cachedAttributes = first.snapshot();
  const cachedStyle = first.styleSnapshot();
  const replay = createSvgStandIn({
    attributes: cachedAttributes,
    styleText: cachedStyle.text,
    styleAttributes: cachedStyle.attributes,
  });
  const result = presentBlockMath(createMathElement(), replay.shadowRoot, { raw: false });
  assert.equal(result.state, "measured");
  assert.equal(result.layoutStatus, "unchanged");
  assert.deepEqual(replay.snapshot(), cachedAttributes);
  assert.deepEqual(replay.styleSnapshot(), cachedStyle);
  assert.equal(countOccurrences(replay.styleSnapshot().text, "path {"), 1);
  assert.ok(!replay.styleSnapshot().text.includes("var(--glyph_fill)"));
});

test("presents an svg without a leading style child", () => {
  const standIn = createSvgStandIn({ withStyle: false });
  const element = createMathElement();
  const result = presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(result.state, "measured");
  assert.equal(standIn.styleSnapshot(), null);
  assert.equal(standIn.snapshot().viewBox, "0 -0.7290410995 138 13.7290410995");
});

test("uses the default 11 units per em without browser globals", () => {
  const standIn = createSvgStandIn();
  presentBlockMath(createMathElement(), standIn.shadowRoot, { raw: false });
  assertAlmostEqual(readEmValue(standIn.snapshot().width, "width"), 138 / 11, "width em");
  assertAlmostEqual(
    readEmValue(standIn.snapshot().height, "height"),
    13.7290410995 / 11,
    "height em",
  );
  assert.equal(typeof globalThis.window, "undefined");
  assert.equal(typeof globalThis.document, "undefined");
});

test("leaves defs, path and g first children untouched instead of treating them as style", () => {
  for (const styleTagName of ["defs", "path", "g"]) {
    const standIn = createSvgStandIn({ styleTagName });
    const element = createMathElement();
    const result = presentBlockMath(element, standIn.shadowRoot, { raw: false });
    assert.equal(result.state, "measured", styleTagName);
    assert.equal(standIn.styleSnapshot().text.includes("var(--typst-math-fill)"), false, styleTagName);
    assert.deepEqual(standIn.styleSnapshot().attributes, {}, styleTagName);
    assert.equal(standIn.snapshot().viewBox, "0 -0.7290410995 138 13.7290410995", styleTagName);
  }
});

test("accepts an uppercase STYLE first child", () => {
  const standIn = createSvgStandIn({ styleTagName: "STYLE" });
  const element = createMathElement();
  presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(
    standIn.styleSnapshot().text,
    "path { fill: var(--typst-math-fill); stroke: var(--typst-math-stroke); }" +
      "svg .typst-text,svg .typst-text use{fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important;stroke:none!important}" +
      "svg .typst-shape{stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))!important}" +
      "svg .typst-shape[fill]:not([fill=\"none\"]){fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important}",
  );
  assert.equal(standIn.styleSnapshot().attributes[blockPresentationThemeAttribute], "applied");
});

test("keeps the sanitizer scope when re-theming a trusted scoped stylesheet", () => {
  const scopedStyle =
    ".typst-safe-abc123{fill:none}" +
    ".typst-safe-abc123 .outline_glyph path,.typst-safe-abc123 path.outline_glyph" +
    "{fill:var(--glyph_fill,var(--typst-math-fill,currentColor));stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))}" +
    ".typst-safe-abc123 .typst-text,.typst-safe-abc123 .typst-text use" +
    "{fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important;stroke:none!important}" +
    ".typst-safe-abc123 .typst-shape{stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))!important}" +
    ".typst-safe-abc123 .typst-shape[fill]:not([fill=\"none\"]){fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important}";
  const standIn = createSvgStandIn({ styleText: scopedStyle });
  const element = createMathElement();
  presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(
    standIn.styleSnapshot().text,
    ".typst-safe-abc123{fill:none}" +
      ".typst-safe-abc123 .outline_glyph path,.typst-safe-abc123 path.outline_glyph" +
      "{fill:var(--glyph_fill,var(--typst-math-fill,currentColor));stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))}" +
      ".typst-safe-abc123 .typst-text,.typst-safe-abc123 .typst-text use" +
      "{fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important;stroke:none!important}" +
      ".typst-safe-abc123 .typst-shape{stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))!important}" +
      ".typst-safe-abc123 .typst-shape[fill]:not([fill=\"none\"]){fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important}",
  );
  assert.equal(standIn.styleSnapshot().text.startsWith("path "), false);
  assert.equal(standIn.styleSnapshot().text.includes("var(--glyph_fill)"), false);
});

test("clears the stale layout state when a new source key starts rendering", () => {
  const standIn = createSvgStandIn();
  const element = createMathElement({ "data-render-typst": "block:old-source" });
  presentBlockMath(element, standIn.shadowRoot, { raw: false });
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "measured");
  beginBlockPresentation(element, "block:new-source");
  assert.equal(element.snapshot()[blockPresentationRenderKeyAttribute], "block:new-source");
  // 编译期间保留上一帧布局，避免每次输入先退回 62px 再缩回；in-flight 标记阻止 skip。
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "measured");
  assert.equal(element.snapshot()[blockPresentationRenderingAttribute], "1");
  assert.equal(element.childClassList.values().includes(blockPresentationClassToken), true);
  assert.equal(
    shouldSkipBlockPresentation(
      {
        renderedKey: element.snapshot()[blockPresentationRenderKeyAttribute],
        layoutState: element.snapshot()[blockPresentationStateAttribute] ?? null,
        hasShadowRoot: true,
        inFlight: element.snapshot()[blockPresentationRenderingAttribute] === "1",
      },
      "block:new-source",
    ),
    false,
  );
});

test("allows a retry when rendering fails after a source key change", () => {
  const element = createMathElement({ "data-render-typst": "block:old-source" });
  beginBlockPresentation(element, "block:new-source");
  assert.equal(element.snapshot()[blockPresentationStateAttribute], undefined);
  assert.equal(
    shouldSkipBlockPresentation(
      {
        renderedKey: element.snapshot()[blockPresentationRenderKeyAttribute],
        layoutState: element.snapshot()[blockPresentationStateAttribute] ?? null,
        hasShadowRoot: true,
      },
      "block:new-source",
    ),
    false,
  );
  presentBlockMath(element, createSvgStandIn().shadowRoot, { raw: false });
  assert.equal(element.snapshot()[blockPresentationStateAttribute], "measured");
  assert.equal(
    shouldSkipBlockPresentation(
      {
        renderedKey: element.snapshot()[blockPresentationRenderKeyAttribute],
        layoutState: element.snapshot()[blockPresentationStateAttribute] ?? null,
        hasShadowRoot: true,
      },
      "block:new-source",
    ),
    true,
  );
});

function createSafePreviewStandIn() {
  return createSvgStandIn({
    attributes: {
      ...createBlockAttributes(),
      [svgPresentationMarkerAttribute]: svgPresentationPolicyVersion,
    },
  });
}

function captureSvgPresentationError(callback) {
  let captured = null;
  try {
    callback();
  } catch (error) {
    captured = error;
  }
  assert.ok(captured instanceof SvgPresentationError, `expected SvgPresentationError, received ${String(captured)}`);
  return captured;
}

test("rolls back to the previous safe svg when the block layout is invalid", () => {
  const previous = createSafePreviewStandIn();
  const preview = createPreviewTarget();
  preview.state.child = previous.root;
  const presentation = {
    state: "invalid",
    layoutStatus: "invalid",
    layoutChanged: false,
    reason: "expanding the viewBox to the measured ink overflowed",
  };
  const failure = captureSvgPresentationError(() =>
    guardBlockPresentationPreview(preview, previous.root, presentation),
  );
  assert.equal(failure.reason, "invalid-geometry");
  assert.equal(failure.detail, presentation.reason);
  assert.equal(preview.state.child, previous.root);
  assert.deepEqual(preview.state.replaceCalls, [[previous.root]]);
  assert.equal(previous.snapshot().viewBox, createBlockAttributes().viewBox);
});

test("clears the new svg when no safe previous preview exists", () => {
  const preview = createPreviewTarget();
  preview.state.child = null;
  const presentation = {
    state: "invalid",
    layoutStatus: "invalid",
    layoutChanged: false,
    reason: "computed layout metrics must be finite and positive",
  };
  captureSvgPresentationError(() =>
    guardBlockPresentationPreview(preview, null, presentation),
  );
  assert.deepEqual(preview.state.replaceCalls, [[]]);
  assert.equal(preview.state.child, null);
});

test("clears the new svg instead of restoring an unmarked or non-svg node", () => {
  for (const previousPreview of [createSvgStandIn().root, { tagName: "div" }]) {
    const preview = createPreviewTarget();
    preview.state.child = previousPreview;
    const presentation = {
      state: "invalid",
      layoutStatus: "invalid",
      layoutChanged: false,
      reason: "viewBox expansion is not finite",
    };
    captureSvgPresentationError(() =>
      guardBlockPresentationPreview(preview, previousPreview, presentation),
    );
    assert.deepEqual(preview.state.replaceCalls, [[]]);
    assert.equal(preview.state.child, null);
  }
});

test("keeps measured, unmeasured, skipped and absent previews without rollback", () => {
  for (const state of ["measured", "unmeasured", "skipped", "absent"]) {
    const previous = createSafePreviewStandIn();
    const preview = createPreviewTarget();
    preview.state.child = previous.root;
    guardBlockPresentationPreview(
      preview,
      previous.root,
      {
        state,
        layoutStatus: state === "absent" ? null : state,
        layoutChanged: false,
        reason: null,
      },
    );
    assert.equal(preview.state.replaceCalls.length, 0, state);
    assert.equal(preview.state.child, previous.root, state);
  }
});

test("prevents a caller from caching a preview rejected as invalid", () => {
  const invalidAttributes = createBlockAttributes();
  delete invalidAttributes.viewBox;
  const rejected = createSvgStandIn({ attributes: invalidAttributes });
  const previous = createSafePreviewStandIn();
  const preview = createPreviewTarget();
  preview.state.child = rejected.root;
  const presentation = presentBlockMath(createMathElement(), preview, { raw: false });
  assert.equal(presentation.state, "invalid");
  let cacheWrites = 0;
  try {
    guardBlockPresentationPreview(preview, previous.root, presentation);
    cacheWrites += 1;
  } catch (error) {
    assert.ok(error instanceof SvgPresentationError);
  }
  assert.equal(cacheWrites, 0);
  assert.equal(preview.state.child, previous.root);
  assert.equal(preview.state.replaceCalls.length, 1);
});
