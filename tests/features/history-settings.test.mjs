import assert from "node:assert/strict";
import test from "node:test";
import {
  buildHistorySettingsItems,
  createHistorySettingsStore,
  defaultHistorySettings,
  historyAgeOptions,
  historyCheckpointOptions,
  historyDocumentBytesOptions,
  historyIntervalOptions,
  historyTotalBytesOptions,
  parseHistorySettings,
  retentionPolicyFromSettings,
} from "../../src/features/settings/history-settings.ts";

const createFakeDocument = () => ({
  createElement(tag) {
    const element = {
      tagName: String(tag).toUpperCase(),
      attributes: new Map(),
      listeners: [],
      children: [],
      textContent: "",
      value: "",
      checked: false,
      parentNode: null,
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      removeAttribute(name) { this.attributes.delete(name); },
      append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
      addEventListener(type, listener) { this.listeners.push({ type, listener }); },
      fire(type, event = {}) { for (const entry of this.listeners) if (entry.type === type) entry.listener(event); },
    };
    return element;
  },
});

const findByMarker = (items, marker) => {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.getAttribute?.("data-history-setting") === marker) found.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  for (const item of items) visit(item.element);
  return found[0];
};

const statusesOf = (items, index) => {
  const out = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.getAttribute?.("data-history-settings-status") === "1") out.push(node.textContent);
    for (const child of node.children ?? []) visit(child);
  };
  visit(items[index].element);
  return out;
};

test("history defaults are conservative and bounded", () => {
  assert.deepEqual(defaultHistorySettings, {
    undoSteps: 100,
    undoMemoryMiB: 16,
    undoMergeMs: 600,
    enabled: true,
    intervalSec: 30,
    maxPerFormula: 50,
    maxAgeDays: 14,
    maxDocumentBytes: 720 * 1024,
    maxTotalBytes: 16 * 1024 * 1024,
  });
  assert.deepEqual(parseHistorySettings(undefined), defaultHistorySettings);
  assert.deepEqual(parseHistorySettings(null), defaultHistorySettings);
  assert.deepEqual(parseHistorySettings("x"), defaultHistorySettings);
});

test("history settings only accept offered options and never widen the hard caps", () => {
  const warnings = [];
  const parsed = parseHistorySettings({
    undoSteps: 501,
    undoMemoryMiB: 0,
    undoMergeMs: -1,
    enabled: "yes",
    intervalSec: 17,
    maxPerFormula: 1,
    maxAgeDays: 3650,
    maxDocumentBytes: 10 * 1024 * 1024,
    maxTotalBytes: 1024 * 1024,
    extra: true,
  }, (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
  assert.equal(parsed.enabled, true);
  assert.equal(parsed.undoSteps, 500);
  assert.equal(parsed.undoMemoryMiB, 1);
  assert.equal(parsed.undoMergeMs, 0);
  assert.ok(historyIntervalOptions.includes(parsed.intervalSec));
  assert.ok(historyCheckpointOptions.includes(parsed.maxPerFormula));
  assert.ok(historyAgeOptions.includes(parsed.maxAgeDays));
  assert.ok(historyDocumentBytesOptions.includes(parsed.maxDocumentBytes));
  assert.ok(historyTotalBytesOptions.includes(parsed.maxTotalBytes));
  assert.equal(parsed.maxDocumentBytes, 720 * 1024, "10 MiB request clamps to the largest offered shard budget");
  assert.equal(parsed.maxTotalBytes, 4 * 1024 * 1024, "1 MiB request clamps to the smallest offered total budget");
  assert.equal(Object.hasOwn(parsed, "extra"), false);
});

test("retention policy maps user settings without opening new dimensions", () => {
  const policy = retentionPolicyFromSettings({ ...defaultHistorySettings, maxPerFormula: 25, maxAgeDays: 7 });
  assert.equal(policy.maxPerFormula, 25);
  assert.equal(policy.maxAgeDays, 7);
  assert.equal(policy.maxDocumentBytes, defaultHistorySettings.maxDocumentBytes);
  assert.equal(policy.maxTotalBytes, defaultHistorySettings.maxTotalBytes);
  assert.equal(policy.maxDocuments, 100);
});

test("history store commits only after a successful write and queues concurrent updates", async () => {
  const writes = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const store = createHistorySettingsStore(defaultHistorySettings, async (patch) => {
    writes.push(patch);
    if (writes.length === 1) await gate;
  });
  const first = store.update({ intervalSec: 60 });
  const second = store.update({ maxPerFormula: 25 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(writes.length, 1);
  release();
  assert.equal((await first).ok, true);
  assert.equal((await second).ok, true);
  assert.deepEqual(writes[0], { history: { ...defaultHistorySettings, intervalSec: 60 } });
  assert.deepEqual(writes[1], { history: { ...defaultHistorySettings, intervalSec: 60, maxPerFormula: 25 } });
  assert.equal(store.get().maxPerFormula, 25);
});

test("history store keeps the confirmed value when writing fails", async () => {
  const store = createHistorySettingsStore(defaultHistorySettings, async () => {
    throw new Error("readback mismatch");
  });
  const result = await store.update({ enabled: false });
  assert.equal(result.ok, false);
  assert.equal(store.get().enabled, true);
});

test("history panel exposes session undo and checkpoints plus a browser/clear bridge and shows storage usage", async () => {
  const documentRef = createFakeDocument();
  const writes = [];
  let cleared = 0;
  const bridge = {
    openBrowser() { opened += 1; },
    async clearAll() { cleared += 1; return { ok: true }; },
    stats: () => ({ documents: 2, checkpoints: 7, compressedBytes: 4096, lastError: null }),
  };
  let opened = 0;
  const store = createHistorySettingsStore(defaultHistorySettings, async (patch) => { writes.push(patch); });
  const items = buildHistorySettingsItems(documentRef, store, bridge);
  assert.equal(items.length, 8);
  for (const item of items) {
    assert.equal(typeof item.title, "string");
    assert.equal(typeof item.description, "string");
    assert.ok(item.element);
  }

  const enabled = findByMarker(items, "enabled");
  const interval = findByMarker(items, "intervalSec");
  const perFormula = findByMarker(items, "maxPerFormula");
  const age = findByMarker(items, "maxAgeDays");
  const docs = findByMarker(items, "maxDocumentBytes");
  const total = findByMarker(items, "maxTotalBytes");
  assert.equal(enabled.checked, true);
  assert.equal(interval.value, "30");
  assert.equal(perFormula.value, "50");
  assert.equal(age.value, "14");
  assert.equal(docs.value, String(720 * 1024));
  assert.equal(total.value, String(16 * 1024 * 1024));

  const summary = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.getAttribute?.("data-history-summary") === "1") summary.push(node.textContent);
    for (const child of node.children ?? []) visit(child);
  };
  visit(items.at(-1).element);
  assert.match(summary.join(" "), /2 个文档/);
  assert.match(summary.join(" "), /7 条检查点/);
  assert.match(summary.join(" "), /4 KiB/);

  enabled.checked = false;
  enabled.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], { history: { ...defaultHistorySettings, enabled: false } });

  for (const [key, value] of [["undoSteps", 0], ["undoMemoryMiB", 64], ["undoMergeMs", 275]]) {
    const control = findByMarker(items, key);
    assert.equal(control.value, String(defaultHistorySettings[key]));
    control.value = String(value);
    control.fire("change");
  }
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(parseHistorySettings(writes.at(-1).history), {
    ...defaultHistorySettings, enabled: false, undoSteps: 0, undoMemoryMiB: 64, undoMergeMs: 275,
  });

  const open = findByMarker(items, "maxPerFormula");
  assert.ok(open);
  const buttons = [];
  const collect = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.getAttribute?.("data-history-browser") === "1" || node.getAttribute?.("data-history-clear") === "1") buttons.push(node);
    for (const child of node.children ?? []) collect(child);
  };
  collect(items.at(-1).element);
  assert.equal(buttons.length, 2);
  buttons[0].fire("click");
  buttons[1].fire("click");
  assert.equal(cleared, 0);
  buttons[1].fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(opened, 1);
  assert.equal(cleared, 1);
});

test("history panel shows a failed write in the item status", async () => {
  const documentRef = createFakeDocument();
  const store = createHistorySettingsStore(defaultHistorySettings, async () => {
    throw new Error("kernel refused");
  });
  const items = buildHistorySettingsItems(documentRef, store, {
    openBrowser() {}, async clearAll() { return { ok: true }; },
    stats: () => ({ documents: 0, checkpoints: 0, compressedBytes: 0 }),
  });
  const interval = findByMarker(items, "intervalSec");
  interval.value = "60";
  interval.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(interval.value, "30", "failed write restores the confirmed value");
  assert.ok(statusesOf(items, 1).some((text) => /kernel refused/.test(text)));
});

test("a stale failed write never rolls a history control back over a newer intent", async () => {
  const documentRef = createFakeDocument();
  let attempt = 0;
  const store = createHistorySettingsStore(defaultHistorySettings, async () => {
    attempt += 1;
    if (attempt === 1) throw new Error("kernel refused");
  });
  const items = buildHistorySettingsItems(documentRef, store, {
    openBrowser() {}, async clearAll() { return { ok: true }; },
    stats: () => ({ documents: 0, checkpoints: 0, compressedBytes: 0 }),
  });
  const interval = findByMarker(items, "intervalSec");
  assert.equal(interval.value, "30");
  interval.value = "60";
  interval.fire("change");
  interval.value = "60";
  interval.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(attempt, 2);
  assert.equal(store.get().intervalSec, 60, "the retry commits outside the failed attempt");
  assert.equal(interval.value, "60", "the stale failure must not restore 30 in the UI");
});

test("the history status stays saving until the shared status row drains", async () => {
  const documentRef = createFakeDocument();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let attempt = 0;
  const store = createHistorySettingsStore(defaultHistorySettings, async () => {
    attempt += 1;
    if (attempt === 2) await gate;
  });
  const items = buildHistorySettingsItems(documentRef, store, {
    openBrowser() {}, async clearAll() { return { ok: true }; },
    stats: () => ({ documents: 0, checkpoints: 0, compressedBytes: 0 }),
  });
  const perFormula = findByMarker(items, "maxPerFormula");
  const age = findByMarker(items, "maxAgeDays");
  perFormula.value = "25";
  perFormula.fire("change");
  age.value = "7";
  age.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(attempt, 2);
  assert.deepEqual(statusesOf(items, 2), ["保存中…"], "the first write landed but the second is still in flight");
  release();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(statusesOf(items, 2), ["已保存"]);
  assert.equal(store.get().maxPerFormula, 25);
  assert.equal(store.get().maxAgeDays, 7);
});

test("history items keep their save status below the controls", () => {
  const documentRef = createFakeDocument();
  const store = createHistorySettingsStore(defaultHistorySettings, async () => {});
  const items = buildHistorySettingsItems(documentRef, store, {
    openBrowser() {}, async clearAll() { return { ok: true }; },
    stats: () => ({ documents: 0, checkpoints: 0, compressedBytes: 0 }),
  });
  for (const item of items) {
    const children = item.element.children;
    assert.equal(children[children.length - 1].getAttribute("data-history-settings-status"), "1", `${item.title}: status must be the last child`);
  }
});
