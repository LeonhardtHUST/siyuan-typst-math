import assert from "node:assert/strict";
import test from "node:test";
import { expandViewBoxToInk } from "../../src/renderer/svg-geometry.ts";

const coordinateTolerance = 1e-9;

function assertRectContains(outerRect, innerRect, message) {
  assert.ok(outerRect.x <= innerRect.x + coordinateTolerance, `${message}: left edge`);
  assert.ok(outerRect.y <= innerRect.y + coordinateTolerance, `${message}: top edge`);
  assert.ok(
    outerRect.x + outerRect.width >= innerRect.x + innerRect.width - coordinateTolerance,
    `${message}: right edge`,
  );
  assert.ok(
    outerRect.y + outerRect.height >= innerRect.y + innerRect.height - coordinateTolerance,
    `${message}: bottom edge`,
  );
}

test("rejects viewBox values with non-finite or non-positive dimensions", () => {
  const invalidViewBoxes = [
    { x: 0, y: 0, width: 0, height: 13 },
    { x: 0, y: 0, width: -1, height: 13 },
    { x: 0, y: 0, width: Number.NaN, height: 13 },
    { x: Number.POSITIVE_INFINITY, y: 0, width: 138, height: 13 },
    { x: 0, y: 0, width: 138, height: 0 },
    { x: 0, y: Number.NaN, width: 138, height: 13 },
  ];
  for (const invalidViewBox of invalidViewBoxes) {
    assert.throws(() => expandViewBoxToInk(invalidViewBox, null), RangeError);
  }
});

test("rejects a missing viewBox object with a type error", () => {
  assert.throws(() => expandViewBoxToInk(null, null), TypeError);
  assert.throws(() => expandViewBoxToInk(undefined, null), TypeError);
});

test("keeps the original viewBox for missing, empty, zero or non-finite ink", () => {
  const viewBox = { x: 1, y: 2, width: 3, height: 4 };
  const unusableInkBounds = [
    undefined,
    null,
    { x: 0, y: 0, width: 0, height: 10 },
    { x: 0, y: 0, width: 10, height: 0 },
    { x: 0, y: 0, width: Number.NaN, height: 10 },
    { x: 0, y: 0, width: 10, height: Number.POSITIVE_INFINITY },
    { x: 0, y: 0, width: -5, height: 10 },
    { x: 0, y: 0, width: 10, height: -5 },
  ];
  for (const unusableInk of unusableInkBounds) {
    const expanded = expandViewBoxToInk(viewBox, unusableInk);
    assert.deepEqual(expanded, viewBox);
    assert.notEqual(expanded, viewBox);
  }
});

test("throws when an edge addition overflows", () => {
  const viewBox = { x: Number.MAX_VALUE, y: 0, width: Number.MAX_VALUE, height: 1 };
  const inkBounds = { x: 0, y: 0, width: 1, height: 1 };
  assert.throws(() => expandViewBoxToInk(viewBox, inkBounds), RangeError);
});

test("rejects overflowing viewBox edges before ignoring unusable ink", () => {
  const viewBoxes = [
    { x: Number.MAX_VALUE, y: 0, width: Number.MAX_VALUE, height: 1 },
    { x: 0, y: Number.MAX_VALUE, width: 1, height: Number.MAX_VALUE },
  ];
  const unusableInkBounds = [
    undefined,
    null,
    { x: 0, y: 0, width: 0, height: 1 },
    { x: Number.NaN, y: 0, width: 1, height: 1 },
  ];
  for (const viewBox of viewBoxes) {
    for (const inkBounds of unusableInkBounds) {
      assert.throws(() => expandViewBoxToInk(viewBox, inkBounds), RangeError);
    }
  }
});

test("rejects ink whose right or bottom edge overflows", () => {
  const viewBox = { x: 0, y: 0, width: 1, height: 1 };
  const inkBounds = [
    { x: Number.MAX_VALUE, y: 0, width: Number.MAX_VALUE, height: 1 },
    { x: 0, y: Number.MAX_VALUE, width: 1, height: Number.MAX_VALUE },
  ];
  for (const ink of inkBounds) {
    assert.throws(() => expandViewBoxToInk(viewBox, ink), RangeError);
  }
});

test("ignores ink with non-finite origins", () => {
  const viewBox = { x: 1, y: 2, width: 3, height: 4 };
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.deepEqual(expandViewBoxToInk(viewBox, { x: value, y: 0, width: 1, height: 1 }), viewBox);
    assert.deepEqual(expandViewBoxToInk(viewBox, { x: 0, y: value, width: 1, height: 1 }), viewBox);
  }
});

test("rejects a union whose positive extent is lost to floating-point rounding", () => {
  const viewBox = { x: 1e308, y: 0, width: 1, height: 1 };
  assert.throws(() => expandViewBoxToInk(viewBox, { ...viewBox }), RangeError);
});

test("throws when the union dimensions overflow", () => {
  const viewBox = { x: -Number.MAX_VALUE, y: 0, width: 1, height: 1 };
  const inkBounds = { x: Number.MAX_VALUE - 1, y: 0, width: 1, height: 1 };
  assert.throws(() => expandViewBoxToInk(viewBox, inkBounds), RangeError);
});

test("is idempotent when applied twice with the same ink", () => {
  const viewBox = { x: 10, y: 20, width: 100, height: 50 };
  const inkBounds = { x: 2, y: 5, width: 120, height: 80 };
  const firstPass = expandViewBoxToInk(viewBox, inkBounds);
  const secondPass = expandViewBoxToInk(firstPass, inkBounds);
  assert.deepEqual(secondPass, firstPass);
});

test("contains both the original viewBox and the painted ink without shrinking", () => {
  const viewBox = { x: -3.5, y: 8.25, width: 40, height: 12.5 };
  const inkBounds = { x: -9.75, y: 6.5, width: 60, height: 20 };
  const expanded = expandViewBoxToInk(viewBox, inkBounds);
  assertRectContains(expanded, viewBox, "union contains viewBox");
  assertRectContains(expanded, inkBounds, "union contains ink");
  assert.ok(expanded.width * expanded.height >= viewBox.width * viewBox.height);
});

test("returns a detached rectangle without mutating the inputs", () => {
  const viewBox = { x: 0, y: 0, width: 100, height: 10 };
  const inkBounds = { x: -5, y: -2, width: 120, height: 20 };
  const expanded = expandViewBoxToInk(viewBox, inkBounds);
  assert.notEqual(expanded, viewBox);
  assert.notEqual(expanded, inkBounds);
  expanded.x = 999;
  assert.deepEqual(viewBox, { x: 0, y: 0, width: 100, height: 10 });
  assert.deepEqual(inkBounds, { x: -5, y: -2, width: 120, height: 20 });
});

test("preserves original padding on edges that ink does not cross", () => {
  const viewBox = { x: 5, y: 7, width: 100, height: 20 };
  const inkBounds = { x: 10, y: -5, width: 80, height: 10 };
  const expanded = expandViewBoxToInk(viewBox, inkBounds);
  assert.deepEqual(expanded, { x: 5, y: -5, width: 100, height: 32 });
  assert.equal(expanded.x, viewBox.x);
  assert.equal(expanded.width, viewBox.width);
  assert.equal(expanded.y + expanded.height, viewBox.y + viewBox.height);
});
