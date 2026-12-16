import { workspaceResolver } from "./interdoc.ts";
import { createReferenceViews, createWorkspaceReferences } from "./workspace.ts";
import type { ReferenceTemplates } from "./template.ts";
import type { KernelPostLike } from "../document-mode/host.ts";
import { createDocumentEquationCache, loadDocumentEquationOutline } from "./document-index.ts";
import {
  buildEquationOutline, equationLabelAttribute, equationRefAttribute, equationStyleAttribute,
  readLoadedEquationOutline, type EquationOutline,
} from "./outline.ts";
import { refreshInline } from "./links.ts";
import { clearEquationDisplay, needsEquationDisplay, refreshEquationDisplay } from "./display.ts";

type ValidOutline = Extract<EquationOutline, {ok:true}>;
type Admit = (node: HTMLElement) => boolean;

// The visible events must be an ordered subsequence of the saved document.
// A gap can be a folded section or an unloaded page. Never infer a deletion
// from a gap, or insert a new block at an uncertain section boundary.
export function reconcileEquationView(saved: EquationOutline, live: EquationOutline, documentId: string): EquationOutline | null {
  if (!saved.ok || !live.ok) return null;
  // Gaps between blocks can be unloaded content. Gaps *within* a visible
  // block are edits and must never reuse the saved numbers for later rows.
  const rowCounts = new Map<string, number>();
  for (const e of saved.events) {
    if (e.kind === "equation" && e.line !== undefined) rowCounts.set(e.blockId, (rowCounts.get(e.blockId) ?? 0) + 1);
  }
  let cursor = 0;
  const refs = [];
  for (const event of live.events) {
    if (event.kind === "reference") {
      refs.push(event);
      continue;
    }
    while (cursor < saved.events.length &&
      (saved.events[cursor].kind !== event.kind || saved.events[cursor].blockId !== event.blockId)) cursor++;
    const match = saved.events[cursor++];
    if (!match) return null;
    if (event.kind === "heading") {
      if (match.kind !== "heading" || match.level !== event.level) return null;
    } else {
      if (match.kind !== "equation" || match.label !== event.label || match.line !== event.line ||
          (match.style ?? "section") !== (event.style ?? "section")) return null;
      if (event.line !== undefined) rowCounts.set(event.blockId, rowCounts.get(event.blockId)! - 1);
    }
  }
  for (const e of live.events) {
    if (e.kind === "equation" && rowCounts.get(e.blockId)) return null;
  }
  // Reference edits cannot change counters. Resolve the current sources against
  // all saved targets, including conflicts that are outside this pane.
  if (!refs.length) return saved;
  const savedRefs = new Map(saved.events.flatMap(e => e.kind === "reference" ? [[e.blockId,e.label] as const] : []));
  if (refs.every(ref => savedRefs.get(ref.blockId) === ref.label)) return saved;
  const liveIds = new Set(refs.map(ref => ref.blockId));
  const unchanged = saved.events.filter(e => e.kind !== "reference" || !liveIds.has(e.blockId));
  return buildEquationOutline([...unchanged, ...refs], documentId);
}

type Transaction = { doOperations?: {action?: string; id?: string; rootID?: string; data?: unknown}[] };
export function affectsDocumentNumbers(transactions: Transaction[], outline?: ValidOutline): boolean {
  if (!Array.isArray(transactions) || transactions.length === 0) return true;
  for (const tx of transactions) {
    if (!Array.isArray(tx?.doOperations)) return true;
    for (const operation of tx.doOperations) {
      const {action, id, data} = operation ?? {};
      if (action === "foldHeading" || action === "unfoldHeading" || action === "fold" || action === "unfold") continue;
      if (action === "updateAttrs" && data && typeof data === "object") {
        const attrs = data as { old?: Record<string, unknown>; new?: Record<string, unknown> };
        if (!attrs.old || !attrs.new || [equationLabelAttribute, equationStyleAttribute, equationRefAttribute]
            .some(key => attrs.old?.[key] !== attrs.new?.[key])) return true;
        continue;
      }
      if (action === "setAttrs") {
        if (typeof data !== "string" || data.includes(equationLabelAttribute) || data.includes(equationStyleAttribute) ||
            data.includes(equationRefAttribute)) return true;
        continue;
      }
      if ((action === "update" || action === "insert") && typeof data === "string") {
        // The first row annotation may be the only numbering metadata in
        // the block. A last-row deletion must invalidate even without a marker.
        if (data.includes("NodeMathBlock") && data.includes("eq:") && data.includes("/*")) return true;
        const prior = outline?.events.find(e => e.blockId === id && e.kind !== "reference");
        if (action === "update" && prior && data.includes('data-node-id="' + id + '"')) {
          if (prior.kind === "heading" && data.includes('data-type="NodeHeading"') &&
              data.includes('data-subtype="h' + prior.level + '"')) continue;
          if (prior.kind === "equation" && prior.line === undefined && data.includes('data-type="NodeMathBlock"') &&
              data.includes(equationLabelAttribute + '="' + prior.label + '"') &&
              (data.match(/custom-typst-equation-style="([^"]+)"/)?.[1] ?? "section") === (prior.style ?? "section")) continue;
        }
        if (!prior && !/NodeHeading|custom-typst-equation-(?:label|style|ref)/.test(data)) continue;
      }
      // Deletes and moves may refer to a container holding numbered descendants.
      return true;
    }
  }
  return false;
}

export function createEquationSession(options: {
  document: Document;
  admit: Admit;
  documentId: (root: HTMLElement) => string | null;
  openBlock: (blockId: string) => boolean;
  load?: typeof loadDocumentEquationOutline;
  debounceMs?: number;
  referenceTemplate?: string;
  templates?: ReferenceTemplates;
  post?: KernelPostLike;
}) {
  const {document, admit, documentId, openBlock} = options;
  let referenceTemplate = options.referenceTemplate;
  const roots = new Map<HTMLElement,string>();
  const listeners = new Set<() => void>();
  const retried = new Set<string>();
  let disposed = false;
  let awaitingMetadata = false;
  let templates = options.templates;
  const workspace = options.post && createWorkspaceReferences(document,options.post,options.load);
  const views = workspace && createReferenceViews(workspace,admit,root=>{
    const id = roots.get(root);
    if (!id || disposed) return;
    if (!root.isConnected || documentId(root)!==id) forget(root);
    else paint(root,id);
  });
  const cache = createDocumentEquationCache(document, changed, {
    load: options.load, debounceMs: options.debounceMs,
    onEvict(id) {
      for (const [root, owner] of roots) if (owner === id) forget(root);
    },
  });

  function forget(root: HTMLElement) {
    const id = roots.get(root);
    roots.delete(root);
    views?.forget(root);
    clearEquationDisplay(root);
    if (id && ![...roots.values()].includes(id)) {
      cache.release(id);
      retried.delete(id);
    }
  }

  function changed(id: string) {
    if (disposed) return;
    for (const [root, owner] of roots) {
      if (owner !== id) continue;
      if (!root.isConnected || documentId(root) !== id) forget(root);
      else paint(root, id);
    }
    for (const listener of listeners) listener();
  }

  function current(root: HTMLElement): EquationOutline | null {
    const id = roots.get(root);
    if (disposed || !id || !root.isConnected || documentId(root) !== id) return null;
    const local = reconcile(root,id,cache.get(id));
    return local?.ok && views ? views.merge(root,local) : local;
  }

  function reconcile(root: HTMLElement, id: string, saved: EquationOutline | null): EquationOutline | null {
    if (!saved?.ok) return null;
    const live = readLoadedEquationOutline(root, admit, id);
    if (!live.ok) return null;
    // A mounted formula that lost its label is different from a formula
    // that scrolled out of the DOM. Drop the stale number until confirmed.
    const labelled = new Set(saved.targets.map(row => row.blockId));
    for (const row of live.targets) labelled.delete(row.blockId);
    for (const block of root.querySelectorAll<HTMLElement>('[data-type="NodeMathBlock"]')) {
      if (labelled.has(block.getAttribute("data-node-id") ?? "") &&
          block.closest(".protyle-wysiwyg") === root && admit(block)) return null;
    }
    return reconcileEquationView(saved, live, id);
  }

  function paint(root: HTMLElement, id: string) {
    const outline = current(root);
    if (!outline?.ok) {
      // SiYuan can recreate an entire paragraph during the debounced read.
      // Reapply only inline text before paint, including on replacement spans.
      const pending = root.isConnected && documentId(root) === id
        ? reconcile(root, id, cache.pendingDisplay(id)) : null;
      if (pending?.ok) refreshInline(root, pending, admit, referenceTemplate, true, views?.get(root),templates);
      clearEquationDisplay(root, !!pending?.ok);
      // The first saved preview can precede a pending transaction. Retry once;
      // further refreshes require a commit or an explicit user request.
      if (cache.get(id)?.ok && !retried.has(id)) {
        retried.add(id);
        cache.invalidate(id);
      }
      return;
    }
    views?.track(root,id,outline);
    refreshEquationDisplay(root, admit, id, {outline,remote:views?.get(root),templates, current: () => current(root), openBlock, ...(referenceTemplate ? {referenceTemplate} : {})});
  }

  function ensure(root: HTMLElement) {
    const id = documentId(root);
    if (disposed || !root.isConnected || !id || !/^\d{14}-[a-z0-9]{7}$/.test(id)) return Promise.resolve();
    if (roots.has(root) && roots.get(root) !== id) forget(root);
    roots.set(root, id);
    return cache.ensure(id);
  }

  function invalidate(id: string) {
    views?.invalidate(new Set([id]));
    if (!cache.has(id)) return;
    retried.delete(id);
    cache.invalidate(id);
    changed(id);
  }

  return {
    current, ensure, forget, invalidate, workspace,
    resolveExport: options.post && workspaceResolver(options.post, (id,signal) =>
      (options.load ?? loadDocumentEquationOutline)(document,id,signal)),
    remote(root:HTMLElement) { return views?.get(root); },
    setTemplates(value:ReferenceTemplates) {
      templates = value;
      referenceTemplate = value.referenceTemplate;
      for (const [root,id] of roots) paint(root,id);
    },
    setReferenceTemplate(template: string) {
      referenceTemplate = template;
      for (const [root, id] of roots) paint(root, id);
    },
    refresh(root: HTMLElement) {
      if (disposed) return;
      if (roots.has(root) && roots.get(root) !== documentId(root)) forget(root);
      if (!needsEquationDisplay(root, admit)) {
        views?.forget(root);
        if (roots.has(root)) clearEquationDisplay(root);
        return;
      }
      void ensure(root);
      const id = roots.get(root);
      if (id) paint(root, id);
    },
    transaction(event: {cmd?:string; code?:number; context?:{rootIDs?:string[]}; data?:Transaction[]}) {
      // A rename arrives before SiYuan commits the new hpath to SQL. Only
      // re-query on index commits related to pending metadata changes.
      if (event?.cmd && /^(rename|move|remove|create|openNotebook|closeNotebook)/i.test(event.cmd)) {
        if (event.cmd === "rename") workspace?.rename(event.data);
        awaitingMetadata = true;
        views?.invalidate();
      }
      if (event?.cmd === "databaseIndexCommit" && awaitingMetadata) {
        awaitingMetadata = false;
        views?.invalidate(undefined,true);
      }
      if (event?.cmd !== "transactions" || (event.code !== undefined && event.code !== 0)) return;
      if (!roots.size || !Array.isArray(event.data)) return;
      const ids = new Set(Array.isArray(event.context?.rootIDs) ? event.context.rootIDs : []);
      if (Array.isArray(event.data)) for (const tx of event.data) {
        if (Array.isArray(tx?.doOperations)) for (const op of tx.doOperations) if (op?.rootID) ids.add(op.rootID);
      }
      if (affectsDocumentNumbers(event.data ?? []) || event.data?.some(tx=>Array.isArray(tx?.doOperations) && tx.doOperations.some(op=>
        op?.action === "update" && typeof op.data === "string" && op.data.includes("NodeMathBlock")))) {
        if (event.data?.some(tx=>Array.isArray(tx?.doOperations) && tx.doOperations.some(op=>op?.action === "move"))) awaitingMetadata = true;
        views?.invalidate(ids);
      }
      for (const id of ids.size ? ids : new Set(roots.values())) {
        if (!cache.has(id)) continue;
        const outline = cache.get(id);
        if (affectsDocumentNumbers(event.data ?? [], outline?.ok ? outline : undefined)) invalidate(id);
      }
    },
    sync() { workspace?.clearNames(); views?.invalidate(); for (const id of new Set(roots.values())) invalidate(id); },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      cache.dispose();
      views?.dispose();
      listeners.clear();
      for (const root of roots.keys()) clearEquationDisplay(root);
      roots.clear();
      retried.clear();
    },
  };
}
