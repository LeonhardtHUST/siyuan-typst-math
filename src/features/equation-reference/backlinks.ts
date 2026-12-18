import { keyOf, type Request, type workspaceResolver } from "./interdoc.ts";
import { formatReference, referenceTemplateFor, type ReferenceTemplates } from "./template.ts";
import { t } from "../../i18n/index.ts";
import type { KernelPostLike } from "../document-mode/host.ts";
import { equationRefAttribute, formatEquationNumber, parseEquationReference, parseInlineEquationAnchor, type EquationTarget } from "./outline.ts";
import { equationLabelPattern } from "./row-labels.ts";

const nativeId = /^\d{14}-[a-z0-9]{7}$/;
const pageSize = 20;
export type BacklinkSource = {
  post: KernelPostLike;
  blockId: string;
  documentId: string;
  targets: () => Promise<readonly EquationTarget[] | null>;
  open: (id: string) => boolean;
  showFirst: boolean;
  rowsOnly: boolean;
  referenceTemplate?: string;
  templates?: ReferenceTemplates;
  resolve?: ReturnType<typeof workspaceResolver>;
  render?: (code: string, signal: AbortSignal) => Promise<Element | null>;
};

// SiYuan deduplicates refs by (source block, target block). Keep one navigation
// entry per source, even when a paragraph cites multiple rows of one block.
export async function loadBacklinks(source: BacklinkSource, offset: number) {
  const {blockId, documentId, post} = source;
  if (!nativeId.test(blockId) || !nativeId.test(documentId) || !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error("Invalid backlink request");
  }
  const targets = await source.targets();
  const own = targets?.filter(row => row.blockId === blockId) ?? [];
  const labels = new Map(own.filter(row => row.state === "unique" && equationLabelPattern.test(row.label))
    .map(row => [row.label, formatEquationNumber(row.number)]));
  // Only validated identifiers and labels enter SQL. Local labels are scoped
  // to the owning document. Explicit document IDs also work across notebooks.
  const values = (prefix: string) => Array.from(labels.keys(), label => "'" + prefix + label + "'").join(",");
  const attrs = labels.size ? `UNION ALL
    SELECT block_id, NULL AS anchor, value AS label FROM attributes
    WHERE name = '${equationRefAttribute}' AND
      ((root_id = '${documentId}' AND value IN (${values("")})) OR value IN (${values(documentId+"#")}))` : "";
  const stmt = `SELECT b.id, b.root_id, b.box, b.hpath, substr(b.content,1,320) AS excerpt,
    substr(b.markdown,1,8192) AS source_text,
    max(i.anchor) AS anchor, max(i.label) AS label FROM blocks b JOIN (
      SELECT block_id, content AS anchor, NULL AS label FROM refs WHERE def_block_id = '${blockId}'
      ${attrs}
    ) i ON b.id = i.block_id GROUP BY b.id
    ORDER BY b.hpath, b.id LIMIT ${pageSize + 1} OFFSET ${offset}`;
  const response = await post("/api/query/sql", {stmt, mode:"readonly"});
  if (response.code !== 0 || !Array.isArray(response.data)) throw new Error("Cannot read incoming references");
  const notebooks = new Map<string, string>();
  if (response.data.some(row => row?.box)) {
    try {
      const result = await post("/api/notebook/lsNotebooks", {});
      const list = (result.data as {notebooks?: unknown})?.notebooks;
      if (result.code === 0 && Array.isArray(list)) {
        for (const box of list) if (typeof box?.name === "string") notebooks.set(box.id, box.name);
      }
    } catch { /* The document name remains useful if the notebook is unavailable. */ }
  }
  const items = response.data.slice(0, pageSize).map(row => {
    if (!row || typeof row.id !== "string" || !nativeId.test(row.id)) throw new Error("Invalid source block");
    const numbers = new Set<string>();
    function add(label?: string) {
      const number = label && labels.get(label);
      if (number) numbers.add(number);
    }
    if (typeof row.label === "string") add(parseEquationReference(row.label)?.label);
    const anchor = parseInlineEquationAnchor(row.anchor);
    if (anchor) add(anchor.label ?? (own.length === 1 ? own[0].label : undefined));
    if (own.length > 1 && typeof row.source_text === "string") {
      for (const match of row.source_text.matchAll(/\(\((\d{14}-[a-z0-9]{7})\s+"([^"]+)"\)\)/g)) {
        if (match[1] === blockId) add(parseInlineEquationAnchor(match[2])?.label);
      }
    }
    const name = notebooks.get(row.box);
    const relative = typeof row.hpath === "string" ? row.hpath.replace(/^\/+/, "") : "";
    const path = name ? "/" + name + "/" + relative : relative;
    const markdown = typeof row.source_text === "string" ? row.source_text : "";
    const excerpt = typeof row.excerpt === "string" ? row.excerpt.trim() : "";
    return { id:row.id as string, documentId:row.root_id as string, path, excerpt, markdown, number:[...numbers].join(" ") || t("equation.backlinksBlock") };
  });
  const truncated = "truncated" in response && response.truncated === true;
  return {items, targets: targets ?? [], multiple: own.length > 1, more:response.data.length > pageSize || (truncated && items.length > 0), partial:targets === null};
}

type MarkdownEngine = {
  SetBlockRef(on: boolean): void;
  SetProtyleWYSIWYG(on: boolean): void;
  SetTextMark(on: boolean): void;
  Md2BlockDOM(md: string): string;
};

function snippetEngine(doc: Document) {
  const host = doc.defaultView as (Window & {Lute?: {New(): MarkdownEngine}}) | null;
  try {
    const engine = host?.Lute?.New();
    engine?.SetProtyleWYSIWYG(true);
    engine?.SetTextMark(true);
    engine?.SetBlockRef(true);
    return engine;
  } catch { return undefined; }
}

function snippetTitle(path:string, snippet:HTMLElement) {
  // Rendered SVG has no reliable textContent. Keep the original formula in
  // the tooltip whichever finishes first, typesetting or reference lookup.
  const text = Array.from(snippet.childNodes,node=>
    (node.nodeType === Node.ELEMENT_NODE && (node as Element).getAttribute("aria-label")) || node.textContent).join("");
  return path + "\n" + text;
}

type Citation = {request:Request; label:HTMLElement; template?:string; button:HTMLButtonElement; path:string; snippet:HTMLElement};

// Resolve the whole page together. Each paragraph has its own origin, and
// may also cite numbered rows in documents other than the dialog's target.
async function fillCitations(source:BacklinkSource, citations:Citation[], signal:AbortSignal) {
  if (!source.resolve || !source.templates || !citations.length) return;
  const requests = new Map(citations.map(({request})=>[keyOf(request),request]));
  const result = await source.resolve(source.documentId,[...requests.values()],signal);
  if (signal.aborted) return;
  for (const {request,label,template,button,path,snippet} of citations) {
    const hit = result.get(keyOf(request));
    if (hit?.state !== "resolved") continue;
    const number = formatEquationNumber(hit.target.number);
    label.className = "typst-backlink-reference";
    label.textContent = formatReference(template || referenceTemplateFor(source.templates,hit.context),
      number,hit.target.label,hit.context) ?? number;
    button.title = snippetTitle(path,snippet);
  }
}

// Read Lute's structure, never attach host markup or substitute plain words like
// “Typst”. Only the recognized reference span is a presentation placeholder.
function excerpt(engine: MarkdownEngine | undefined, dest: HTMLElement,
  item: Awaited<ReturnType<typeof loadBacklinks>>["items"][number],
  source: BacklinkSource, targets: readonly EquationTarget[], signal: AbortSignal, citations:Citation[], button:HTMLButtonElement) {
  const doc = dest.ownerDocument;
  const template = doc.createElement("template");
  try {
    if (engine && item.markdown) template.innerHTML = engine.Md2BlockDOM(item.markdown);
  } catch { /* A partial Markdown excerpt can fail to parse. */ }
  const content = template.content.querySelector('[contenteditable="true"]');
  if (!content) {
    dest.textContent = item.excerpt || item.path;
    return;
  }
  let remaining = 320;
  let formulas = 0;
  function visit(node: Node) {
    if (remaining <= 0) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").slice(0, remaining);
      remaining -= text.length;
      dest.append(text);
      return;
    }
    const el = node as HTMLElement;
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (el.matches('[data-type~="block-ref"][data-subtype="s"]')) {
      const ref = parseInlineEquationAnchor(el.textContent);
      const matches = ref && targets.filter(row => row.blockId === el.dataset.id && (!ref.label || ref.label === row.label));
      if (ref && el.dataset.id && nativeId.test(el.dataset.id)) {
        const label = doc.createElement("span");
        if (source.resolve && nativeId.test(item.documentId)) {
          citations.push({request:{originId:item.documentId,blockId:el.dataset.id,label:ref.label},
            template:ref.template,label,button,path:item.path,snippet:dest});
        }
        if (!matches || matches.length !== 1 || matches[0].state !== "unique") {
          label.textContent = el.textContent;
          dest.append(label);
          remaining -= Math.max(1,label.textContent?.length ?? 0);
          return;
        }
        const row = matches[0];
        const number = formatEquationNumber(row.number);
        label.className = "typst-backlink-reference";
        label.textContent = formatReference(ref.template || source.referenceTemplate || t("equation.anchor")+" {number}", number, row.label) ?? number;
        dest.append(label);
        remaining -= label.textContent.length;
        return;
      }
    }
    if (el.matches('[data-type~="inline-math"][data-content]')) {
      const math = doc.createElement("span");
      const code = el.dataset.content!;
      math.textContent = code;
      dest.append(math);
      remaining -= Math.max(16, code.length);
      if (++formulas <= 4 && code.length <= 1024) void source.render?.(code, signal).then(result => {
        if (result && !signal.aborted) {
          math.setAttribute("aria-label", code);
          math.replaceChildren(result);
        }
      }).catch(() => {});
      return;
    }
    for (const child of el.childNodes) visit(child);
  }
  visit(content);
  if (!dest.hasChildNodes()) dest.textContent = item.excerpt || item.path;
}

export function createBacklinkView(modal: HTMLElement, body: HTMLElement, heading: HTMLElement, source: BacklinkSource) {
  const doc = modal.ownerDocument;
  let rendering = new AbortController();
  const titleRender = new AbortController();
  let disposed = false;
  let engine: MarkdownEngine | undefined;
  const title = heading.textContent;
  const initialTargets = source.targets();
  void initialTargets.then(targets => {
    if (!modal.isConnected || disposed) return;
    showShortcuts(targets ?? []);
    const own = targets?.filter(target => target.blockId === source.blockId);
    if (own?.length !== 1 || own[0].state !== "unique") return;
    const number = formatEquationNumber(own[0].number);
    const mark = doc.createElement("span");
    mark.className = "typst-backlink-reference";
    mark.textContent = number;
    heading.append(" - ", mark);
    modal.setAttribute("aria-label", title + " - " + number);
    void source.render?.(number, titleRender.signal).then(result => {
      if (result && !disposed) mark.replaceChildren(result);
    }).catch(() => {});
  }).catch(() => {});
  const tabs = doc.createElement("nav");
  tabs.setAttribute("data-equation-tabs", "");
  const numbers = doc.createElement("button");
  const links = doc.createElement("button");
  numbers.type = links.type = "button";
  numbers.textContent = t("equation.numbersTab");
  links.textContent = t("equation.backlinksTab");
  links.setAttribute("data-equation-backlinks", "");
  tabs.append(numbers, links);
  const list = doc.createElement("div");
  list.setAttribute("data-equation-locations", "");
  const status = doc.createElement("div");
  status.setAttribute("role", "status");
  const entries = doc.createElement("div");
  const more = doc.createElement("button");
  more.type = "button";
  more.className = "b3-button b3-button--text";
  const shortcuts = doc.createElement("div");
  shortcuts.className = "typst-reference-copy";
  list.append(shortcuts, entries, status, more);
  function showShortcuts(targets: readonly EquationTarget[]) {
    shortcuts.replaceChildren();
    const own = targets.filter(row => row.blockId === source.blockId && row.state === "unique");
    if (!own.length) {
      if (!targets.some(row => row.blockId === source.blockId)) {
        const note = doc.createElement("small");
        note.textContent = t("equation.numberFirst");
        shortcuts.append(note);
      }
      return;
    }
    const select = doc.createElement("select");
    select.className = "b3-select";
    select.setAttribute("aria-label", t("equation.referenceTarget"));
    for (const row of own) {
      const option = doc.createElement("option");
      option.value = row.line === undefined ? t("equation.anchor") : row.label;
      option.textContent = formatEquationNumber(row.number) + " " + row.label;
      select.append(option);
    }
    const copy = doc.createElement("button");
    copy.type = "button";
    copy.className = "b3-button b3-button--outline";
    copy.textContent = t("equation.quickCopy");
    const hint = doc.createElement("small");
    hint.setAttribute("role","status");
    hint.textContent = t("equation.quickHint");
    select.onchange = () => { hint.textContent = t("equation.quickHint"); };
    copy.onclick = async () => {
      const value = select.value;
      try {
        await doc.defaultView!.navigator.clipboard.writeText(`((${source.blockId} "${value}"))`);
        if (value === select.value) hint.textContent = t("equation.copied");
      } catch { hint.textContent = t("equation.copyFailed"); }
      if (!disposed) popupRefresh?.();
    };
    if (own.length > 1) shortcuts.append(select);
    shortcuts.append(copy, hint);
  }
  let popupRefresh: (()=>void) | undefined;
  if (source.rowsOnly) {
    const note = doc.createElement("p");
    note.textContent = t("equation.backlinksRows");
    body.replaceChildren(note);
  }
  modal.append(tabs, body, list);
  let revision = 0;
  function start(popup: {refresh:()=>void; close:(immediate?:boolean, restore?:boolean)=>void}) {
    popupRefresh = popup.refresh;
    let offset = 0;
    let initial = source.showFirst;
    async function load() {
      const request = ++revision;
      more.hidden = true;
      status.textContent = t("equation.backlinksLoading");
      try {
        const snapshot = initial ? {...source, targets: () => initialTargets} : source;
        initial = false;
        const page = await loadBacklinks(snapshot, offset);
        if (request !== revision || !modal.isConnected) return;
        if (!offset && snapshot === source) showShortcuts(page.targets);
        if (page.items.length) engine ??= snippetEngine(doc);
        const citations:Citation[] = [];
        for (const item of page.items) {
          const jump = doc.createElement("button");
          jump.type = "button";
          jump.setAttribute("data-equation-jump", item.id);
          const badge = doc.createElement("span");
          badge.textContent = item.number;
          const path = doc.createElement("small");
          path.textContent = item.path;
          const snippet = doc.createElement("span");
          excerpt(engine, snippet, item, source, page.targets, rendering.signal, citations, jump);
          jump.title = snippetTitle(item.path,snippet);
          if (page.multiple) {
            badge.className = "typst-backlink-reference";
            jump.append(badge);
          }
          jump.append(path, snippet);
          jump.onclick = () => {
            if (source.open(item.id)) popup.close(false, false);
            else status.textContent = t("dialog.formulaIndex.stale");
          };
          entries.append(jump);
        }
        void fillCitations(source,citations,rendering.signal).catch(()=>{ /* Keep local previews offline. */ });
        offset += page.items.length;
        status.textContent = page.partial ? t("equation.unavailable") : offset ? "" : t("equation.backlinksEmpty");
        more.textContent = t("equation.backlinksMore");
        more.hidden = !page.more;
      } catch {
        if (request !== revision || !modal.isConnected) return;
        status.textContent = t("equation.backlinksFailed");
        more.textContent = t("equation.backlinksRetry");
        more.hidden = false;
      }
      popup.refresh();
    }
    function select(show: boolean) {
      ++revision;
      rendering.abort();
      rendering = new AbortController();
      body.hidden = show;
      list.hidden = !show;
      numbers.setAttribute("aria-pressed", String(!show));
      links.setAttribute("aria-pressed", String(show));
      if (show) {
        entries.replaceChildren();
        offset = 0;
        void load();
      }
      popup.refresh();
    }
    more.onclick = load;
    numbers.onclick = () => select(false);
    links.onclick = () => select(true);
    select(source.showFirst);
    if (source.showFirst) links.focus();
  }
  return {start, dispose() { ++revision; disposed = true; titleRender.abort(); rendering.abort(); }};
}

export const backlinkCss = `
[data-typst-tool-popup="numbering"] :is(section,[data-equation-locations],button)[hidden] { display:none!important; }
[data-equation-tabs] { display:flex; padding:6px 10px 0; gap:4px; }
[data-equation-tabs] button, [data-equation-jump] {
  border:none; border-radius:5px; color:inherit; background:transparent; font:inherit; cursor:pointer;
  padding:4px 9px; min-height:26px;
}
[data-equation-tabs] button[aria-pressed=true] { background:var(--b3-list-hover); color:var(--b3-theme-primary); }
[data-equation-tabs] button:hover, [data-equation-jump]:hover { background:var(--b3-list-hover); }
[data-equation-locations] { padding:6px 8px; max-height:min(45vh,340px); overflow:auto; }
.typst-reference-copy:not(:empty) {display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:4px 8px 8px;border-bottom:1px solid var(--b3-border-color)}
.typst-reference-copy select {min-width:0;max-width:100%;flex:1 1 120px}
.typst-reference-copy small {flex:1 1 140px;color:var(--b3-theme-on-surface);font-size:12px}
[data-equation-locations] > [role=status]:not(:empty) { padding:10px; color:var(--b3-theme-on-surface); }
[data-equation-jump] { width:100%; display:grid; text-align:start; grid-template-columns:minmax(0,1fr); gap:2px 8px; padding:6px; }
[data-equation-jump]:has(> .typst-backlink-reference) {grid-template-columns:auto minmax(0,1fr)}
.typst-backlink-reference {font:normal 1.1em var(--typst-number-font, math); color:var(--b3-theme-primary)}
[data-equation-jump] > .typst-backlink-reference { grid-row:span 2; align-self:center; color:var(--b3-theme-primary); max-width:7em; overflow-wrap:anywhere; }
[data-equation-jump] small { font-size:12px; color:var(--b3-theme-on-surface); }
[data-equation-jump] > :is(small,span:last-child) { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
`;

// SiYuan handles touch clicks at document capture. Intercept only plain
// activations on a numbered, editable math block, preserving all other badges.
export function installBacklinkCounter(win: Window, open: (block: HTMLElement, badge: HTMLElement) => boolean) {
  const click = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const badge = (event.target as Element | null)?.closest?.<HTMLElement>(".protyle-attr--refcount");
    const block = badge?.parentElement?.parentElement;
    if (!badge || !block || block.getAttribute("data-type") !== "NodeMathBlock" || !open(block, badge)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  win.addEventListener("click", click, true);
  return () => win.removeEventListener("click", click, true);
}
