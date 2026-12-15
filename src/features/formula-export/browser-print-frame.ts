/*
 * Independent, off-screen print frame adapted from JeffeyChou/siyuan-print-pdf v0.1.0.
 * Copyright (c) 2026 JeffeyChou — MIT, see public/licenses/siyuan-print-pdf/LICENSE.
 * Source: https://github.com/JeffeyChou/siyuan-print-pdf/blob/07e6203fd064ec0433e14dd70762b64d1fbfd987/src/index.ts#L581-L615
 * No exported scripts or theme CSS; only the serialized portable snapshot is admitted.
 */
import { createAbortScope, throwIfAborted } from "../../libs/abort-compat.ts";
import { browserPrintLayout, type BrowserPrintPage } from "./browser-print-layout.ts";
import { isSerializedPortableDocument, type PackagedDocument } from "./document-export-files.ts";
import { FormulaExportFailure, runWithExportSignal } from "./document-export-job.ts";

export type BrowserPrintFrame = Readonly<{
  /** Call synchronously from an explicit user click. Success means requested, not saved. */
  requestPrint(): boolean;
  dispose(): void;
}>;

export async function prepareBrowserPrintFrame(options: Readonly<{
  document: Document;
  artifact: PackagedDocument;
  signal: AbortSignal;
  page?: BrowserPrintPage;
  onAfterPrint?: () => void;
}>): Promise<BrowserPrintFrame> {
  const { document, artifact, signal, onAfterPrint } = options;
  throwIfAborted(signal);
  if (!isSerializedPortableDocument(artifact)) throw new FormulaExportFailure("context");
  const { widthMm, heightMm, css } = browserPrintLayout(options.page);
  const scope = createAbortScope({ parents: [signal], timeoutMs: 20_000 });
  const preparation = scope.signal;
  const frame = document.createElement("iframe");
  frame.setAttribute("data-typst-browser-print-frame", "1");
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("tabindex", "-1");
  frame.setAttribute("aria-hidden", "true");
  // A real paper-sized layout is needed; display:none can print an empty page.
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${widthMm}mm;height:${heightMm}mm;border:0;opacity:0;pointer-events:none;`;
  let closed = false;
  let printing = false;
  let detachLoad = () => {};
  let view: Window | null = null;
  let restoreTitle: (() => void) | null = null;
  const finish = () => {
    restoreTitle?.();
    restoreTitle = null;
    printing = false;
  };
  const afterPrint = () => {
    if (closed || !printing) return;
    finish();
    onAfterPrint?.();
  };
  const dispose = () => {
    if (closed) return;
    closed = true;
    finish();
    detachLoad();
    signal.removeEventListener("abort", dispose);
    view?.removeEventListener("afterprint", afterPrint);
    view = null;
    frame.remove();
  };
  try {
    const html = await runWithExportSignal(preparation, () => artifact.blob.text());
    await runWithExportSignal(preparation, () => new Promise<void>((resolve, reject) => {
      const loaded = () => resolve();
      const failed = () => reject(new FormulaExportFailure("presentation"));
      detachLoad = () => { frame.removeEventListener("load", loaded); frame.removeEventListener("error", failed); };
      frame.addEventListener("load", loaded, { once: true });
      frame.addEventListener("error", failed, { once: true });
      // Only the branded serializer reaches srcdoc. If the host requires
      // Trusted Types for this sink, fail closed; do not add an identity policy.
      frame.srcdoc = html;
      document.body.append(frame);
    }));
    view = frame.contentWindow;
    const printDoc = frame.contentDocument;
    if (view === null || printDoc?.URL !== "about:srcdoc" || !printDoc.querySelector("body > main") ||
        typeof view.print !== "function") throw new FormulaExportFailure("presentation");
    // A srcdoc document inherits the *editor* URL for relative hrefs. Resolve
    // internal links against the print document itself, not the user's server.
    for (const anchor of printDoc.links ?? []) {
      const fragment = anchor.getAttribute("href");
      if (fragment?.startsWith("#")) anchor.setAttribute("href", printDoc.URL + fragment);
    }
    const style = printDoc.createElement("style");
    style.textContent = css;
    printDoc.head.append(style);
    // The export only contains data-URL images and platform fonts. Decode and
    // fence expensive resources before handing control to the print button.
    await runWithExportSignal(preparation, () => Promise.all([
      printDoc.fonts?.ready,
      ...Array.from(printDoc.images, async image => {
        if (typeof image.decode === "function") await image.decode();
        if (!image.complete || image.naturalWidth === 0) throw new FormulaExportFailure("presentation");
      }),
    ]));
    throwIfAborted(preparation);
    if (!frame.isConnected || frame.contentDocument !== printDoc || style.sheet === null) throw new FormulaExportFailure("presentation");
    view.addEventListener("afterprint", afterPrint);
    signal.addEventListener("abort", dispose, { once: true });
    return Object.freeze({
      requestPrint() {
        if (closed || printing || signal.aborted || !frame.isConnected || view === null || frame.contentDocument !== printDoc) return false;
        const printedTitle = printDoc.title.trim().slice(0, 200);
        const oldTitle = document.title;
        printing = true;
        try {
          if (printedTitle && printedTitle !== oldTitle) {
            document.title = printedTitle;
            restoreTitle = () => { if (document.title === printedTitle) document.title = oldTitle; };
          }
          view.print();
          return true;
        } catch {
          finish();
          return false;
        }
      },
      dispose,
    });
  } catch (error) {
    dispose();
    throw error;
  } finally {
    detachLoad();
    scope.dispose();
  }
}
