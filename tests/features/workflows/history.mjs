import { parseHistoryDocument } from "../../../src/features/formula-history/codec.ts";
import { createFormulaSessions, sessionKey } from "../../../src/features/formula-history/session.ts";
import { defaultHistoryLimits } from "../../../src/features/formula-history/types.ts";
import { createFormulaHistoryPanel, createHistoryBrowser } from "../../../src/features/formula-history/ui.ts";
import { createFormulaEditorModel } from "../../../src/features/formula-editor/editor.ts";
import { createFormulaEditorDialog } from "../../../src/features/formula-editor/dialog.ts";
import { check, key, tick } from "./events.mjs";

const filter = { docId: "doc-1", blockId: "block-1", display: "block", slot: null };
const checkpoint = (id, data = {}) => ({
  id, ...filter, capturedAt: 1000, source: "x", mode: "typst",
  context: { title: "Doc", headingPath: "Heading", before: "前文", after: "后文", blockText: "x" },
  ...data,
});
const shard = checkpoints => ({
  version: 1, docId: filter.docId, checkpoints,
  policy: { maxPerFormula: 50, maxAgeDays: 14, maxDocumentBytes: 768 * 1024, maxTotalBytes: 16 * 1024 * 1024, maxDocuments: 100 },
});
const ok = value => ({ ok: true, value });
const fail = reason => ({ ok: false, reason });
const find = (name, parent = document) => parent.querySelector("[data-history-" + name + "]");
const click = async name => { find(name).click(); await tick(); };

export async function historyDraft() {
  const limits = {undoSteps:100, undoMergeMs:600, undoMemoryMiB:1};
  const sessions = createFormulaSessions(limits);
  const id = sessionKey(checkpoint("open"));
  const inline = {...filter, display:"inline", slot:0};
  check(!sessionKey(checkpoint("unknown", inline)) &&
    sessionKey({...inline,context:{inlineSiblings:"[]"}}) !== id, "unsafe formula identity");
  const editor = document.createElement("textarea");
  document.body.append(editor);
  editor.value = "a";
  const append = text => {
    editor.dispatchEvent(new InputEvent("beforeinput", {inputType:"insertText"}));
    editor.value += text;
    editor.dispatchEvent(new InputEvent("input", {inputType:"insertText"}));
  };
  let session = sessions.mount(editor, id);
  append("b");
  append("c");
  check(session.read().states.length === 2, "group typing");
  session.dispose();
  session = sessions.mount(editor, id);
  check(key(editor, "z", {ctrlKey:true}) && editor.value === "a" && editor.selectionStart === 1, "reopen undo");
  check(key(editor, "y", {ctrlKey:true}) && editor.value === "abc", "reopen redo");
  session.fill("saved");
  key(editor, "z", {metaKey:true});
  check(editor.value === "abc", "undo checkpoint");
  session.dispose();
  editor.value = "a";
  session = sessions.mount(editor, id);
  check(session.read().current === 0 && editor.value === "a", "document undo must win on reopen");
  key(editor, "z", {metaKey:true,shiftKey:true});
  check(editor.value === "abc", "document replay preserves redo");
  editor.dispatchEvent(new CompositionEvent("compositionstart"));
  append("中");
  append("文");
  editor.dispatchEvent(new CompositionEvent("compositionend"));
  check(session.read().states.length === 3 && session.read().states[2].value === "abc中文", "IME replaces redo once");
  editor.dispatchEvent(new InputEvent("beforeinput", {cancelable:true,inputType:"historyUndo"}));
  check(editor.value === "abc", "menu undo");
  sessions.configure({...limits, undoSteps:1, undoMergeMs:0});
  append("d");
  append("e");
  key(editor, "z", {ctrlKey:true});
  check(key(editor, "z", {ctrlKey:true}) && editor.value === "abcd", "bounded undo at formula boundary");
  sessions.clear();
  check(session.read().states.length === 1 && editor.value === "abcd", "clear kept stale states");
  session.fill("x".repeat(600000));
  check(!session.read().states.length, "oversize snapshot retained");
  sessions.configure({...limits, undoSteps:0});
  check(!key(editor, "z", {ctrlKey:true}), "disabled sessions intercept native undo");
  session.dispose();
  editor.remove();
  const source = `g_T (u) :=& "L'Hopital"`;
  const legacy = parseHistoryDocument(shard([
    checkpoint("old"),
    checkpoint("new", { capturedAt: 2000, source: "g_T (u) :=&amp; &quot;L&apos;Hopital&quot;" }),
    checkpoint("other", { blockId: "other" }),
  ]), defaultHistoryLimits);
  check(legacy.ok, "legacy history decode");
  const edits = [], copies = [];
  let current, fill, ready;
  const model = createFormulaEditorModel({ id: "b1", source: "x + 1", dialect: "typst", display: "block" });
  const dialog = createFormulaEditorDialog(document, model, {
    onInput: value => edits.push(value), onSave: () => edits.push("save"),
    onCancel() {}, onCopy() {}, onComposition() {},
    onHistory(host, apply) {
      fill = apply;
      current = createFormulaHistoryPanel(document, {
        filter, onApply: cp => apply(cp.source),
        port: {
          document: async id => id === filter.docId ? ok(legacy.document) : fail("wrong document"),
          restore: async () => edits.push("restore"),
          copy: async text => { copies.push(text); return true; },
        },
      });
      host.append(current.element);
      ready = current.refresh();
    },
  });
  dialog.update(model);
  const toggle = dialog.element.querySelector("[data-typst-history-toggle]");
  const box = dialog.element.querySelector("textarea");
  check(document.activeElement === box, "editor focus");
  for (const close of [true, false]) {
    toggle.click();
    await ready;
    const row = find("checkpoint");
    check(toggle.textContent.includes("关闭历史") && row.dataset.historyCheckpoint === "new" &&
      document.querySelectorAll("[data-history-checkpoint]").length === 2, "filtered history order");
    if (close) {
      toggle.click();
      current.dispose();
      check(!row.isConnected && toggle.textContent.includes("历史记录"), "history toggle cleanup");
      continue;
    }
    const [time, code, context, status] = row.children;
    const [copy, apply] = row.querySelectorAll("button");
    check(!find("restore", row) && !row.role && !row.hasAttribute("tabindex"), "row must not restore");
    check(time.style.flexWrap === "wrap" && /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(time.textContent) &&
      time.lastElementChild.contains(apply) && time.lastElementChild.style.marginLeft === "auto", "history actions");
    check(code.textContent === source && context.textContent === "前文后文" &&
      status.role === "status" && copy.textContent === "复制" && !copy.style.minHeight && apply.textContent === "填入", "history content");
    row.click();
    key(row, "Enter");
    key(row, " ");
    copy.click();
    await tick();
    check(copies.join() === source && status.textContent === "已复制" && !edits.length, "copy changed draft");
    apply.click();
    fill("stale");
    check(box.value === source && edits.join() === source, "apply must only change the draft once");
    key(box, "z", { ctrlKey: true });
    check(box.value === "x + 1", "draft undo");
    current.dispose();
  }
  dialog.destroy();
  check(!dialog.element.isConnected, "dialog cleanup");

  const states = Array.from({ length: 500 }, (_, i) => ({ value: "x+" + i }));
  states[499].origin = "checkpoint";
  states[498].origin = "document";
  let cursor = 498, notify;
  const timeline = createFormulaHistoryPanel(document, {
    filter, port: { document: async () => ok(legacy.document) },
    session: {
      read: () => ({ states, current: cursor }),
      subscribe: refresh => { notify = refresh; return () => { notify = null; }; },
      jump(index) { cursor = index; notify(); },
    },
  });
  const root = timeline.element;
  const active = () => root.querySelector('[aria-current="step"]');
  await timeline.refresh();
  check(root.querySelectorAll("[data-history-state]").length === 6 && active().textContent.includes("文档版本") &&
    find("checkpoint", root), "session and saved histories");
  find("redo", root).click();
  check(cursor === 499 && active().textContent.includes("已填入"), "redo session checkpoint");
  find("older", root).click();
  find("undo", root).click();
  check(cursor === 493 && active().textContent.includes("x+493"), "page through session states");
  const stale = find("undo", root);
  timeline.dispose();
  stale.click();
  check(!notify && cursor === 493, "dispose live session");

}

export async function historyBrowser() {
  const writes = [];
  const documents = ["doc-1", "doc-2"].map((docId, updatedAt) => ({
    docId, updatedAt, title: docId, checkpointCount: 3, compressedBytes: 1024,
  }));
  let broken = false;
  const port = {
    index: async () => broken ? fail("index-corrupt") : ok({ version: 1, documents, totalBytes: 2048 }),
    document: async () => broken ? fail("shard-corrupt") : ok(shard([
      checkpoint("old"), checkpoint("new", { capturedAt: 2000 }), checkpoint("other", { blockId: "other" }),
    ])),
    stats: async () => broken ? fail("io") : ok({ documents: 2, checkpoints: 6, compressedBytes: 2048 }),
    clearAll: async () => { writes.push("clear"); return ok(); },
    restore: async cp => { writes.push(cp.id); return ok(); },
  };
  const browser = createHistoryBrowser(document, { port, onClose: () => writes.push("close") });
  document.body.append(browser.element);
  await browser.refresh();
  const docs = document.querySelectorAll("[data-history-document]");
  check(find("usage").textContent.includes("2 个文档") && docs[0].dataset.historyDocument === "doc-2", "usage/order");
  docs[1].click();
  await tick();
  check(document.querySelectorAll("[data-history-formula]").length === 2, "formula grouping");
  await click("formula");
  check(!find("apply") && find("restore").parentNode.parentNode === find("checkpoint"), "restore action");
  await click("back-formula");
  check(find("formula"), "back to formulas");
  await click("back");
  await click('clear="ask"');
  check(!writes.length, "cleared without confirmation");
  await click('clear="confirm"');
  await click("close");
  check(writes.join() === "clear,close", "history browser commands");
  broken = true;
  await browser.refresh();
  check(find("error").textContent.includes("index-corrupt") && find("usage").textContent.includes("占用统计不可用"), "index failure");
  browser.dispose();
  const panel = createFormulaHistoryPanel(document, { filter, port });
  document.body.replaceChildren(panel.element);
  await panel.refresh();
  check(find("error").textContent.includes("shard-corrupt"), "shard failure");
  broken = false;
  await panel.refresh();
  await click("restore");
  check(writes.length === 2 && !find("confirm").hidden, "unconfirmed restore");
  check(document.activeElement === find("confirm-no") && key(document.activeElement, "Escape") &&
    find("confirm").hidden && document.activeElement === find("restore"), "cancel and return to restore");
  await click("restore");
  const status = find('status="panel"');
  await click("confirm-yes");
  check(writes.at(-1) === "new" && status.textContent.includes("已恢复") &&
    !status.isConnected && find("checkpoint"), "restore and refresh");
  for (const before of ["开头".repeat(40) + "前文", ""]) {
    for (const after of ["后文" + "结尾".repeat(40), ""]) {
      port.document = async () => ok(shard([checkpoint("ctx", { context: { before, after, headingPath: "Heading" } })]));
      await panel.refresh();
      const context = find("context");
      const divider = find("divider");
      if (before || after) {
        check(context.textContent === before + after && divider.ariaHidden === "true" &&
          divider === context.children[before ? 1 : 0], "non-text divider");
        if (before) check(context.firstChild.style.justifyContent === "flex-end" &&
          context.firstChild.style.maskImage.includes("to right"), "before fade");
        if (after) check(context.lastChild.style.justifyContent === "flex-start" &&
          context.lastChild.style.maskImage.includes("to left"), "after fade");
      } else check(!divider && context.textContent.includes("无上下文"), "missing context");
    }
  }
  port.document = async () => ok(shard([]));
  await panel.refresh();
  check(find("empty"), "missing empty history");
  panel.dispose();
}

export async function inlineRecovery() {
  const inline = { ...filter, display: "inline", slot: 0 };
  const cp = checkpoint("inline", inline);
  const writes = [];
  let verified = false;
  const port = {
    document: async () => ok(shard([cp])),
    inspectInline: async () => verified ? { ok: true, before: "text $B$", previousSource: "B", count: 1 } : fail("slot-unverified"),
    restore: async (_, before) => { writes.push(before); return fail("readback-mismatch"); },
    copy: async text => { writes.push(text); return true; },
  };
  for (const onApply of [undefined, () => writes.push("apply")]) {
    const panel = createFormulaHistoryPanel(document, { filter: inline, port, onApply });
    document.body.replaceChildren(panel.element);
    await panel.refresh();
    check(!find("apply") && !find("restore") && !find("confirm-yes"), "legacy inline must be copy only");
    await click("checkpoint");
    await click("copy");
    check(writes.join() === "x", "legacy copy");
    writes.length = 0;
    panel.dispose();
  }
  cp.context.inlineSiblings = "[]";
  const panel = createFormulaHistoryPanel(document, { filter: inline, port });
  document.body.replaceChildren(panel.element);
  await panel.refresh();
  await click("restore");
  await click("confirm-yes");
  check(find("confirm").hidden && find("restore").hidden && !writes.length &&
    find('status="panel"').textContent.includes("复制"), "unverified inline write");
  verified = true;
  await panel.refresh();
  await click("restore");
  check(!find("confirm").hidden && find("confirm").querySelector("pre").textContent === "− B\n+ x", "inline preview");
  await click("confirm-yes");
  check(writes.join() === "text $B$" && find('status="panel"').textContent.includes("写入可能已经生效"), "ambiguous write warning");
  panel.dispose();
}
