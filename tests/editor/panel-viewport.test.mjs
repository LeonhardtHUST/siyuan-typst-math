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

function pointer(target, type, clientX, clientY, pointerId = 1) {
  const event = Object.assign(new Event(type, { cancelable: true }), { pointerId, clientX, clientY, button: 0 });
  target.dispatchEvent(event);
  return event;
}

function floatingFixture() {
  const visualViewport = Object.assign(new EventTarget(), { width: 1000, height: 800 });
  const win = Object.assign(new EventTarget(), {
    innerWidth: 1000, innerHeight: 800, visualViewport,
    getComputedStyle: () => ({ position: "fixed" }),
    requestAnimationFrame() { return 1; }, cancelAnimationFrame() {},
  });
  const ownerDocument = { defaultView: win, createElement: () => ({ style: {}, setAttribute() {}, remove() {} }) };
  ownerDocument.body = { ownerDocument };
  const panel = {
    ownerDocument, append() {}, getClientRects: () => [1], isConnected: true,
    style: { left: "180px", top: "250px", maxWidth: "", maxHeight: "" },
    offsetWidth: 500, clientWidth: 498, offsetHeight: 90,
    getBoundingClientRect: () => ({ right: 680, top: 250, bottom: 340 }),
  };
  const popup = {
    ownerDocument, style: {}, scrollHeight: 198,
    get offsetWidth() { return parseFloat(this.style.width); },
    get offsetHeight() { return Math.min(200, parseFloat(this.style.maxHeight)); },
    get offsetLeft() { return parseFloat(this.style.left); },
    get offsetTop() { return parseFloat(this.style.top); },
  };
  const handle = Object.assign(new EventTarget(), { style: {} });
  return { win, visualViewport, panel, popup, handle };
}

test("history can detach from the toolbar, ignores control clicks and follows viewport bounds after a drag", () => {
  const { win, visualViewport, panel, popup, handle } = floatingFixture();
  const stop = installPanelViewport(panel);
  const placement = trackPanelPopup(panel, popup, "history", { getBoundingClientRect: () => ({ right: 600 }) }, handle);
  assert.deepEqual([popup.offsetLeft, popup.offsetTop, popup.offsetWidth], [200, 346, 400]);
  handle.closest = () => ({});
  assert.equal(pointer(handle, "pointerdown", 210, 360).defaultPrevented, false);
  handle.closest = () => null;
  assert.equal(pointer(handle, "pointerdown", 210, 360).defaultPrevented, true);
  pointer(win, "pointermove", 510, 514, 2);
  assert.equal(popup.offsetLeft, 200);
  pointer(win, "pointermove", 510, 514);
  pointer(win, "pointerup", 510, 514);
  pointer(win, "pointermove", 700, 650);
  panel.style.top = "100px";
  placement.refresh();
  assert.deepEqual([popup.offsetLeft, popup.offsetTop], [500, 500]);
  Object.assign(visualViewport, { width: 320, height: 380, offsetTop: 60 });
  placement.refresh();
  assert.deepEqual([popup.offsetLeft, popup.offsetTop, popup.offsetWidth], [8, 232, 304]);
  pointer(handle, "pointerdown", 10, 240);
  placement.dispose();
  assert.equal(handle.style.cursor, "grab");
  assert.equal(pointer(handle, "pointerdown", 10, 240).defaultPrevented, false);
  stop();
});

test("numbering falls back to center without a trigger, anchored for a non-fixed host and movable in both cases", () => {
  for (const anchored of [true, false]) {
    const { win, visualViewport, panel, popup, handle } = floatingFixture();
    const placement = trackPanelPopup(anchored ? panel : panel.ownerDocument.body, popup, "numbering", null, handle);
    assert.deepEqual([popup.offsetWidth, popup.offsetHeight], [328, 200]);
    assert.deepEqual([popup.offsetLeft, popup.offsetTop], anchored ? [352, 346] : [336, 300]);
    pointer(handle, "pointerdown", popup.offsetLeft + 5, popup.offsetTop + 10);
    pointer(win, "pointermove", 205, 90);
    pointer(win, "pointercancel", 205, 90);
    pointer(win, "pointermove", 300, 300);
    assert.deepEqual([popup.offsetLeft, popup.offsetTop], [200, 80]);
    Object.assign(visualViewport, { width: 320, height: 180 });
    visualViewport.dispatchEvent(new Event("resize"));
    assert.deepEqual([popup.offsetLeft, popup.offsetTop, popup.offsetHeight], [8, 8, 164]);
    placement.dispose();
    Object.assign(visualViewport, { width: 800, height: 800 });
    visualViewport.dispatchEvent(new Event("resize"));
    assert.equal(popup.offsetLeft, 8);
  }
});
