import test from "node:test";
import assert from "node:assert/strict";
import { editorViewport, fitPanel, installPanelViewport, trackPanelPopup } from "../../src/editor/panel-viewport.ts";

test("visual viewport offsets and safe insets constrain a panel after zoom and pan", () => {
  const view = editorViewport({
    innerWidth: 1024, innerHeight: 800,
    visualViewport: { offsetLeft: 60, offsetTop: 100, width: 360, height: 300 },
    document: { querySelector: () => ({}) },
    getComputedStyle: () => ({ paddingTop: "24px", paddingLeft: "2px", paddingBottom: "18px" }),
  });
  assert.deepEqual(view, { left: 68, right: 412, top: 124, bottom: 382, width: 344, height: 258 });
  assert.deepEqual(fitPanel(view, { left: 507, top: 275, width: 340, height: 110 }, 100), { left: 72, top: 272 });
  assert.deepEqual(fitPanel(view, { left: 96, top: 188, width: 200, height: 110 }, 100), { left: 96, top: 172 });
});

test("keyboard resize leaves room for a scrollable popup and restores drag coordinates on dismissal", () => {
  const visualViewport = Object.assign(new EventTarget(), { width: 1400, height: 900, offsetTop: 0 });
  let frame;
  const win = Object.assign(new EventTarget(), {
    visualViewport,
    getComputedStyle: () => ({ position: "fixed" }),
    requestAnimationFrame(fn) { frame = fn; return 1; },
    cancelAnimationFrame() { frame = undefined; },
  });
  let removed = false;
  const panel = {
    ownerDocument: { defaultView: win, createElement: () => ({ style: {}, setAttribute() {}, remove() { removed = true; } }) },
    append() {}, getClientRects: () => [1], isConnected: true,
    style: { left: "507px", top: "275px", maxWidth: "", maxHeight: "" },
    get offsetWidth() { return Math.min(615, parseFloat(this.style.maxWidth)); },
    get clientWidth() { return this.offsetWidth - 2; },
    offsetHeight: 102,
  };
  const stop = installPanelViewport(panel);
  const find = { style: {}, scrollHeight: 132 };
  const popup = trackPanelPopup(panel, find, "find");
  assert.equal(find.style.bottom, "auto");
  Object.assign(visualViewport, { width: 390, height: 220, offsetTop: 30 });
  visualViewport.dispatchEvent(new Event("resize"));
  frame();
  assert.equal(panel.style.left, "8px");
  assert.equal(panel.style.top, "140px");
  assert.equal(find.style.top, "auto");
  assert.equal(find.style.maxHeight, "96px");
  assert.equal(find.style.width, "372px");
  Object.assign(visualViewport, { width: 1400, height: 900, offsetTop: 0 });
  visualViewport.dispatchEvent(new Event("scroll"));
  frame();
  assert.equal(panel.style.left, "507px");
  assert.equal(panel.style.top, "275px");
  panel.style.left = "310px";
  popup.refresh();
  popup.dispose();
  stop();
  assert.deepEqual(panel.style, { left: "310px", top: "275px", maxWidth: "", maxHeight: "" });
  assert.equal(removed, true);
  visualViewport.dispatchEvent(new Event("resize"));
  assert.equal(frame, undefined);
});
