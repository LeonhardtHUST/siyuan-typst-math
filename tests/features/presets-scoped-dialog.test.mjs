import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as afterMicrotasks } from "node:timers/promises";
import { showScopedPresetDialog } from "../../src/features/presets/scoped-dialog.ts";
import { t as message } from "../../src/i18n/index.ts";

class Element extends EventTarget {
  attributes = new Map();
  children = [];
  disabled = false;
  value = "";
  focusCount = 0;

  constructor(doc) {
    super();
    this.doc = doc;
  }
  setAttribute(key, value) { this.attributes.set(key, value); }
  append(...children) {
    this.children.push(...children);
    for (const child of children) child.parent = this;
  }
  remove() {
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = undefined;
  }
  get isConnected() { return this === this.doc.body || this.parent?.isConnected === true; }
  showModal() {}
  focus() { this.doc.activeElement = this; this.focusCount++; }
}

function fakeClock(t) {
  let now = 0;
  const timers = new Map();
  t.mock.method(globalThis, "setTimeout", (run, delay) => {
    const handle = Symbol();
    timers.set(handle, { run, due: now + delay });
    return handle;
  });
  t.mock.method(globalThis, "clearTimeout", handle => timers.delete(handle));
  return {
    pending: () => timers.size,
    tick(ms) {
      now += ms;
      for (const [handle, { run, due }] of timers) {
        if (due > now) continue;
        timers.delete(handle);
        run();
      }
    },
  };
}

const initial = {
  target: { kind: "document", id: "document-id" },
  revision: "initial",
  draft: { preamble: "original", macros: "", processor: "" },
};
const other = { ...initial, target: { kind: "notebook", id: "notebook-id" } };
const acknowledged = {
  ok: true,
  view: { ...initial, revision: "acknowledged", draft: { ...initial.draft, preamble: "read back" } },
};

function setup(t) {
  const clock = fakeClock(t);
  const elements = [];
  const doc = { createElement: () => {
    const element = new Element(doc);
    elements.push(element);
    return element;
  } };
  doc.body = doc.createElement();
  const prior = doc.createElement();
  doc.body.append(prior);
  doc.activeElement = prior;
  const confirmation = Promise.withResolvers();
  const save = t.mock.fn(() => confirmation.promise);
  const closed = t.mock.fn();
  const close = showScopedPresetDialog(doc, [initial, other], { save, closed });
  const byAttr = (key, value) => elements.find(el => el.attributes.get(key) === value);
  const field = key => byAttr(`data-scoped-preset-${key}`, "1");
  const action = key => byAttr("data-scoped-preset-action", key);
  const status = byAttr("role", "status");
  const controls = [field("scope"), field("preamble"), field("macros"), field("processor"), action("save"), action("clear")];
  const snapshot = () => ({
    status: status.textContent,
    target: field("target").textContent,
    values: controls.map(control => control.value),
    disabled: controls.map(control => control.disabled),
  });
  const startSave = () => {
    field("preamble").value = "edited";
    fire(action("save"), "click");
    assert.equal(save.mock.callCount(), 1);
    assert.deepEqual(save.mock.calls[0].arguments, [initial, { ...initial.draft, preamble: "edited" }]);
    assert.equal(status.textContent, message("common.savingAndChecking"));
    assert.equal(clock.pending(), 1);
  };
  return { clock, doc, prior, confirmation, save, closed, close, field, action, status, snapshot, startSave };
}

// Dispatch directly so the test exercises listeners even on held, disabled controls.
const fire = (element, type) => element.dispatchEvent(new Event(type));

test("delivered native close retires a pending scoped-preset panel once", async t => {
  const panel = setup(t);
  panel.startSave();
  const beforeClose = panel.snapshot();
  const modal = panel.field("dialog");

  fire(modal, "close");
  assert.equal(modal.isConnected, false);
  assert.equal(panel.closed.mock.callCount(), 1);
  assert.equal(panel.doc.activeElement, panel.prior);
  assert.equal(panel.prior.focusCount, 1);
  assert.equal(panel.clock.pending(), 0, "close must cancel the pending notice immediately");

  panel.close();
  fire(panel.action("close"), "click");
  panel.clock.tick(8000);
  panel.confirmation.resolve(acknowledged);
  await afterMicrotasks();
  assert.deepEqual(panel.snapshot(), beforeClose, "no timeout or acknowledgement may update the retired panel");

  panel.field("scope").value = other.target.kind;
  const beforeHeldEvents = panel.snapshot();
  fire(panel.action("save"), "click");
  fire(panel.action("clear"), "click");
  fire(panel.field("scope"), "change");
  assert.deepEqual(panel.snapshot(), beforeHeldEvents);
  assert.equal(panel.save.mock.callCount(), 1, "held controls must not trigger another save");
  assert.equal(panel.clock.pending(), 0);
  assert.equal(panel.closed.mock.callCount(), 1);
  assert.equal(panel.prior.focusCount, 1);
  assert.equal(panel.doc.activeElement, panel.prior);
});

test("acknowledgement on an open panel redraws the view and cancels the notice", async t => {
  const panel = setup(t);
  panel.startSave();
  panel.confirmation.resolve(acknowledged);
  await afterMicrotasks();

  assert.equal(panel.field("dialog").isConnected, true);
  assert.equal(panel.field("preamble").value, "read back");
  assert.equal(panel.action("save").disabled, false);
  assert.equal(panel.status.textContent, message("common.savedAndVerified"));
  assert.equal(panel.clock.pending(), 0);
  panel.clock.tick(8000);
  assert.equal(panel.status.textContent, message("common.savedAndVerified"));
  assert.equal(panel.save.mock.callCount(), 1);
  assert.equal(panel.closed.mock.callCount(), 0);
});

test("open panel shows the unconfirmed notice at eight seconds without retrying", async t => {
  const panel = setup(t);
  panel.startSave();
  panel.clock.tick(7999);
  assert.equal(panel.status.textContent, message("common.savingAndChecking"));
  panel.clock.tick(1);
  assert.equal(panel.status.textContent, message("presets.scoped.unconfirmed"));
  assert.equal(panel.action("save").disabled, true);
  assert.equal(panel.save.mock.callCount(), 1);

  panel.confirmation.resolve(acknowledged);
  await afterMicrotasks();
  assert.equal(panel.status.textContent, message("common.savedAndVerified"));
  assert.equal(panel.save.mock.callCount(), 1);
});
