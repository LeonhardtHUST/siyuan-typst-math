import assert from "node:assert/strict";
import test from "node:test";
import {
  clearBlockPresentation,
  beginBlockPresentation,
  blockPresentationRenderKeyAttribute,
  blockPresentationStateAttribute,
  isBlockPresentationSettled,
  presentBlockMath,
  shouldSkipBlockPresentation,
} from "../../src/renderer/block-presentation.ts";

// Keep only precision, missing browser APIs and late observer callbacks here.
// The browser suite exercises the mounted SVG and host classes.
function attributes(initial) {
  const values = new Map(Object.entries(initial));
  return {
    getAttribute: name => values.get(name) ?? null,
    setAttribute: (name, value) => values.set(name, value),
    removeAttribute: name => values.delete(name),
    snapshot: () => Object.fromEntries(values),
  };
}

function createMeasuredInk() {
  return {x:0, y:-0.7290410995, width:137.9730072, height:13.7290410995};
}

function createSvgStandIn({ink}) {
  let calls = 0;
  const root = {
    ...attributes({viewBox:"0 0 138 13", "data-width":"138", "data-height":"13"}),
    tagName:"svg", firstElementChild:null,
    getBBox() {
      calls++;
      if (ink instanceof Error) throw ink;
      return ink;
    },
  };
  return {root, shadowRoot:{firstElementChild:root}, bboxCallCount:()=>calls,
    setInk: value => { ink = value; }, snapshot:root.snapshot};
}

test("without browser observers a failed measurement can retry at full precision", () => {
  const view = createSvgStandIn({ink:new Error("hidden")});
  const element = attributes({});
  const render = () => presentBlockMath(element, view.shadowRoot, {raw:false});
  assert.equal(render().layoutStatus, "unmeasured");
  assert.equal(element.getAttribute(blockPresentationStateAttribute), "unmeasured");
  assert.equal(view.snapshot().viewBox, "0 0 138 13");
  assert.equal(view.snapshot().width, 138/11 + "em");
  view.setInk(createMeasuredInk());
  assert.equal(render().state, "measured");
  assert.ok(view.snapshot().height.endsWith("em") && Math.abs(parseFloat(view.snapshot().height) - 13.7290410995 / 11) < 1e-9);
  assert.equal(view.snapshot().viewBox, "0 -0.7290410995 138 13.7290410995");
});

function delayedLayout() {
  const view = createSvgStandIn({ ink: {x: 0, y: 0, width: 0, height: 0} });
  const element = attributes({[blockPresentationRenderKeyAttribute]: "block:source"});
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

test("only a settled layout for the same source and mounted preview can be reused", () => {
  const prior = {renderedKey:"a", hasShadowRoot:true, layoutState:"measured"};
  for (const layoutState of ["measured", "skipped", "unmeasured", "invalid", "absent", null]) {
    const settled = ["measured", "skipped"].includes(layoutState);
    assert.equal(isBlockPresentationSettled(layoutState), settled, layoutState);
    assert.equal(shouldSkipBlockPresentation({...prior, layoutState}, "a"), settled, layoutState);
  }
  assert.equal(shouldSkipBlockPresentation({...prior, hasShadowRoot:false}, "a"), false);
  assert.equal(shouldSkipBlockPresentation(prior, "b"), false);
});
