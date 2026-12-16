import { throwIfAborted } from "../../libs/abort-compat.ts";
import { nativeDocumentExportInput } from "../formula-export/document-export-input.ts";
import { equationLabelAttribute, equationRefAttribute, type EquationOutline } from "./outline.ts";
import { createSavedEquationCollector, savedOutlineProjectedTypes } from "./saved-outline.ts";

const nativeId = /^\d{14}-[a-z0-9]{7}$/;
const excluded = new Set(["script", "iframe", "template", "object", "embed", "svg", "pre", "code", "style", "textarea"]);
const overBudget = { ok: false, reason: "over-budget" } as const;
const previewTimeoutMs = 15_000;
const retryCooldownMs = 15_000;

/** Traverse the inert saved tree in document order. Scan row markers without loading assets or mounting any editor blocks. */
export async function loadDocumentEquationOutline(document: Document, documentId: string, signal: AbortSignal): Promise<EquationOutline> {
  throwIfAborted(signal);
  const html = await nativeDocumentExportInput().preview(documentId, signal);
  throwIfAborted(signal);
  if (html.length > 16 * 1024 * 1024) return overBudget;
  const template = document.createElement("template");
  template.innerHTML = html;
  const collector = createSavedEquationCollector(documentId);
  let visited = 0;
  let nextYield = Date.now() + 8;
  const stack: Element[] = [];
  let node: Element | null = template.content.firstElementChild;
  while (node) {
    if (++visited > 200_000 || stack.length > 128) return overBudget;
    if (visited % 512 === 0 && Date.now() >= nextYield) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      throwIfAborted(signal);
      nextYield = Date.now() + 8;
    }
    const tag = node.localName;
    const type = node.getAttribute("data-type") ?? "";
    if (node.namespaceURI === "http://www.w3.org/1999/xhtml" && !excluded.has(tag) &&
        !node.classList.contains("footnotes-defs-div") && !savedOutlineProjectedTypes.has(type) && !node.classList.contains("protyle-wysiwyg__embed") &&
        !type.split(/\s+/).includes("code")) {
      // Invalid labels are also retained in the outline. Bound even malformed metadata.
      if ((node.getAttribute(equationLabelAttribute)?.length ?? 0) > 128 ||
          (node.getAttribute(equationRefAttribute)?.length ?? 0) > 128) return overBudget;
      const math = node.getAttribute("data-subtype") === "math";
      collector.add(node, math && tag === "div");
      if (!math && node.firstElementChild) {
        stack.push(node);
        node = node.firstElementChild;
        continue;
      }
    }
    while (node && !node.nextElementSibling) node = stack.pop() ?? null;
    node = node?.nextElementSibling ?? null;
  }
  throwIfAborted(signal);
  return collector.finish(true);
}

type CacheOptions = Readonly<{
  load?: typeof loadDocumentEquationOutline;
  debounceMs?: number;
  maxEntries?: number;
  onEvict?: (id: string) => void;
}>;

type Entry = {
  pendingDisplay: EquationOutline | null;
  outline: EquationOutline | null;
  retryAfter: number;
  ready: Promise<void>;
  cancel: () => void;
};

/** One owner per document across panes. Viewport churn calls ensure(), never invalidate(). */
export function createDocumentEquationCache(document: Document, onChange: (documentId: string) => void,
  { load = loadDocumentEquationOutline, debounceMs = 400, maxEntries = 8, onEvict }: CacheOptions = {}) {
  const entries = new Map<string, Entry>();
  const capacity = Number.isSafeInteger(maxEntries) && maxEntries > 0 ? maxEntries : 8;
  let disposed = false;

  function release(id: string) {
    const entry = entries.get(id);
    entries.delete(id);
    entry?.cancel();
  }

  function schedule(id: string, delay: number) {
    const prior = entries.get(id);
    const pendingDisplay = prior?.outline ?? prior?.pendingDisplay ?? null;
    release(id);
    if (entries.size >= capacity) {
      const oldest = entries.keys().next().value!;
      release(oldest);
      onEvict?.(oldest);
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let resolve!: () => void;
    const ready = new Promise<void>(done => { resolve = done; });
    const entry: Entry = {
      pendingDisplay, outline: null, retryAfter: Infinity, ready,
      cancel() {
        clearTimeout(timer);
        controller.abort();
        resolve();
      },
    };
    entries.set(id, entry);

    function finish(outline: EquationOutline | null) {
      // An aborted fetch may still complete after invalidation, eviction or reopening the same note.
      if (entries.get(id) !== entry || controller.signal.aborted) return;
      clearTimeout(timer);
      entry.pendingDisplay = null;
      entry.outline = outline;
      entry.retryAfter = outline === null ? Date.now() + retryCooldownMs : Infinity;
      entry.cancel = () => {};
      resolve();
      try { onChange(id); }
      catch (error) { console.warn("[typst] Unable to refresh equation display", error); }
    }

    async function start() {
      if (controller.signal.aborted) return;
      timer = setTimeout(() => {
        finish(null);
        controller.abort();
      }, previewTimeoutMs);
      let result: EquationOutline | null = null;
      try {
        result = await load(document, id, controller.signal);
      } catch {
        // A failed preview is unavailable. Never publish a partial or previous outline.
      }
      finish(result);
    }
    if (delay > 0) timer = setTimeout(start, delay);
    else void Promise.resolve().then(start);
    return ready;
  }

  return {
    has: (id: string) => entries.has(id),
    // Presentation only. Never expose the previous snapshot to navigation or editing.
    pendingDisplay: (id: string) => entries.get(id)?.pendingDisplay ?? null,
    get: (id: string) => entries.get(id)?.outline ?? null,
    ensure(id: string): Promise<void> {
      if (disposed || !nativeId.test(id)) return Promise.resolve();
      const entry = entries.get(id);
      if (!entry || Date.now() >= entry.retryAfter) return schedule(id, 0);
      entries.delete(id);
      entries.set(id, entry);
      return entry.ready;
    },
    invalidate(id: string) {
      if (entries.has(id)) void schedule(id, debounceMs);
    },
    release,
    dispose() {
      disposed = true;
      for (const id of entries.keys()) release(id);
    },
  };
}
