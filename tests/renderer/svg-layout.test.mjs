import assert from "node:assert/strict";
import test from "node:test";
import { layoutBlockMathSvg } from "../../src/renderer/svg-layout.ts";

const closeTolerance = 1e-9;

function assertAlmostEqual(actual, expected, label) {
  assert.ok(Number.isFinite(actual), `${label}: expected a finite number, received ${String(actual)}`);
  assert.ok(
    Math.abs(actual - expected) <= closeTolerance,
    `${label}: expected ${expected}, received ${actual}`,
  );
}

function createBlockAttributes(overrides = {}) {
  return {
    viewBox: "0 0 138 13",
    "data-width": "138",
    "data-height": "13",
    width: "12.545454545454545em",
    height: "1.1818181818181819em",
    style: "margin: 0 auto;display:block;",
    overflow: "hidden",
    preserveAspectRatio: "xMidYMid meet",
    "data-render-typst": "f7a1c2d3e4b5",
    ...overrides,
  };
}

function createSvgStandIn({ attributes, ink, inkError }) {
  const attributeStore = new Map(Object.entries(attributes));
  let bboxCallCount = 0;
  const target = {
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
      if (inkError !== undefined) {
        throw inkError;
      }
      return ink;
    },
  };
  return {
    target,
    snapshot() {
      return Object.fromEntries(attributeStore);
    },
    bboxCallCount() {
      return bboxCallCount;
    },
  };
}

function parseAttributeViewBox(value) {
  const components = value.trim().split(/\s+/);
  assert.equal(components.length, 4, `viewBox must keep four components, received ${value}`);
  return components.map(Number);
}

function readEmAttribute(value, label) {
  assert.ok(value.endsWith("em"), `${label}: expected an em unit, received ${value}`);
  const numericPart = Number(value.slice(0, -2));
  assert.ok(Number.isFinite(numericPart), `${label}: expected a finite em value, received ${value}`);
  return numericPart;
}

test("expands the measured 138x13 block above the top edge and scales both sizes", () => {
  const attributes = createBlockAttributes();
  const ink = {
    x: 0,
    y: -0.7290410995,
    width: 137.9730072,
    height: 13.7290410995,
    top: -0.7290410995,
    left: 0,
    right: 137.9730072,
    bottom: 13,
  };
  const standIn = createSvgStandIn({ attributes, ink });
  const before = standIn.snapshot();
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "applied");
  assert.equal(result.changed, true);
  const after = standIn.snapshot();
  const [viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight] = parseAttributeViewBox(after.viewBox);
  assertAlmostEqual(viewBoxX, 0, "viewBox x");
  assertAlmostEqual(viewBoxY, -0.7290410995, "viewBox y");
  assertAlmostEqual(viewBoxWidth, 138, "viewBox width");
  assertAlmostEqual(viewBoxHeight, 13.7290410995, "viewBox height");
  assertAlmostEqual(Number(after["data-width"]), 138, "data-width");
  assertAlmostEqual(Number(after["data-height"]), 13.7290410995, "data-height");
  assertAlmostEqual(readEmAttribute(after.width, "width"), 138 / 11, "width em");
  assertAlmostEqual(readEmAttribute(after.height, "height"), 13.7290410995 / 11, "height em");
  assertAlmostEqual(result.metrics.effectiveDataWidth, 138, "effectiveDataWidth");
  assertAlmostEqual(result.metrics.effectiveDataHeight, 13.7290410995, "effectiveDataHeight");
  assertAlmostEqual(result.metrics.scaleX, 1, "scaleX");
  assertAlmostEqual(result.metrics.scaleY, 13.7290410995 / 13, "scaleY");
  assert.equal(result.metrics.unitsPerEm, 11);
  assert.notDeepEqual(after, before);
});

test("expands the measured 329x13 block above the top edge", () => {
  const attributes = createBlockAttributes({
    viewBox: "0 0 329 13",
    "data-width": "329",
    "data-height": "13",
  });
  const ink = { x: 0, y: -0.7550401688, width: 328.4040527, height: 13.7030410767 };
  const standIn = createSvgStandIn({ attributes, ink });
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "applied");
  const after = standIn.snapshot();
  const [viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight] = parseAttributeViewBox(after.viewBox);
  assertAlmostEqual(viewBoxX, 0, "viewBox x");
  assertAlmostEqual(viewBoxY, -0.7550401688, "viewBox y");
  assertAlmostEqual(viewBoxWidth, 329, "viewBox width");
  assertAlmostEqual(viewBoxHeight, 13.7550401688, "viewBox height");
  assertAlmostEqual(Number(after["data-width"]), 329, "data-width");
  assertAlmostEqual(Number(after["data-height"]), 13.7550401688, "data-height");
  assertAlmostEqual(readEmAttribute(after.width, "width"), 329 / 11, "width em");
  assertAlmostEqual(readEmAttribute(after.height, "height"), 13.7550401688 / 11, "height em");
});

test("keeps an ordinary inline viewBox untouched when the ink fits", () => {
  const attributes = createBlockAttributes({
    viewBox: "0 0 175 22",
    "data-width": "175",
    "data-height": "22",
  });
  const ink = { x: 0, y: 3.7559595, width: 174.6019745, height: 14.71704 };
  const standIn = createSvgStandIn({ attributes, ink });
  const before = standIn.snapshot();
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "unchanged");
  assert.equal(result.changed, false);
  assert.deepEqual(standIn.snapshot(), before);
  assert.equal(standIn.bboxCallCount(), 1);
  assertAlmostEqual(result.metrics.scaleX, 1, "scaleX");
  assertAlmostEqual(result.metrics.scaleY, 1, "scaleY");
  assertAlmostEqual(result.metrics.widthEm, 175 / 11, "widthEm");
  assertAlmostEqual(result.metrics.heightEm, 2, "heightEm");
});

test("expands all four directions around a non-zero origin and keeps x and y", () => {
  const attributes = createBlockAttributes({
    viewBox: "10, 20, 100, 50",
    "data-width": "100",
    "data-height": "50",
  });
  const ink = { x: 2, y: 5, width: 120, height: 80 };
  const standIn = createSvgStandIn({ attributes, ink });
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "applied");
  const after = standIn.snapshot();
  const [viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight] = parseAttributeViewBox(after.viewBox);
  assertAlmostEqual(viewBoxX, 2, "viewBox x");
  assertAlmostEqual(viewBoxY, 5, "viewBox y");
  assertAlmostEqual(viewBoxWidth, 120, "viewBox width");
  assertAlmostEqual(viewBoxHeight, 80, "viewBox height");
  assertAlmostEqual(result.metrics.scaleX, 1.2, "scaleX");
  assertAlmostEqual(result.metrics.scaleY, 1.6, "scaleY");
  assertAlmostEqual(Number(after["data-width"]), 120, "data-width");
  assertAlmostEqual(Number(after["data-height"]), 80, "data-height");
  assertAlmostEqual(readEmAttribute(after.width, "width"), 120 / 11, "width em");
  assertAlmostEqual(readEmAttribute(after.height, "height"), 80 / 11, "height em");
});

test("keeps a non-unit data-to-viewBox ratio while scaling each axis by its own expansion", () => {
  const attributes = createBlockAttributes({
    viewBox: "0 0 100 10",
    "data-width": "200",
    "data-height": "30",
  });
  const ink = { x: -5, y: -2, width: 120, height: 20 };
  const standIn = createSvgStandIn({ attributes, ink });
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "applied");
  const after = standIn.snapshot();
  assertAlmostEqual(Number(after["data-width"]), 240, "data-width");
  assertAlmostEqual(Number(after["data-height"]), 60, "data-height");
  assertAlmostEqual(result.metrics.scaleX, 1.2, "scaleX");
  assertAlmostEqual(result.metrics.scaleY, 2, "scaleY");
  assertAlmostEqual(readEmAttribute(after.width, "width"), 240 / 11, "width em");
  assertAlmostEqual(readEmAttribute(after.height, "height"), 60 / 11, "height em");
  assertAlmostEqual(
    Number(after["data-width"]) / 200,
    result.metrics.scaleX,
    "data-width keeps the original ratio",
  );
  assertAlmostEqual(
    Number(after["data-height"]) / 30,
    result.metrics.scaleY,
    "data-height keeps the original ratio",
  );
});

test("is idempotent on a second call while measuring current ink", () => {
  const attributes = createBlockAttributes();
  const ink = { x: 0, y: -0.7290410995, width: 137.9730072, height: 13.7290410995 };
  const standIn = createSvgStandIn({ attributes, ink });
  const first = layoutBlockMathSvg(standIn.target);
  assert.equal(first.status, "applied");
  const afterFirst = standIn.snapshot();
  const second = layoutBlockMathSvg(standIn.target);
  assert.equal(second.status, "unchanged");
  assert.equal(second.changed, false);
  assert.deepEqual(standIn.snapshot(), afterFirst);
  assert.equal(standIn.bboxCallCount(), 2);
  assertAlmostEqual(
    second.metrics.effectiveDataWidth,
    first.metrics.effectiveDataWidth,
    "effectiveDataWidth",
  );
  assertAlmostEqual(
    second.metrics.effectiveDataHeight,
    first.metrics.effectiveDataHeight,
    "effectiveDataHeight",
  );
});

test("remeasures changed ink on the same target even when its attributes stay unchanged", () => {
  const attributes = createBlockAttributes({
    viewBox: "0 0 10 10",
    "data-width": "10",
    "data-height": "10",
    width: `${10 / 11}em`,
    height: `${10 / 11}em`,
  });
  const ink = { x: 0, y: -1, width: 10, height: 11 };
  const standIn = createSvgStandIn({ attributes, ink });
  assert.equal(layoutBlockMathSvg(standIn.target).status, "applied");
  const afterFirst = standIn.snapshot();
  ink.y = -20;
  ink.height = 30;
  assert.deepEqual(standIn.snapshot(), afterFirst);
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "applied");
  assert.deepEqual(parseAttributeViewBox(standIn.snapshot().viewBox), [0, -20, 10, 30]);
  assertAlmostEqual(Number(standIn.snapshot()["data-height"]), 30, "remeasured data-height");
  assert.equal(standIn.bboxCallCount(), 2);
});

test("does not reuse a previous measurement when a later getBBox fails", () => {
  const ink = { x: 0, y: -1, width: 138, height: 14 };
  const standIn = createSvgStandIn({ attributes: createBlockAttributes(), ink });
  assert.equal(layoutBlockMathSvg(standIn.target).status, "applied");
  const beforeFailure = standIn.snapshot();
  standIn.target.getBBox = () => {
    throw new Error("later measurement failed");
  };
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "unmeasured");
  assert.equal(result.changed, false);
  assert.deepEqual(standIn.snapshot(), beforeFailure);
});

test("rejects zero output dimensions caused by underflow before changing attributes", () => {
  const attributes = createBlockAttributes({
    viewBox: "0 0 1 1",
    "data-width": "5e-324",
    "data-height": "1",
    width: "5e-324em",
    height: "1em",
  });
  const ink = { x: -1, y: 0, width: 2, height: 1 };
  const standIn = createSvgStandIn({ attributes, ink });
  const before = standIn.snapshot();
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "invalid");
  assert.equal(result.metrics.widthEm, 0);
  assert.equal(result.changed, false);
  assert.deepEqual(standIn.snapshot(), before);
});

test("stays unchanged when already-expanded attributes are measured again on a fresh target", () => {
  const ink = { x: 0, y: -0.7290410995, width: 137.9730072, height: 13.7290410995 };
  const firstStandIn = createSvgStandIn({ attributes: createBlockAttributes(), ink });
  assert.equal(layoutBlockMathSvg(firstStandIn.target).status, "applied");
  const replayedAttributes = firstStandIn.snapshot();
  const secondStandIn = createSvgStandIn({ attributes: replayedAttributes, ink });
  const result = layoutBlockMathSvg(secondStandIn.target);
  assert.equal(result.status, "unchanged");
  assert.deepEqual(secondStandIn.snapshot(), replayedAttributes);
});

test("raw output is skipped before any measurement or attribute write", () => {
  const attributes = createBlockAttributes();
  const ink = { x: 0, y: -20, width: 138, height: 33 };
  const standIn = createSvgStandIn({ attributes, ink });
  const before = standIn.snapshot();
  const result = layoutBlockMathSvg(standIn.target, { raw: true });
  assert.equal(result.status, "skipped");
  assert.equal(result.changed, false);
  assert.equal(standIn.bboxCallCount(), 0);
  assert.deepEqual(standIn.snapshot(), before);
});

test("reports invalid for missing or malformed viewBox values without writing", () => {
  const malformedViewBoxes = [
    "0 0 138",
    "0,0,138,13,7",
    "0 0 nan 13",
    "0 0 0 13",
    "0 0 -138 13",
    "0 0 1e999 13",
    "0,,0,138,13",
    "a b c d",
  ];
  const cases = [null, ...malformedViewBoxes];
  for (const currentViewBox of cases) {
    const attributes = createBlockAttributes();
    if (currentViewBox === null) {
      delete attributes.viewBox;
    } else {
      attributes.viewBox = currentViewBox;
    }
    const standIn = createSvgStandIn({ attributes, ink: { x: 0, y: -1, width: 10, height: 10 } });
    const before = standIn.snapshot();
    const result = layoutBlockMathSvg(standIn.target);
    assert.equal(result.status, "invalid", `viewBox ${String(currentViewBox)}`);
    assert.equal(result.changed, false);
    assert.deepEqual(standIn.snapshot(), before);
    assert.equal(standIn.bboxCallCount(), 0);
    assert.equal(result.metrics.originalViewBox, null);
  }
});

test("reports invalid for non-finite or non-positive data metrics without writing", () => {
  const dataCases = [
    { "data-width": "NaN" },
    { "data-width": "Infinity" },
    { "data-width": "0" },
    { "data-width": "-5" },
    { "data-width": "1.2.3" },
    { "data-width": "" },
    { "data-height": "Infinity" },
    { "data-height": "0" },
    { "data-height": "abc" },
  ];
  for (const overrides of dataCases) {
    const standIn = createSvgStandIn({
      attributes: createBlockAttributes(overrides),
      ink: { x: 0, y: -1, width: 10, height: 10 },
    });
    const before = standIn.snapshot();
    const result = layoutBlockMathSvg(standIn.target);
    assert.equal(result.status, "invalid", JSON.stringify(overrides));
    assert.equal(result.changed, false);
    assert.deepEqual(standIn.snapshot(), before);
    assert.equal(standIn.bboxCallCount(), 0);
  }
  const missingAttributes = createBlockAttributes();
  delete missingAttributes["data-height"];
  const missingStandIn = createSvgStandIn({
    attributes: missingAttributes,
    ink: { x: 0, y: -1, width: 10, height: 10 },
  });
  const missingBefore = missingStandIn.snapshot();
  const missingResult = layoutBlockMathSvg(missingStandIn.target);
  assert.equal(missingResult.status, "invalid");
  assert.deepEqual(missingStandIn.snapshot(), missingBefore);
});

test("reports invalid for non-positive or non-finite unitsPerEm", () => {
  const invalidUnits = [0, -11, Number.NaN, Number.POSITIVE_INFINITY];
  for (const unitsPerEm of invalidUnits) {
    const standIn = createSvgStandIn({
      attributes: createBlockAttributes(),
      ink: { x: 0, y: -1, width: 10, height: 10 },
    });
    const before = standIn.snapshot();
    const result = layoutBlockMathSvg(standIn.target, { unitsPerEm });
    assert.equal(result.status, "invalid", `unitsPerEm ${unitsPerEm}`);
    assert.equal(result.changed, false);
    assert.deepEqual(standIn.snapshot(), before);
    assert.equal(result.metrics.unitsPerEm, null);
  }
});

test("reports unmeasured when getBBox throws and leaves every attribute untouched", () => {
  const standIn = createSvgStandIn({
    attributes: createBlockAttributes(),
    inkError: new Error("no layout box"),
  });
  const before = standIn.snapshot();
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "unmeasured");
  assert.equal(result.changed, false);
  assert.deepEqual(standIn.snapshot(), before);
  assert.notEqual(result.metrics.originalViewBox, null);
  assert.equal(result.metrics.inkBounds, null);
});

test("reports unmeasured for zero-area or non-finite ink instead of treating it as measured", () => {
  const inkCases = [
    undefined,
    null,
    { x: 0, y: 0, width: 0, height: 0 },
    { x: 0, y: 0, width: 138, height: 0 },
    { x: 0, y: 0, width: 0, height: 13 },
    { x: 0, y: 0, width: -2, height: 13 },
    { x: Number.NaN, y: 0, width: 10, height: 10 },
    { x: 0, y: Number.POSITIVE_INFINITY, width: 10, height: 10 },
  ];
  for (const ink of inkCases) {
    const standIn = createSvgStandIn({ attributes: createBlockAttributes(), ink });
    const before = standIn.snapshot();
    const result = layoutBlockMathSvg(standIn.target);
    assert.equal(result.status, "unmeasured", `ink ${JSON.stringify(ink)}`);
    assert.equal(result.changed, false);
    assert.deepEqual(standIn.snapshot(), before);
  }
});

test("preserves style, overflow, preserveAspectRatio and unrelated attributes", () => {
  const attributes = createBlockAttributes({
    style: "vertical-align: -0.42em;",
    overflow: "visible",
    preserveAspectRatio: "xMidYMid meet",
    "data-custom": "keep-me",
  });
  const ink = { x: 0, y: -0.7290410995, width: 137.9730072, height: 13.7290410995 };
  const standIn = createSvgStandIn({ attributes, ink });
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "applied");
  const after = standIn.snapshot();
  assert.equal(after.style, attributes.style);
  assert.equal(after.overflow, attributes.overflow);
  assert.equal(after.preserveAspectRatio, attributes.preserveAspectRatio);
  assert.equal(after["data-custom"], "keep-me");
  assert.equal(after["data-render-typst"], attributes["data-render-typst"]);
  assert.deepEqual(Object.keys(after).sort(), Object.keys(attributes).sort());
});

test("reports getBBox coverage limits without relying on browser globals", () => {
  const ink = { x: 0, y: -0.7290410995, width: 137.9730072, height: 13.7290410995 };
  const standIn = createSvgStandIn({ attributes: createBlockAttributes(), ink });
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "applied");
  assert.ok(result.limitations.some((limitation) => limitation.includes("getBBox")));
  assert.ok(result.limitations.some((limitation) => limitation.includes("stand-in")));
  assert.equal(typeof globalThis.document, "undefined");
  assert.equal(typeof globalThis.window, "undefined");
});

test("reports invalid when the ink union overflows instead of writing partial sizes", () => {
  const attributes = createBlockAttributes({
    viewBox: "1e308 0 1 1",
    "data-width": "1",
    "data-height": "1",
  });
  const ink = { x: 1e308, y: 0, width: 1, height: 1 };
  const standIn = createSvgStandIn({ attributes, ink });
  const before = standIn.snapshot();
  const result = layoutBlockMathSvg(standIn.target);
  assert.equal(result.status, "invalid");
  assert.equal(result.changed, false);
  assert.deepEqual(standIn.snapshot(), before);
});

test("accepts a positive unitsPerEm override for the em output", () => {
  const ink = { x: 0, y: -0.7290410995, width: 137.9730072, height: 13.7290410995 };
  const standIn = createSvgStandIn({ attributes: createBlockAttributes(), ink });
  const result = layoutBlockMathSvg(standIn.target, { unitsPerEm: 13 });
  assert.equal(result.status, "applied");
  const after = standIn.snapshot();
  assertAlmostEqual(readEmAttribute(after.width, "width"), 138 / 13, "width em");
  assertAlmostEqual(readEmAttribute(after.height, "height"), 13.7290410995 / 13, "height em");
  assert.equal(result.metrics.unitsPerEm, 13);
});

test("reports invalid when the target lacks the structural SVG interface", () => {
  const result = layoutBlockMathSvg(null);
  assert.equal(result.status, "invalid");
  assert.equal(result.changed, false);
});
