import assert from "node:assert/strict";
import test from "node:test";
import { createNativeMathSave } from "../../src/editor/native-math-save.ts";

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
