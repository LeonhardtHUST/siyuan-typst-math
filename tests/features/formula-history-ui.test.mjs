import assert from "node:assert/strict";
import test from "node:test";
import { parseHistoryDocument } from "../../src/features/formula-history/codec.ts";
import { defaultHistoryLimits } from "../../src/features/formula-history/types.ts";
import {
  createFormulaHistoryPanel,
  createHistoryBrowser,
} from "../../src/features/formula-history/ui.ts";

class FakeElement {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.attributes = new Map();
    this.listeners = [];
    this.children = [];
    this.textContent = "";
    this.hidden = false;
    this.disabled = false;
    this.parentNode = null;
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  append(...nodes) {
    for (const node of nodes) { node.parentNode = this; this.children.push(node); }
    this.textContent = this.children.map((child) => child.textContent ?? "").join("");
  }
  addEventListener(type, listener) { this.listeners.push({ type, listener }); }
  fire(type, event = {}) { for (const entry of this.listeners) if (entry.type === type) entry.listener({ target: this, ...event }); }
  replaceChildren(...nodes) {
    this.children = [];
    this.textContent = "";
    this.append(...nodes);
  }
  removeChild(node) {
    this.children = this.children.filter((child) => child !== node);
    node.parentNode = null;
  }
}

const fakeDocument = () => ({ createElement: (tag) => new FakeElement(tag) });

const findBy = (root, predicate) => {
  const out = [];
  const visit = (node) => {
    if (node === null || typeof node !== "object") return;
    if (predicate(node)) out.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  visit(root);
  return out;
};

const checkpoint = (id, overrides = {}) => ({
  id,
  capturedAt: Date.UTC(2026, 11, 8, 12, 0, id.charCodeAt(0)) / 1,
  docId: "doc-1",
  blockId: "block-1",
  display: "block",
  slot: null,
  source: `\\t{source-${id}}`,
  mode: "typst",
  context: { title: "Doc", headingPath: "Chapter", before: "before", after: "after", blockText: "x" },
  ...overrides,
});

const documentOf = (checkpoints) => ({
  version: 1,
  docId: "doc-1",
  policy: { maxPerFormula: 50, maxAgeDays: 14, maxDocumentBytes: 768 * 1024, maxTotalBytes: 16 * 1024 * 1024, maxDocuments: 100 },
  checkpoints,
});

test("formula panel lists newest checkpoints and restores only after confirmation", async () => {
  const documentRef = fakeDocument();
  const calls = [];
  const port = {
    index: async () => ({ ok: false, reason: "unused" }),
    document: async (docId) => {
      calls.push(["document", docId]);
      return { ok: true, value: documentOf([checkpoint("old", { capturedAt: 1_000 }), checkpoint("new", { capturedAt: 2_000 })]) };
    },
    restore: async (cp) => { calls.push(["restore", cp.id]); return { ok: true, previousSource: "\\t{old}" }; },
    clearAll: async () => ({ ok: true }),
    stats: async () => ({ ok: true, value: { documents: 1, checkpoints: 2, compressedBytes: 10 } }),
    copy: async (text) => { calls.push(["copy", text]); return true; },
  };
  let closed = 0;
  const panel = createFormulaHistoryPanel(documentRef, {
    port,
    filter: { docId: "doc-1", blockId: "block-1", display: "block", slot: null },
    onClose: () => { closed += 1; },
  });
  await panel.refresh();
  assert.deepEqual(calls[0], ["document", "doc-1"]);
  const rows = findBy(panel.element, (node) => node.getAttribute?.("data-history-checkpoint") !== null);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].getAttribute("data-history-checkpoint"), "new", "newest first");
  assert.match(findBy(rows[0], (node) => node.getAttribute?.("data-history-source") === "1")[0].textContent, /source-new/);

  const copy = findBy(rows[0], (node) => node.getAttribute?.("data-history-copy") === "new")[0];
  copy.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls[1], ["copy", "\\t{source-new}"]);

  const status = findBy(panel.element, (node) => node.getAttribute?.("data-history-status") === "panel")[0];
  const restore = findBy(rows[0], (node) => node.getAttribute?.("data-history-restore") === "new")[0];
  restore.fire("click");
  const yes = findBy(panel.element, (node) => node.getAttribute?.("data-history-confirm-yes") === "new")[0];
  assert.ok(yes, "restore requires a second confirmation");
  const confirmBox = findBy(rows[0], (node) => node.getAttribute?.("data-history-confirm") === "new")[0];
  assert.equal(confirmBox.getAttribute("style").includes("display:block"), true);
  yes.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls[2], ["restore", "new"]);
  assert.match(status.textContent, /已恢复/);

  const close = findBy(panel.element, (node) => node.getAttribute?.("data-history-close") === "1")[0];
  close.fire("click");
  assert.equal(closed, 1);
  panel.dispose();
});

test("formula panel reports read/restore failures and empty state without throwing", async () => {
  const documentRef = fakeDocument();
  const failing = createFormulaHistoryPanel(documentRef, {
    port: {
      index: async () => ({ ok: false, reason: "x" }),
      document: async () => ({ ok: false, reason: "shard-corrupt" }),
      restore: async () => ({ ok: false, reason: "slot-count-changed" }),
      clearAll: async () => ({ ok: true }),
      stats: async () => ({ ok: true, value: { documents: 0, checkpoints: 0, compressedBytes: 0 } }),
    },
    filter: { docId: "doc-1", blockId: "block-1", display: "block", slot: null },
  });
  await failing.refresh();
  assert.match(findBy(failing.element, (node) => node.getAttribute?.("data-history-error") === "1")[0].textContent, /shard-corrupt/);
  failing.dispose();

  const empty = createFormulaHistoryPanel(fakeDocument(), {
    port: {
      index: async () => ({ ok: true, value: { documents: [], totalBytes: 0, version: 1, policy: {}, updatedAt: 0 } }),
      document: async () => ({ ok: true, value: documentOf([checkpoint("other", { blockId: "different" })]) }),
      restore: async () => ({ ok: false, reason: "x" }),
      clearAll: async () => ({ ok: true }),
      stats: async () => ({ ok: true, value: { documents: 0, checkpoints: 0, compressedBytes: 0 } }),
    },
    filter: { docId: "doc-1", blockId: "block-1", display: "block", slot: null },
  });
  await empty.refresh();
  assert.ok(findBy(empty.element, (node) => node.getAttribute?.("data-history-empty") === "1")[0], "other formulas are filtered out");
  empty.dispose();
});

test("browser walks document → formula → checkpoints, shows usage and confirms clearing", async () => {
  const documentRef = fakeDocument();
  const calls = [];
  let cleared = 0;
  const docA = { docId: "doc-a", title: "Alpha", checkpointCount: 2, compressedBytes: 2048, updatedAt: 10 };
  const docB = { docId: "doc-b", title: "Beta", checkpointCount: 1, compressedBytes: 1024, updatedAt: 20 };
  const port = {
    index: async () => ({ ok: true, value: { version: 1, policy: {}, documents: [docA, docB], totalBytes: 3072, updatedAt: 20 } }),
    document: async (docId) => ({
      ok: true,
      value: documentOf([
        checkpoint("a1", { docId, blockId: "b1", capturedAt: 1_000 }),
        checkpoint("a2", { docId, blockId: "b1", capturedAt: 2_000 }),
        checkpoint("a3", { docId, blockId: "b2", capturedAt: 3_000 }),
      ]),
    }),
    restore: async () => ({ ok: true }),
    clearAll: async () => { cleared += 1; return { ok: true }; },
    stats: async () => ({ ok: true, value: { documents: 2, checkpoints: 3, compressedBytes: 3072 } }),
    copy: async () => true,
  };
  let closed = 0;
  const browser = createHistoryBrowser(documentRef, { port, onClose: () => { closed += 1; } });
  await browser.refresh();
  assert.match(findBy(browser.element, (node) => node.getAttribute?.("data-history-usage") === "1")[0].textContent, /2 个文档/);
  const docs = findBy(browser.element, (node) => node.getAttribute?.("data-history-document") !== null);
  assert.deepEqual(docs.map((node) => node.getAttribute("data-history-document")), ["doc-b", "doc-a"], "most recently updated first");

  docs[1].fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const formulas = findBy(browser.element, (node) => node.getAttribute?.("data-history-formula") !== null);
  assert.equal(formulas.length, 2, "grouped by formula key");
  formulas[0].fire("click");
  const rows = findBy(browser.element, (node) => node.getAttribute?.("data-history-checkpoint") !== null);
  assert.ok(rows.length >= 1);
  const [restore] = findBy(rows[0], node => node.getAttribute("data-history-restore") !== null);
  assert.equal(restore.parentNode.parentNode, rows[0], "settings retain a separate action row");
  assert.equal(findBy(rows[0], node => node.getAttribute("data-history-apply") !== null).length, 0);

  const backFormula = findBy(browser.element, (node) => node.getAttribute?.("data-history-back-formula") === "1")[0];
  backFormula.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(findBy(browser.element, (node) => node.getAttribute?.("data-history-formula") !== null).length >= 1);

  const back = findBy(browser.element, (node) => node.getAttribute?.("data-history-back") === "1")[0];
  back.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));

  const clear = findBy(browser.element, (node) => node.getAttribute?.("data-history-clear") === "ask")[0];
  clear.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(cleared, 0, "first click only asks for confirmation");
  const confirm = findBy(browser.element, (node) => node.getAttribute?.("data-history-clear") === "confirm")[0];
  confirm.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(cleared, 1);

  const close = findBy(browser.element, (node) => node.getAttribute?.("data-history-close") === "1")[0];
  close.fire("click");
  assert.equal(closed, 1);
  browser.dispose();
});

test("browser reports index failures and unavailable usage without throwing", async () => {
  const browser = createHistoryBrowser(fakeDocument(), {
    port: {
      index: async () => ({ ok: false, reason: "index-corrupt" }),
      document: async () => ({ ok: false, reason: "x" }),
      restore: async () => ({ ok: false, reason: "x" }),
      clearAll: async () => ({ ok: false, reason: "remove-failed" }),
      stats: async () => ({ ok: false, reason: "io-error" }),
    },
  });
  await browser.refresh();
  assert.match(findBy(browser.element, (node) => node.getAttribute?.("data-history-error") === "1")[0].textContent, /index-corrupt/);
  assert.match(findBy(browser.element, (node) => node.getAttribute?.("data-history-usage") === "1")[0].textContent, /占用统计不可用/);
  browser.dispose();
});

test("only the fill button applies a checkpoint to the editor, never the document", async () => {
  const documentRef = fakeDocument();
  const applied = [];
  const restored = [];
  const copied = [];
  const original = `g_T (u) :=& "L'Hopital"`;
  const legacy = parseHistoryDocument(documentOf([checkpoint("new", {
    capturedAt: 2_000, source: "g_T (u) :=&amp; &quot;L&apos;Hopital&quot;",
  })]), defaultHistoryLimits);
  assert.ok(legacy.ok);
  const port = {
    index: async () => ({ ok: false, reason: "unused" }),
    document: async () => ({ ok: true, value: legacy.document }),
    restore: async (cp) => { restored.push(cp.id); return { ok: true }; },
    clearAll: async () => ({ ok: true }),
    stats: async () => ({ ok: true, value: { documents: 1, checkpoints: 1, compressedBytes: 10 } }),
    copy: async source => { copied.push(source); return true; },
  };
  const panel = createFormulaHistoryPanel(documentRef, {
    port,
    filter: { docId: "doc-1", blockId: "block-1", display: "block", slot: null },
    onApply: (cp) => applied.push(cp.source),
  });
  await panel.refresh();
  const row = findBy(panel.element, (node) => node.getAttribute?.("data-history-checkpoint") === "new")[0];
  assert.ok(row, "checkpoint row");
  assert.equal(findBy(row, (node) => node.getAttribute?.("data-history-restore") === "new").length, 0, "apply mode must not expose document restore");
  assert.equal(row.getAttribute("tabindex"), null);
  assert.equal(row.getAttribute("role"), null);
  row.fire("click");
  row.fire("keydown", { key: "Enter" });
  row.fire("keydown", { key: " " });
  const [copy, apply] = findBy(row, node => node.tagName === "BUTTON");
  const [time, source, context, status] = row.children;
  assert.match(time.children[0].textContent, /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/);
  assert.match(time.getAttribute("style"), /flex-wrap:wrap/);
  const actions = time.children.at(-1);
  assert.deepEqual(actions.children, [copy, apply]);
  assert.match(actions.getAttribute("style"), /margin-left:auto/);
  assert.doesNotMatch(copy.getAttribute("style"), /min-height:/, "allow touch target minimum from popup CSS");
  assert.equal(source.textContent, original);
  assert.equal(source.getAttribute("data-history-source"), "1");
  assert.equal(context.getAttribute("data-history-context"), "1");
  assert.equal(status.getAttribute("role"), "status");
  assert.equal(status.textContent, "");
  assert.equal(copy.textContent, "复制");
  assert.equal(apply.textContent, "填入");
  copy.fire("click");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(status.textContent, "已复制");
  assert.deepEqual(copied, [original]);
  assert.deepEqual(applied, []);
  apply.fire("click");
  assert.deepEqual(applied, [original]);
  assert.deepEqual(restored, [], "native apply must not call the document writer");
});

test("inline preview must be verified before confirmation, and readback errors warn about possible writes", async () => {
  const calls = [];
  let verified = false;
  const filter = { docId: "doc-1", blockId: "block-1", display: "inline", slot: 0 };
  const cp = checkpoint("i", { ...filter, source: "A", context: { ...checkpoint("i").context, inlineSiblings: "[]" } });
  const panel = createFormulaHistoryPanel(fakeDocument(), {
    filter,
    port: {
      document: async () => ({ ok: true, value: documentOf([cp]) }),
      inspectInline: async () => verified
        ? { ok: true, before: "text $B$", previousSource: "B", count: 1 }
        : { ok: false, reason: "slot-unverified" },
      restore: async (target, before) => {
        calls.push([target.id, before]);
        return { ok: false, reason: "readback-mismatch" };
      },
    },
  });
  await panel.refresh();
  const find = (attr, value = "i") => findBy(panel.element, node => node.getAttribute?.("data-history-" + attr) === value)[0];
  const status = find("status", "panel");
  find("restore").fire("click");
  await new Promise(resolve => setImmediate(resolve));
  assert.match(status.textContent, /复制/);
  assert.equal(find("confirm").hidden, true);
  assert.equal(find("restore").hidden, true);
  find("confirm-yes").fire("click");
  assert.deepEqual(calls, []);
  verified = true;
  await panel.refresh();
  find("restore").fire("click");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(find("confirm").hidden, false);
  assert.equal(findBy(find("confirm"), node => node.tagName === "PRE")[0].textContent, "− B\n+ A");
  find("confirm-yes").fire("click");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [["i", "text $B$"]]);
  assert.match(find("status", "panel").textContent, /写入可能已经生效/);
  panel.dispose();
});

test("legacy inline checkpoints offer copy alone in the browser and native editor", async () => {
  for (const applyMode of [false, true]) {
    const calls = [];
    const filter = { docId: "doc-1", blockId: "block-1", display: "inline", slot: 0 };
    const panel = createFormulaHistoryPanel(fakeDocument(), {
      filter,
      onApply: applyMode ? () => calls.push("apply") : undefined,
      port: {
        document: async () => ({ ok: true, value: documentOf([checkpoint("i", { ...filter, source: "legacy" })]) }),
        copy: async source => { calls.push(source); return true; },
        inspectInline: async () => { calls.push("inspect"); return { ok: false }; },
      },
    });
    await panel.refresh();
    const find = attr => findBy(panel.element, node => node.getAttribute?.("data-history-" + attr) === "i")[0];
    assert.equal(find("restore"), undefined);
    assert.equal(find("confirm-yes"), undefined);
    find("checkpoint").fire("click");
    find("copy").fire("click");
    assert.deepEqual(calls, ["legacy"]);
    assert.equal(find("apply"), undefined);
    panel.dispose();
  }
});

test("context fades away from a non-text divider and keeps the words nearest the formula", async () => {
  const before = "开头".repeat(40) + "前文";
  const after = "后文" + "结尾".repeat(40);
  for (const [left, right] of [[before, after], [before, ""], ["", after], ["", ""]]) {
    const cp = checkpoint("ctx", { context: { before: left, after: right, headingPath: "Heading" } });
    const panel = createFormulaHistoryPanel(fakeDocument(), {
      filter: cp,
      onApply: () => {},
      port: { document: async () => ({ ok: true, value: documentOf([cp]) }) },
    });
    await panel.refresh();
    const [context] = findBy(panel.element, node => node.getAttribute("data-history-context") === "1");
    assert.doesNotMatch(context.textContent, /Heading|…|·|\|/);
    const [divider] = findBy(context, node => node.getAttribute("data-history-divider") === "1");
    if (left || right) {
      assert.equal(divider.textContent, "");
      assert.equal(divider.getAttribute("aria-hidden"), "true");
      assert.equal(context.children.indexOf(divider), left ? 1 : 0);
      assert.equal(context.textContent, left + right);
      if (left) assert.match(context.children[0].getAttribute("style"), /justify-content:flex-end.*mask-image:linear-gradient\(to right/);
      if (right) assert.match(context.children.at(-1).getAttribute("style"), /justify-content:flex-start.*mask-image:linear-gradient\(to left/);
    } else {
      assert.equal(divider, undefined);
      assert.match(context.textContent, /无上下文/);
    }
    panel.dispose();
  }
});
