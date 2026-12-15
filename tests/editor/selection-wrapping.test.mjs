import assert from "node:assert/strict";
import test from "node:test";
import { defaultSelectionWrapPairs, planSelectionWrap } from "../../src/editor/selection-wrapping.ts";

// Native input, shortcut handling and all six wrapper keys run in native-editing.browser.mjs.
// Test the planner separately for data normalized or rejected by a real textarea.
const plan = (value, selectionStart, selectionEnd, extra = {}) =>
  planSelectionWrap({ value, selectionStart, selectionEnd, key: "(", ...extra });

test("selection offsets and direction survive literal CRLF, CJK and surrogate pairs", () => {
  for (const [value, from, to, expected] of [
    ["行一\r\n行二\rline3", 0, 6, "(行一\r\n行二)\rline3"],
    ["a😀b", 1, 3, "a(😀)b"], ["a😀b", 3, 4, "a😀(b)"], ["x$y", 1, 2, "x($)y"],
  ]) {
    for (const selectionDirection of ["forward", "backward", undefined, "sideways"]) {
      const result = plan(value, from, to, {selectionDirection});
      assert.equal(result.expectedValue, expected);
      assert.equal(result.text, "(" + value.slice(from, to) + ")");
      assert.deepEqual([result.from, result.to, result.selectionStart, result.selectionEnd], [from, to, from + 1, to + 1]);
      assert.equal(result.selectionDirection, ["forward","backward"].includes(selectionDirection) ? selectionDirection : "none");
    }
  }
});

test("invalid or split offsets, non-wrapping keys and modified input never produce a plan", () => {
  for (const [from, to] of [
    [0,0], [1,1], [4,4], [-1,2], [0,5], [0,1.5], [1.5,3], [NaN,2], [0,Infinity], [2,1],
    [0,Number.MAX_SAFE_INTEGER], [0,-0.5], [2,3], [1,2], [2,4],
  ]) assert.equal(plan("a😀b", from, to), null, from + ".." + to);
  assert.equal(plan(42, 0, 1), null);
  for (const key of ["x", "", "ab", "😀", "Enter", "Process"]) assert.equal(plan("x", 0, 1, {key}), null);
  for (const field of ["ctrlKey","metaKey","altKey","isComposing","readOnly","disabled","keyCode"]) {
    assert.equal(plan("x", 0, 1, {[field]:field === "keyCode" ? 229 : true}), null, field);
  }
});

test("custom pairs replace the immutable default set and require nonempty closing text", () => {
  assert.deepEqual(defaultSelectionWrapPairs, { "(":")", "[":"]", "{":"}", "<":">", '"':'"', "|":"|" });
  assert.ok(Object.isFrozen(defaultSelectionWrapPairs));
  assert.throws(() => { defaultSelectionWrapPairs["("] = "]"; }, TypeError);
  for (const pairs of [{ "[":"]" }, { "(":"" }, { "(":7 }]) assert.equal(plan("ab", 0, 2, {pairs}), null);
  assert.equal(plan("ab", 0, 2, {key:"$", pairs:{$:"$$"}}).text, "$ab$$");
});
