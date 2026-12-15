import assert from "node:assert/strict";
import test from "node:test";
import { motionDuration, motionProperty } from "../../src/editor/motion.ts";
import { panelPopupMotion } from "../../src/editor/panel-motion.ts";

test("duration scaling follows the owning window, including exit cleanup and reduced motion", () => {
  let factor = "", reduced = false, delay, removed = 0;
  const timings = [];
  const win = {
    document:{ documentElement:{style:{getPropertyValue(key) { assert.equal(key, motionProperty); return factor; }}}},
    matchMedia: () => ({matches:reduced}), getComputedStyle: () => ({}),
    setTimeout(fn, ms) { delay = ms; return 1; }, clearTimeout() {},
  };
  const el = {
    ownerDocument:{defaultView:win}, style:{}, setAttribute(){}, removeAttribute(){},
    animate(_, options) { timings.push(options); return {cancel(){}}; },
  };
  assert.equal(motionDuration(180, win), 180);
  const popup = panelPopupMotion("test");
  for (factor of ["0.375", "2"]) {
    popup.open(el);
    popup.close(el, () => removed++);
    const [enter, exit] = timings.splice(0);
    assert.equal(enter.duration, 180 * Number(factor));
    assert.equal(exit.duration, 140 * Number(factor));
    assert.notEqual(enter.easing, "linear");
    assert.notEqual(exit.easing, "linear");
    assert.ok(delay > exit.duration);
    popup.reset();
  }
  for (factor of ["0", "1"]) {
    reduced = factor === "1";
    popup.open(el);
    popup.close(el, () => removed++);
    assert.equal(timings.length, 0);
  }
  assert.equal(removed, 4);
});
