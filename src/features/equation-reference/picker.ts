import { panelPopupMotion } from "../../editor/panel-motion.ts";
import { mountToolPopup } from "../../editor/tool-popup.ts";
import { currentLocale, t } from "../../i18n/index.ts";
import { formatEquationNumber, type EquationTarget } from "./outline.ts";
export { pasteEquationReference } from "./picker-edit.ts";
import { pickerEdit } from "./picker-edit.ts";
import { searchEquations, type EquationMatch, type EquationSearch, type SearchScope } from "./picker-search.ts";

const messages = {
  zh_CN: {
    insert:"插入公式引用", repair:"重新关联公式", query:"搜索公式、标签、路径、#编号或 @符号",
    document:"当前文档", notebook:"当前笔记本", workspace:"全部笔记本", recent:"最近引用", edited:"最近编辑",
    loading:"正在查找公式…", empty:"找不到匹配的已编号公式。", more:"继续查找", retry:"重试",
    error:"读取公式索引失败。请稍后重试。", partial:"部分文档暂时无法读取。",
    stale:"正文或编号已更改，请重新选择引用。", hint:"↑↓ 选择　Enter 确认", done:"正在更新引用…",
  },
  en_US: {
    insert:"Insert equation reference", repair:"Relink equation", query:"Search equations, labels, paths, #numbers or @symbols",
    document:"Document", notebook:"Notebook", workspace:"All notebooks", recent:"Recently cited", edited:"Recently edited",
    loading:"Finding equations…", empty:"No matching numbered equations.", more:"Find more", retry:"Retry",
    error:"Could not read the equation index. Try again.", partial:"Some documents are unavailable.",
    stale:"Text or numbering changed. Choose the reference again.", hint:"↑↓ Select　Enter Confirm", done:"Updating reference…",
  },
};
export const pickerText = (key: "insert" | "repair") => messages[currentLocale()][key];

const css = `
[data-typst-tool-popup=picker] {
  display:flex; flex-direction:column; height:min(416px,85vh); padding:0;
}
[data-typst-tool-popup=picker] [data-typst-tool-header] { gap:8px }
[data-typst-tool-popup=picker] input.b3-text-field {
  cursor:text; flex:1; min-width:0; height:30px; padding:4px 7px; font:inherit;
}
[data-typst-tool-popup=picker] nav { display:flex; padding:5px 8px; gap:4px; overflow-x:auto; flex:none }
[data-typst-tool-popup=picker] :is(nav,footer) button {
  appearance:none; flex:none; font:inherit; border:0; border-radius:5px;
  background:none; cursor:pointer; padding:4px 8px; color:inherit;
}
[data-typst-tool-popup=picker] button:hover { background:var(--b3-list-hover,#8882) }
[data-typst-tool-popup=picker] nav button[aria-pressed=true] {
  color:var(--b3-theme-primary,Highlight); background:var(--b3-list-hover,#8882)
}
[data-typst-tool-popup=picker] [role=listbox] {
  min-height:56px; flex:1; padding:0 6px; overflow:auto; overscroll-behavior:contain;
}
[data-typst-tool-popup=picker] [role=listbox] > small { display:block; padding:4px 8px }
[data-typst-tool-popup=picker] [role=option] {
  display:grid; grid-template-columns:minmax(3em,auto) minmax(0,1fr);
  gap:4px 10px; padding:7px 9px; cursor:pointer; border-radius:6px;
}
[data-typst-tool-popup=picker] [role=option]:hover { background:var(--b3-list-hover,#8882) }
[data-typst-tool-popup=picker] [role=option][aria-selected=true] { background:var(--b3-theme-primary-lightest,#5797ef22) }
[data-typst-tool-popup=picker] [role=option] > b {
  grid-row:span 2; align-self:center; text-align:center; color:var(--b3-theme-primary,Highlight);
  font:normal 16px var(--typst-number-font,serif);
}
[data-typst-tool-popup=picker] [role=option] > span {
  display:flex; align-items:center; min-height:24px; max-height:56px; overflow:hidden;
  font-family:var(--b3-font-family-code,monospace); white-space:pre;
}
[data-typst-tool-popup=picker] small {
  color:var(--b3-theme-on-surface,GrayText); font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
}
[data-typst-tool-popup=picker] footer {
  display:flex; align-items:center; justify-content:space-between; gap:6px; padding:4px 10px;
  min-height:24px; border-top:1px solid var(--b3-border-color,#8883); font-size:12px;
}
[data-typst-tool-popup=picker] [role=status] { overflow-wrap:anywhere }
[data-typst-tool-popup=picker] footer button { color:var(--b3-theme-primary,Highlight) }
`;
type Dependencies = EquationSearch & {
  freshOutline?: EquationSearch["outline"];
  render(documentId: string, blockId: string, signal: AbortSignal, rowSource?: string): Promise<Element | null>;
};
type Pick = (target: EquationTarget, documentId: string) => boolean | Promise<boolean>;

// Keep the search usable while previews compile. Offscreen results do not
// compete with the active editor for compiler time.
function previews(list: HTMLElement, deps: Dependencies, signal: AbortSignal) {
  const jobs = new Map<Element, EquationMatch>();
  const pending = new Set<Element>();
  let running = 0;
  const observer = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (isIntersecting && jobs.has(target)) pending.add(target);
      else pending.delete(target);
    }
    pump();
  }, {root:list}) : null;
  signal.addEventListener("abort", () => { observer?.disconnect(); jobs.clear(); pending.clear(); }, {once:true});
  function pump() {
    while (!signal.aborted && running < 2 && pending.size) {
      const holder = pending.values().next().value!;
      const hit = jobs.get(holder)!;
      pending.delete(holder);
      jobs.delete(holder);
      observer?.unobserve(holder);
      running++;
      void deps.render(hit.documentId, hit.target.blockId, signal, hit.target.line === undefined ? undefined : hit.source)
        .then(result => {
          if (!result || signal.aborted || !holder.isConnected) return;
          const shadow = holder.attachShadow({mode:"open"});
          const style = list.ownerDocument.createElement("style");
          style.textContent = ":host{--typst-math-fill:currentColor;--typst-math-stroke:currentColor} svg,math{display:block;max-width:100%;max-height:56px;margin:0!important}";
          shadow.append(style, result);
        }).catch(() => { /* Keep the plain source. */ }).finally(() => { running--; pump(); });
    }
  }
  return (holder: HTMLElement, hit: EquationMatch) => {
    jobs.set(holder, hit);
    if (observer) observer.observe(holder);
    else { pending.add(holder); pump(); }
  };
}

export function createEquationPicker(doc: Document, deps: Dependencies) {
  const motion = panelPopupMotion("typst-equation-picker");
  let recent: string[] = [];
  let dismiss: ReturnType<typeof mountToolPopup>["close"] | undefined;
  function open(origin: HTMLElement, documentId: string, protyle: unknown, repair?: HTMLElement, onPick?: Pick, replaceQuery = false) {
    const choose = onPick ?? pickerEdit(origin, documentId, protyle, repair, replaceQuery);
    if (!choose || !origin.isConnected) return false;
    dismiss?.(true);
    const copy = messages[currentLocale()];
    const modal = doc.createElement("dialog");
    modal.open = true;
    modal.setAttribute("aria-label", repair ? copy.repair : copy.insert);
    const style = doc.createElement("style");
    style.textContent = css;
    const header = doc.createElement("header");
    const input = doc.createElement("input");
    input.className = "b3-text-field";
    input.maxLength = 160;
    input.spellcheck = false;
    input.autocomplete = "off";
    input.placeholder = copy.query;
    input.setAttribute("aria-label", copy.query);
    input.setAttribute("role","combobox");
    input.setAttribute("aria-expanded","true");
    const cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.className = "b3-button b3-button--text";
    cancel.textContent = "×";
    cancel.setAttribute("aria-label", t("index.close"));
    header.append(input,cancel);
    const tabs = doc.createElement("nav");
    const list = doc.createElement("div");
    list.setAttribute("role","listbox");
    list.setAttribute("aria-label", copy.query);
    const footer = doc.createElement("footer");
    const status = doc.createElement("span");
    status.setAttribute("role","status");
    const more = doc.createElement("button");
    more.type = "button";
    more.hidden = true;
    footer.append(status,more);
    modal.append(style,header,tabs,list,footer);

    let scope: SearchScope = "workspace";
    let offset = 0, selected = -1;
    let loading = false, saving = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const handoff = new AbortController();
    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController;
    let preview: ReturnType<typeof previews>;
    const options: HTMLElement[] = [];
    const popup = mountToolPopup(modal,header,"picker",motion,origin,() => {
      clearTimeout(timer);
      clearTimeout(focusTimer);
      handoff.abort();
      controller?.abort();
      input.setAttribute("aria-expanded", "false");
      dismiss = undefined;
    });
    dismiss = popup.close;
    cancel.onclick = () => popup.close();
    list.id = modal.id + "-list";
    input.setAttribute("aria-controls",list.id);

    function active(index:number) {
      if (!options[index]) return;
      options[selected]?.setAttribute("aria-selected","false");
      selected = index;
      const option = options[index];
      input.setAttribute("aria-activedescendant", option.id);
      option.setAttribute("aria-selected","true");
      option.scrollIntoView({block:"nearest"});
    }
    async function confirm(hit: EquationMatch) {
      if (saving) return;
      saving = true;
      input.readOnly = true;
      status.textContent = copy.done;
      const {signal} = controller;
      try {
        const latest = await (deps.freshOutline ?? deps.outline)(hit.documentId, signal);
        if (signal.aborted) return;
        const target = latest?.ok && latest.targets.find(item => item.state === "unique" &&
          item.blockId === hit.target.blockId && item.label === hit.target.label &&
          item.line === hit.target.line && item.number === hit.target.number);
        if (!target || !origin.isConnected || !await choose?.(target, hit.documentId)) {
          status.textContent = copy.stale;
          return;
        }
        if (signal.aborted) return;
        recent = [target.blockId, ...recent.filter(id => id !== target.blockId)].slice(0,8);
        popup.close(false,false);
      } catch { status.textContent = copy.error; }
      finally { saving = false; input.readOnly = false; }
    }

    async function load() {
      if (loading || saving) return;
      const {signal} = controller;
      loading = true;
      more.hidden = true;
      status.textContent = copy.loading;
      try {
        const query = input.value.trim();
        const page = await searchEquations(deps,{scope,documentId,query,offset,recent},signal);
        if (signal.aborted) return;
        offset = page.offset;
        let section = list.lastElementChild?.getAttribute("data-section");
        for (const hit of page.matches) {
          const {target,source,path} = hit;
          if (!query) {
            const category = recent.includes(target.blockId) ? "recent" : "edited";
            if (section !== category) {
              const group = doc.createElement("small");
              group.textContent = copy[category];
              list.append(group);
              section = category;
            }
          }
          const option = doc.createElement("div");
          const number = doc.createElement("b");
          const math = doc.createElement("span");
          const detail = doc.createElement("small");
          const index = options.length;
          option.id = list.id + "-" + index;
          option.setAttribute("role","option");
          option.setAttribute("aria-selected","false");
          if (section) option.dataset.section = section;
          number.textContent = formatEquationNumber(target.number);
          math.textContent = source;
          detail.textContent = path + "  " + target.label;
          option.title = detail.textContent + "\n" + source;
          option.setAttribute("aria-label", number.textContent + " " + detail.textContent + " " + source);
          option.append(number, math, detail);
          option.onclick = () => void confirm(hit);
          options.push(option);
          list.append(option);
          preview(math, hit);
        }
        if (selected < 0) active(0);
        more.hidden = !page.more;
        more.textContent = copy.more;
        status.textContent = page.unavailable ? copy.partial : options.length ? copy.hint : copy.empty;
      } catch {
        if (signal.aborted) return;
        status.textContent = copy.error;
        more.textContent = copy.retry;
        more.hidden = false;
      } finally {
        if (!signal.aborted) { loading = false; popup.refresh(); }
      }
    }

    function refresh(delay = 0) {
      clearTimeout(timer);
      controller?.abort();
      controller = new AbortController();
      list.replaceChildren();
      input.removeAttribute("aria-activedescendant");
      preview = previews(list, deps, controller.signal);
      options.length = offset = 0;
      selected = -1;
      loading = false;
      more.hidden = true;
      status.textContent = copy.loading;
      if (delay) timer = setTimeout(load, delay);
      else void load();
    }
    more.onclick = () => { input.focus(); void load(); };
    for (const key of ["document","notebook","workspace"] as const) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = copy[key];
      button.dataset.scope = key;
      button.setAttribute("aria-pressed", String(key === scope));
      button.onclick = () => {
        if (saving) return;
        input.focus();
        if (scope === key) return;
        scope = key;
        for (const item of tabs.children) item.setAttribute("aria-pressed", String(item === button));
        refresh();
      };
      tabs.append(button);
    }
    input.oninput = event => { if (!(event as InputEvent).isComposing) refresh(150); };
    input.addEventListener("compositionend", () => refresh(150));
    input.onkeydown = e => {
      if (e.isComposing || !["ArrowUp","ArrowDown","Enter"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (saving) return;
      if (e.key === "Enter") {
        if (options[selected]) options[selected].click();
        else if (!more.hidden) more.click();
      } else if (e.key === "ArrowDown" && selected === options.length - 1 && !more.hidden) {
        void load();
      } else if (options.length) active((selected + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    };
    input.focus({preventScroll:true});
    // SiYuan can restore focus asynchronously after the hint closes. Only
    // reclaim it from this editor, before the user interacts with the picker.
    if (repair || replaceQuery) {
      const root = origin.closest(".protyle-wysiwyg");
      const {signal} = handoff;
      const restore = () => {
        if (!signal.aborted && (root?.contains(doc.activeElement) || doc.activeElement === doc.body)) {
          input.focus({preventScroll:true});
        }
      };
      const stop = () => handoff.abort();
      doc.addEventListener("pointerdown", stop, {capture:true,signal});
      doc.addEventListener("keydown", stop, {capture:true,signal});
      root?.addEventListener("focusin", () => queueMicrotask(restore), {signal});
      queueMicrotask(restore);
      focusTimer = setTimeout(stop, 1000);
    }
    refresh();
    return true;
  }
  return {open, dispose() { dismiss?.(true); motion.reset(); recent = []; }};
}

// Let SiYuan handle (( normally. Only claim the following = when an editable
// paragraph has a live host and the picker successfully captured the query.
export function equationShortcut(doc: Document, hosts: WeakMap<Element, unknown>,
  open: (host: unknown) => boolean) {
  const before = (event: InputEvent) => {
    if (event.defaultPrevented || !event.cancelable || event.isComposing ||
        event.inputType !== "insertText" || event.data !== "=") return;
    const selection = doc.getSelection();
    const node = selection?.focusNode;
    const parent = node?.parentElement;
    if (!selection?.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE ||
        !parent || parent.closest('[data-type~="code"],[data-type~="block-ref"],[data-type~="inline-math"],[contenteditable=false]')) return;
    const end = selection.focusOffset;
    if (end < 2 || node.textContent?.slice(end - 2,end) !== "((") return;
    const root = parent.closest(".protyle-wysiwyg");
    const host = root && hosts.get(root);
    if (!host || !root.contains(event.target as Node) || !parent.closest('[data-type="NodeParagraph"],[data-type="NodeHeading"]')) return;
    selection.setBaseAndExtent(node,end-2,node,end);
    if (!open(host)) { selection.collapse(node,end); return; }
    event.preventDefault();
    event.stopPropagation();
    const hint = (host as {hint?:{element?:HTMLElement;timeId?:number}}).hint;
    if (hint?.timeId !== undefined) doc.defaultView?.clearTimeout(hint.timeId);
    hint?.element?.classList.add("fn__none");
  };
  doc.addEventListener("beforeinput",before,true);
  return () => doc.removeEventListener("beforeinput",before,true);
}
