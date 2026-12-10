import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { openDocumentExportDialog } from "../../../src/features/formula-export/document-export-dialog.ts";

class FakeElement extends EventTarget {
  attrs = new Map();
  children = [];
  parent = null;
  dataset = {};

  setAttribute(name, value) { this.attrs.set(name, value); }

  append(...nodes) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }

  remove() {
    const parent = this.parent;
    if (!parent) return;
    parent.children.splice(parent.children.indexOf(this), 1);
    this.parent = null;
  }

  showModal() { this.open = true; }
}

const artifact = {
  format: "portable", filename: "synthetic.html", blob: new Blob(["synthetic"]),
  report: { formulas: 1, exportedFormulas: 1, failedFormulas: 0,
    cachedOrRepeated: 0, rendered: 1, uniqueSvgFiles: 1, failures: [] },
};

function fixture(t, browserPrint=false, downloadPdf) {
  const body = new FakeElement();
  const nodes = [];
  const lifecycle = [];
  const downloadAttempts = [];
  t.mock.method(URL, "createObjectURL", () => {
    downloadAttempts.push("object URL");
    return "blob:synthetic";
  });
  const document = {
    body,
    defaultView: { setTimeout: () => downloadAttempts.push("URL cleanup timer") },
    createElement(tag) {
      if (tag === "a") {
        downloadAttempts.push("anchor");
        throw new Error("unexpected download anchor");
      }
      const node = new FakeElement();
      nodes.push(node);
      return node;
    },
  };
  const pending = Promise.withResolvers();
  let progress;
  openDocumentExportDialog({
    document, title: "Synthetic document", format: "portable", browserPrint, downloadPdf,
    run: (update) => { progress = update; return pending.promise; },
    cancel: () => lifecycle.push("cancel"),
    closed: () => lifecycle.push("closed"),
  });
  const byAttr = (name) => nodes.find((node) => node.attrs.has(name));
  return {
    body, panel: byAttr("data-typst-document-export"), status: byAttr("data-export-status"),
    download: byAttr("data-export-download"), print: byAttr("data-export-print"), cancelButton: byAttr("data-export-cancel"),
    pending, progress, lifecycle, downloadAttempts,
  };
}

test("delivered dialog close during export dismisses once and ignores late progress and artifact", async (t) => {
  const { body, panel, status, download, cancelButton, pending, progress, lifecycle, downloadAttempts } = fixture(t);
  assert.equal(panel.parent, body);
  assert.equal(download.disabled, true);

  // Only model the inputs to the listener; the fake does not implement native close timing.
  panel.open = false;
  progress({ stage: "compile", completed: 1, total: 2 });
  assert.equal(status.dataset.stage, "compile");
  assert.deepEqual(lifecycle, []);
  const previousText = status.textContent;

  panel.dispatchEvent(new Event("close"));
  assert.deepEqual(lifecycle, ["cancel", "closed"]);
  assert.equal(panel.parent, null);
  assert.deepEqual(body.children, []);

  progress({ stage: "assemble" });
  pending.resolve(artifact);
  await pending.promise;
  assert.equal(status.dataset.stage, "compile");
  assert.equal(status.textContent, previousText);
  assert.equal(download.disabled, true);
  download.dispatchEvent(new Event("click"));

  panel.dispatchEvent(new Event("close"));
  const cancel = new Event("cancel", { cancelable: true });
  panel.dispatchEvent(cancel);
  assert.ok(cancel.defaultPrevented);
  cancelButton.dispatchEvent(new Event("click"));
  assert.deepEqual(lifecycle, ["cancel", "closed"]);
  assert.deepEqual(body.children, []);
  assert.deepEqual(downloadAttempts, []);
});

test("a held ready download button cannot hand off after delivered dialog close", async (t) => {
  const { body, panel, status, download, pending, lifecycle, downloadAttempts } = fixture(t);
  pending.resolve(artifact);
  await pending.promise;
  assert.equal(panel.parent, body);
  assert.equal(status.dataset.stage, "ready");
  assert.equal(download.disabled, false);

  panel.open = false;
  panel.dispatchEvent(new Event("close"));
  download.dispatchEvent(new Event("click"));
  assert.deepEqual(downloadAttempts, []);
  assert.deepEqual(lifecycle, ["cancel", "closed"]);
  assert.equal(panel.parent, null);
  assert.deepEqual(body.children, []);
});

test("Web PDF preparation refuses an unbranded result without downloading or requesting print", async t => {
  const { panel, status, download, print, pending, lifecycle, downloadAttempts } = fixture(t,true);
  assert.equal(download,undefined);
  assert.ok(panel.attrs.has("data-typst-browser-print"));
  assert.equal(print.disabled,true);
  pending.resolve(artifact);
  await nextTurn();
  assert.equal(status.dataset.stage,"error");
  assert.match(status.textContent,/便携 HTML/);
  assert.equal(print.disabled,true);
  print.dispatchEvent(new Event("click"));
  assert.deepEqual(downloadAttempts,[]);
  panel.dispatchEvent(new Event("close"));
  assert.deepEqual(lifecycle,["cancel","closed"]);
});

const pdf={...artifact, filename:'synthetic.pdf', blob:new Blob(['%PDF-test'],{type:'application/pdf'})};

test('direct PDF uses a separate stage, and synthetic clicks cannot download generated bytes',async t=>{
  const layout=Promise.withResolvers();
  const {panel,status,download,pending,downloadAttempts}=fixture(t,false,()=>layout.promise);
  assert.ok(panel.attrs.has('data-typst-note-pdf-download'));
  pending.resolve(artifact);
  await nextTurn();
  assert.equal(status.dataset.stage,'layout');
  assert.equal(download.disabled,true);
  layout.resolve(pdf);
  await nextTurn();
  assert.equal(status.dataset.stage,'ready');
  assert.equal(download.disabled,false);
  download.dispatchEvent(new Event('click'));
  assert.deepEqual(downloadAttempts,[]);
});

test('direct PDF cancellation aborts a noncooperative layout and ignores late bytes',async t=>{
  const layout=Promise.withResolvers();
  let signal;
  const {panel,status,download,pending,downloadAttempts,lifecycle}=fixture(t,false,(_artifact,scope)=>{signal=scope;return layout.promise;});
  pending.resolve(artifact);
  await nextTurn();
  assert.equal(signal.aborted,false);
  panel.dispatchEvent(new Event('cancel',{cancelable:true}));
  assert.equal(signal.aborted,true);
  layout.resolve(pdf);
  await nextTurn();
  assert.equal(status.dataset.stage,'layout');
  assert.equal(download.disabled,true);
  assert.deepEqual(downloadAttempts,[]);
  assert.deepEqual(lifecycle,['cancel','closed']);
});
