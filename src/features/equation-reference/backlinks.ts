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
  const stmt = `SELECT b.id, b.hpath, substr(b.content,1,320) AS excerpt,
    ${own.length > 1 ? "substr(b.markdown,1,8192)" : "''"} AS source_text,
    max(i.anchor) AS anchor, max(i.label) AS label FROM blocks b JOIN (
      SELECT block_id, content AS anchor, NULL AS label FROM refs WHERE def_block_id = '${blockId}'
      ${attrs}
    ) i ON b.id = i.block_id GROUP BY b.id
    ORDER BY b.hpath, b.id LIMIT ${pageSize + 1} OFFSET ${offset}`;
  const response = await post("/api/query/sql", {stmt, mode:"readonly"});
  if (response.code !== 0 || !Array.isArray(response.data)) throw new Error("Cannot read incoming references");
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
    const path = typeof row.hpath === "string" ? row.hpath : "";
    const excerpt = typeof row.excerpt === "string" ? row.excerpt.trim() : "";
    return { id:row.id as string, path, excerpt, number:[...numbers].join(" ") || t("equation.backlinksBlock") };
  });
  const truncated = "truncated" in response && response.truncated === true;
  return {items, more:response.data.length > pageSize || (truncated && items.length > 0), partial:targets === null};
}

export function createBacklinkView(modal: HTMLElement, body: HTMLElement, source: BacklinkSource) {
  const doc = modal.ownerDocument;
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
  list.append(entries, status, more);
  if (source.rowsOnly) {
    const note = doc.createElement("p");
    note.textContent = t("equation.backlinksRows");
    body.replaceChildren(note);
  }
  modal.append(tabs, body, list);
  let revision = 0;
  function start(popup: {refresh:()=>void; close:(immediate?:boolean, restore?:boolean)=>void}) {
    let offset = 0;
    async function load() {
      const request = ++revision;
      more.hidden = true;
      status.textContent = t("equation.backlinksLoading");
      try {
        const page = await loadBacklinks(source, offset);
        if (request !== revision || !modal.isConnected) return;
        for (const item of page.items) {
          const jump = doc.createElement("button");
          jump.type = "button";
          jump.setAttribute("data-equation-jump", item.id);
          const badge = doc.createElement("span");
          badge.textContent = item.number;
          const path = doc.createElement("small");
          path.textContent = item.path;
          const snippet = doc.createElement("span");
          snippet.textContent = item.excerpt || item.id;
          jump.title = [item.path,item.excerpt].join("\n");
          jump.append(badge, path, snippet);
          jump.onclick = () => {
            if (source.open(item.id)) popup.close(false, false);
            else status.textContent = t("dialog.formulaIndex.stale");
          };
          entries.append(jump);
        }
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
  return {start, dispose() { ++revision; }};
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
[data-equation-locations] [role=status]:not(:empty) { padding:10px; color:var(--b3-theme-on-surface); }
[data-equation-jump] { width:100%; display:grid; text-align:start; grid-template-columns:minmax(0,auto) minmax(0,1fr); gap:2px 8px; padding:6px; }
[data-equation-jump] span:first-child { grid-row:span 2; align-self:center; color:var(--b3-theme-primary); max-width:7em; overflow-wrap:anywhere; }
[data-equation-jump] small { font-size:12px; color:var(--b3-theme-on-surface); }
[data-equation-jump] :is(small,span:last-child) { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
`;

// SiYuan handles touch clicks at document capture. Intercept only plain
// activations on a numbered, editable math block, preserving all other badges.
export function installBacklinkCounter(win: Window, open: (block: HTMLElement) => boolean) {
  const click = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const badge = (event.target as Element | null)?.closest?.(".protyle-attr--refcount");
    const block = badge?.parentElement?.parentElement;
    if (!block || block.getAttribute("data-type") !== "NodeMathBlock" || !open(block)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  win.addEventListener("click", click, true);
  return () => win.removeEventListener("click", click, true);
}
