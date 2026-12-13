import assert from "node:assert/strict";
import test from "node:test";
import { createNativeMathSave, DetachedFormulaError } from "../../src/editor/native-math-save.ts";

function fixture() {
  const calls = [];
  const failures = [];
  const textarea = {
    value: "alpha", isConnected: true, ownerDocument: {},
    selectionStart: 1, selectionEnd: 3, selectionDirection: "backward",
    focus() { this.ownerDocument.activeElement = this; },
    setSelectionRange(...args) { calls.push(args); },
  };
  textarea.focus();
  const protyle = {
    toolbar: { subElementCloseCB() {
      assert.equal(this, protyle.toolbar);
      calls.push(textarea.value);
      textarea.ownerDocument.activeElement = null;
    } },
    wysiwyg: { flushPendingInput() { calls.push("flush"); } },
  };
  return { calls, failures, input: { textarea, protyle, source: textarea.value, composing: false } };
}

test("manual save always commits before flushing, preserves selection and stays silent", async () => {
  const { calls, failures, input } = fixture();
  const controller = createNativeMathSave(() => false, error => failures.push(error));
  await controller.save(input);
  await controller.save(input);
  assert.deepEqual(calls, Array(2).fill(["alpha", [1, 3, "backward"], "flush"]).flat());
  assert.equal(input.textarea.ownerDocument.activeElement, input.textarea);
  assert.deepEqual(failures, []);
});

test("manual save cancels the pending debounce", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, failures, input } = fixture();
  const controller = createNativeMathSave(() => true, error => failures.push(error));
  controller.schedule(input);
  await controller.save(input);
  t.mock.timers.tick(500);
  assert.deepEqual(calls, ["alpha", [1, 3, "backward"], "flush"]);
  assert.deepEqual(failures, []);
});

test("an orphaned formula never calls the native commit or flush, including pending autosave", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, failures, input } = fixture();
  input.renderElement = { isConnected: true };
  input.protyle.wysiwyg.element = { contains: element => element === input.renderElement };
  const controller = createNativeMathSave(() => true, error => failures.push(error));
  controller.schedule(input);
  input.renderElement.isConnected = false;
  t.mock.timers.tick(450);
  await Promise.resolve();
  assert.equal(failures.length, 1);
  input.renderElement.isConnected = true;
  input.protyle.wysiwyg.element = { contains: () => false };
  await controller.save(input);
  assert.equal(failures.length, 2);
  assert.ok(failures.every(error => error instanceof DetachedFormulaError));
  assert.deepEqual(calls, []);
  assert.equal(input.textarea.value, "alpha");
});

test("missing commit, host exceptions and rejected flushes each report one failure", async () => {
  const { failures, input } = fixture();
  const controller = createNativeMathSave(() => false, error => failures.push(error));
  input.protyle.wysiwyg.flushPendingInput = async () => { throw new Error("flush"); };
  await controller.save(input);
  for (const callback of [undefined, () => { throw new Error("commit"); }, async () => false]) {
    input.protyle.toolbar.subElementCloseCB = callback;
    await controller.save(input);
  }
  assert.equal(failures.length, 4);
});

function longFormula() {
  const { input, failures } = fixture();
  const pane = {
    scrollTop: 2136,
    contains: node => node === input.renderElement,
    scrollTo({ top }) { this.scrollTop = top; },
  };
  input.renderElement = { closest: selector => selector === ".protyle-content" ? pane : null };
  input.protyle.toolbar.subElementCloseCB = () => {
    // SiYuan temporarily replaces the tall SVG with its cursor during commit.
    input.textarea.ownerDocument.activeElement = null;
    pane.scrollTop = 1559;
  };
  const controller = createNativeMathSave(() => true, error => failures.push(error));
  return { input, failures, pane, controller };
}

test("autosave restores the pane after the host collapses a long formula near document end", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { controller, input, pane, failures } = longFormula();
  controller.schedule(input);
  t.mock.timers.tick(450);
  assert.equal(pane.scrollTop, 1559);
  await Promise.resolve();
  assert.equal(pane.scrollTop, 2136);
  assert.deepEqual(failures, []);
});

test("a save never reverses a subsequent scroll or focus change", async () => {
  for (const action of ["scroll", "blur"]) {
    const { controller, input, pane } = longFormula();
    const saved = controller.save(input);
    if (action === "scroll") pane.scrollTop = 1300;
    else input.textarea.ownerDocument.activeElement = null;
    await saved;
    assert.equal(pane.scrollTop, action === "scroll" ? 1300 : 1559);
  }
});

function blockPreview(existingCaret = null) {
  const host = fixture();
  const preview = { shadowRoot: {}, getAttribute: name => name === "data-typst-preview" ? "block" : null };
  const frame = {
    firstElementChild: preview, caret: existingCaret,
    append(node) { this.caret = node; },
  };
  host.input.renderElement = {
    firstElementChild: frame,
    getAttribute: name => name === "data-type" ? "NodeMathBlock" : null,
    querySelector: selector => selector === ".protyle-cursor" ? frame.caret : null,
    closest: () => null,
    ownerDocument: { createElement: () => ({ remove() { frame.caret = null; } }) },
  };
  const controller = createNativeMathSave(() => true, error => host.failures.push(error));
  return { ...host, controller, frame, preview };
}

test("a mid-document save keeps the preview mounted before browser scroll anchoring runs", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { input, controller, frame, preview, failures } = blockPreview();
  let commits = 0;
  input.protyle.toolbar.subElementCloseCB = () => {
    commits++;
    // SiYuan focusBlock calls genRenderFrame unless a native caret already exists.
    if (frame.caret?.className !== "protyle-cursor") frame.firstElementChild = null;
    assert.equal(frame.firstElementChild, preview);
    assert.equal(frame.caret.textContent, "\u200B");
  };
  controller.schedule(input);
  t.mock.timers.tick(450);
  assert.equal(frame.caret, null);
  await controller.save(input);
  assert.equal(commits, 2);
  assert.equal(frame.firstElementChild, preview);
  assert.equal(frame.caret, null);
  assert.deepEqual(failures, []);
});

test("failed commits remove only the caret provided by the plugin", async () => {
  for (const original of [null, { className: "protyle-cursor" }]) {
    const { input, controller, frame, failures } = blockPreview(original);
    const error = new Error("commit failed");
    input.protyle.toolbar.subElementCloseCB = () => {
      assert.ok(frame.caret);
      if (original) assert.equal(frame.caret, original);
      throw error;
    };
    await controller.save(input);
    assert.deepEqual(failures, [error]);
    assert.equal(frame.caret, original);
  }
});
