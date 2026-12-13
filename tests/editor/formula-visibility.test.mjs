import assert from "node:assert/strict";
import test from "node:test";
import { formulaScrollDelta } from "../../src/editor/formula-visibility.ts";

const rect = (top, bottom, left = 0, right = 500) => ({ top, bottom, left, right });
const pane = rect(80, 796);
const panel = rect(370, 770);

test("a fully visible formula in the bottom 32px stays below the fixed editor", () => {
  assert.equal(formulaScrollDelta(rect(770, 790), pane, panel, -500, 500), 0);
});

test("a split pane clips the formula even when it is inside the window", () => {
  assert.equal(formulaScrollDelta(rect(420, 440), rect(80, 380), panel, -500, 500), 70);
  assert.equal(formulaScrollDelta(rect(60, 90), pane, panel, -500, 500), -20);
});

test("choose the nearest reachable opening and ignore panels beside the output", () => {
  const formula = rect(740, 760, 300, 380);
  assert.equal(formulaScrollDelta(formula, pane, panel, -500, 500), -30);
  assert.equal(formulaScrollDelta(formula, pane, panel, -5, 500), 390);
  assert.equal(formulaScrollDelta(formula, pane, rect(370, 770, 0, 250), -500, 500), 0);
});

test("avoid futile jumps for oversized, hidden or fully covered previews", () => {
  assert.equal(formulaScrollDelta(rect(0, 900), pane, panel, -500, 500), 0);
  assert.equal(formulaScrollDelta(rect(0, 0), pane, panel, -500, 500), 0);
  assert.equal(formulaScrollDelta(rect(800, 830), pane, pane, -500, 500), 0);
  assert.equal(formulaScrollDelta(rect(900, 920), pane, panel, -500, 30), 0);
});

test("editing a visible part of a long derivation does not align it to the panel", () => {
  assert.equal(formulaScrollDelta(rect(-339, 736), rect(85, 886), rect(30, 470), -2286, 331), 0);
  assert.equal(formulaScrollDelta(rect(-339, 800), rect(85, 886), rect(30, 764), -2286, 331), 0);
});
