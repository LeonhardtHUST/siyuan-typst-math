import { animatePanelIn, animatePanelOut } from "./panel-motion.ts";
import { currentLocale } from "../i18n/index.ts";

type Options = { matchCase: boolean; wholeWord: boolean; regex: boolean };
type Hit = RegExpExecArray;

// matchAll also advances past zero-length matches by a full Unicode character.
// Token boundaries include Unicode letters, combining marks and underscores.
export function formulaMatches(source: string, query: string, options: Options): Hit[] {
  if (!query) return [];
  const escaped = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const word = "[\\p{L}\\p{M}\\p{N}_]";
  const expression = options.wholeWord ? `(?<!${word})(?:${escaped})(?!${word})` : escaped;
  return Array.from(source.matchAll(new RegExp(expression, options.matchCase ? "gmu" : "gimu")));
}

function substitute(hit: Hit, replacement: string): string {
  return replacement.replace(/\\[nrt\\]|\$(?:[$&]|\d\d?|<([^>]+)>)/g, (token: string, name?: string) => {
    if (name !== undefined) return hit.groups ? hit.groups[name] ?? "" : token;
    switch (token) {
      case "\\n": return "\n";
      case "\\t": return "\t";
      case "\\r": return "\r";
      case "\\\\": return "\\";
      case "$$": return "$";
      case "$&": return hit[0];
    }
    const n = Number(token.slice(1));
    if (n < hit.length) return hit[n] ?? "";
    if (token.length === 3 && Number(token[1]) < hit.length) return (hit[Number(token[1])] ?? "") + token[2];
    return token;
  });
}

// Replace one contiguous range, even for "replace all", so the browser records
// one undo item and SiYuan receives only one source update.
export function formulaReplacement(hits: Hit[], replacement: string, regex: boolean) {
  const from = hits[0].index;
  let to = from;
  const parts: string[] = [];
  for (const hit of hits) {
    parts.push(hit.input.slice(to, hit.index), regex ? substitute(hit, replacement) : replacement);
    to = hit.index + hit[0].length;
  }
  return { from, to, text: parts.join("").replace(/\r\n?/g, "\n") };
}

let serial = 0;
const css = `
.typst-find-widget {
  position:absolute;z-index:12;inset-inline-end:0;box-sizing:border-box;
  width:min(448px,100%,calc(100vw - 16px));display:flex;align-items:stretch;
  background:var(--b3-theme-background,#fff);color:var(--b3-theme-on-background,#242629);
  padding:5px;gap:3px;border:1px solid var(--b3-theme-surface-lighter,#aaa5);
  border-radius:7px;box-shadow:var(--b3-dialog-shadow,0 4px 20px #0003);
  font:13px/1.4 var(--b3-font-family,system-ui);container-type:inline-size;
}
.typst-find-widget [hidden] { display:none !important }
.typst-find-widget .tf-body { flex:1;min-width:0 }
.typst-find-widget .tf-row { display:flex;align-items:center;gap:2px;flex-wrap:wrap }
.typst-find-widget .tf-row + .tf-row { margin-top:5px }
.typst-find-widget .tf-field {
  display:flex;align-items:center;padding:2px;flex:1;min-width:0;
  background:var(--b3-theme-surface,#8881);border:1px solid transparent;border-radius:4px;
}
.typst-find-widget .tf-field:focus-within { border-color:var(--b3-theme-primary,#4179d8) }
.typst-find-widget .tf-field:has([aria-invalid=true]) { border-color:var(--b3-theme-error,#bb4444) }
.typst-find-widget input {
  flex:1;min-width:0;padding:0 5px;background:transparent;border:none;outline:none;
  color:inherit;font:inherit;line-height:24px;
}
.typst-find-widget button {
  color:inherit;cursor:pointer;background:none;border:0;display:inline-flex;align-items:center;
  justify-content:center;height:24px;width:24px;padding:0;border-radius:4px;font:inherit;
}
.typst-find-widget button:hover:not(:disabled) { background:var(--b3-list-hover,#8882) }
.typst-find-widget button[aria-pressed=true] { background:var(--b3-theme-primary-lightest,#3975cf20);color:var(--b3-theme-primary,#4179d8);box-shadow:inset 0 0 0 1px currentColor }
.typst-find-widget button:disabled { opacity:.42;cursor:default }
.typst-find-widget button:focus-visible { outline:1px solid var(--b3-theme-primary,#4179d8) }
.typst-find-widget [data-find-action=toggle] { height:auto;width:17px }
.typst-find-widget [data-find-action=toggle][aria-expanded=true] svg { transform:rotate(90deg) }
.typst-find-widget [data-find-action=word] { text-decoration:underline;text-underline-offset:3px }
.typst-find-widget [data-find-action=count] { min-width:54px;text-align:center;font-size:12px }
.typst-find-widget [data-empty] { color:var(--b3-theme-error,#bb4444) }
@container (max-width:345px) {
  .typst-find-widget .tf-row:first-child .tf-field { flex-basis:100% }
  .typst-find-widget .tf-row { justify-content:flex-end }
}
`;

export function installFormulaFind(panel: Element, box: HTMLTextAreaElement, onVisibility?: (open: boolean) => void) {
  let finishExit: (() => void) | undefined;
  let widget: ReturnType<typeof mount> | undefined;
  let disposed = false;
  function mount() {
    const doc = box.ownerDocument;
    const win = doc.defaultView!;
    const abort = new win.AbortController();
    const signal = abort.signal;
    const zh = currentLocale() === "zh_CN";
    const label = (cn: string, en: string) => zh ? cn : en;
    const key = "typst-match-" + ++serial;
    const root = doc.createElement("div");
    root.className = "typst-find-widget";
    root.setAttribute("data-typst-find", "");
    const motion = () => typeof root.animate === "function" && !win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let entrance: Animation | undefined;
    root.setAttribute("role", "search");
    root.setAttribute("aria-label", label("公式查找与替换", "Find and replace in formula"));
    const style = doc.createElement("style");
    style.textContent = css + `
      ::highlight(${key}) { background-color: rgba(240,162,28,.28) }
      ::highlight(${key}-current) { background-color: rgba(65,148,255,.46) }
    `;
    root.append(style);
    const group = (parent: HTMLElement, kind: string) => {
      const node = doc.createElement("div");
      node.className = "tf-" + kind;
      parent.append(node);
      return node;
    };
    const button = (parent: HTMLElement, action: string, title: string, icon: string, run: () => void) => {
      const b = doc.createElement("button");
      b.type = "button";
      b.dataset.findAction = action;
      b.title = title;
      b.setAttribute("aria-label", title);
      if (icon.startsWith("M")) {
        const ns = "http://www.w3.org/2000/svg";
        const svg = doc.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 16 16");
        svg.setAttribute("width", "16");
        svg.setAttribute("height", "16");
        svg.setAttribute("aria-hidden", "true");
        const path = doc.createElementNS(ns, "path");
        path.setAttribute("d", icon);
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", "currentColor");
        path.setAttribute("stroke-width", "1.35");
        path.setAttribute("stroke-linejoin", "round");
        path.setAttribute("stroke-linecap", "round");
        svg.append(path);
        b.append(svg);
      } else b.textContent = icon;
      b.onmousedown = e => e.preventDefault();
      b.onclick = e => { e.stopPropagation(); if (!composing && !signal.aborted) run(); };
      parent.append(b);
      return b;
    };
    const input = (host: HTMLElement, action: string, name: string) => {
      const field = doc.createElement("input");
      field.dataset.findAction = action;
      field.placeholder = name;
      field.autocomplete = "off";
      field.spellcheck = false;
      field.setAttribute("aria-label", name);
      host.append(field);
      return field;
    };
    const options: Options = { matchCase: false, wholeWord: false, regex: false };
    let hits: Hit[] = [];
    let current = -1;
    let anchor = 0;
    let composing = false;
    let editing = false;
    const toggle = button(root, "toggle", label("切换替换", "Toggle replace"), "M6 3l5 5-5 5", () => {
      showReplace(second.hidden);
      (second.hidden ? query : replacement).focus();
    });
    const body = group(root, "body");
    const first = group(body, "row");
    const search = group(first, "field");
    const query = input(search, "query", label("查找", "Find"));
    function option(id: string, name: keyof Options, title: string, icon: string) {
      const b = button(search, id, title, icon, () => {
        options[name] = !options[name];
        b.setAttribute("aria-pressed", String(options[name]));
        update(anchor);
      });
      b.setAttribute("aria-pressed", "false");
    }
    option("case", "matchCase", label("区分大小写", "Match case"), "Aa");
    option("word", "wholeWord", label("全词匹配", "Match whole word"), "ab");
    option("regex", "regex", label("使用正则表达式", "Use regular expression"), ".*");
    const count = doc.createElement("span");
    count.dataset.findAction = "count";
    count.setAttribute("role", "status");
    first.append(count);
    const prev = button(first, "previous", label("上一个", "Previous") + " (Shift+Enter)", "M8 14V2m-5 5 5-5 5 5", () => move(-1));
    const next = button(first, "next", label("下一个", "Next") + " (Enter)", "M8 2v12m-5-5 5 5 5-5", () => move(1));
    button(first, "close", label("关闭", "Close") + " (Esc)", "M3 3l10 10M3 13 13 3", close);
    const second = group(body, "row");
    const replacement = input(group(second, "field"), "replacement", label("替换", "Replace"));
    const replace = button(second, "replace", label("替换", "Replace") + " (Enter)", "M2 3h5v4H2zM4 9v3h4m-2-2 2 2-2 2M10 10h4v4h-4z", () => apply(false));
    const all = button(second, "replace-all", label("全部替换", "Replace all"), "M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM10 10h4v4h-4z", () => apply(true));

    function position() {
      const rect = panel.getBoundingClientRect();
      const above = win.innerHeight - rect.bottom < root.offsetHeight + 8 && rect.top > root.offsetHeight + 8;
      root.style.top = above ? "auto" : "calc(100% + 4px)";
      root.style.bottom = above ? "calc(100% + 4px)" : "auto";
    }
    function showReplace(show: boolean) {
      second.hidden = !show;
      toggle.setAttribute("aria-expanded", String(show));
      position();
    }
    const registry = win.Highlight && win.CSS?.highlights;
    function clear() {
      registry?.delete(key);
      registry?.delete(key + "-current");
    }

    // The syntax overlay paints the visible text. Work with its existing text
    // nodes instead of changing token markup, diagnostics or the textarea.
    function paint(reveal: boolean) {
      clear();
      count.textContent = hits.length ? `${current + 1} / ${hits.length}`
        : query.getAttribute("aria-invalid") === "true" ? label("正则错误", "Invalid regex")
        : query.value ? label("无结果", "No results") : "";
      count.toggleAttribute("data-empty", !!query.value && !hits.length);
      next.disabled = prev.disabled = !hits.length;
      replace.disabled = all.disabled = !hits.length || box.readOnly || box.disabled;
      if (reveal && current >= 0) {
        const hit = hits[current];
        box.setSelectionRange(hit.index, hit.index + hit[0].length);
      }
      const overlay = box.parentElement?.querySelector<HTMLElement>("pre[data-typst-highlight]");
      if (!overlay || !hits.length) return;
      const walker = doc.createTreeWalker(overlay, win.NodeFilter.SHOW_TEXT);
      let text = walker.nextNode();
      let offset = 0;
      const point = (index: number) => {
        while (text && offset + text.nodeValue!.length < index) {
          offset += text.nodeValue!.length;
          text = walker.nextNode();
        }
        return text && { node: text, offset: index - offset };
      };
      const rest = registry && new win.Highlight();
      for (const [i, hit] of hits.entries()) {
        if (i !== current && (!rest || i >= 1000)) continue;
        const start = point(hit.index);
        const end = point(hit.index + hit[0].length);
        if (!start || !end) break;
        const range = doc.createRange();
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset);
        if (i !== current) rest?.add(range);
        else {
          registry?.set(key + "-current", new win.Highlight(range));
          if (reveal) {
            const bounds = range.getBoundingClientRect();
            const pane = box.closest<HTMLElement>(".protyle-util__scroll");
            for (const scroll of [box, pane]) {
              if (!scroll) continue;
              const outer = scroll.getBoundingClientRect();
              if (bounds.top < outer.top || bounds.bottom > outer.bottom) scroll.scrollTop += bounds.top - outer.top - outer.height / 2;
              if (bounds.left < outer.left || bounds.right > outer.right) scroll.scrollLeft += bounds.left - outer.left - outer.width / 2;
            }
          }
        }
      }
      if (rest) registry.set(key, rest);
    }

    function update(at: number, reveal = true) {
      try {
        hits = formulaMatches(box.value, query.value, options);
        query.removeAttribute("aria-invalid");
      } catch {
        hits = [];
        query.setAttribute("aria-invalid", "true");
      }
      current = hits.findIndex(hit => hit.index >= at);
      if (current < 0 && hits.length) current = 0;
      paint(reveal);
    }
    function move(delta: number) {
      if (!hits.length) return;
      current = (current + delta + hits.length) % hits.length;
      anchor = hits[current].index;
      paint(true);
    }
    function apply(every: boolean) {
      if (box.disabled || box.readOnly || !box.isConnected || !hits.length || composing) return;
      const source = box.value;
      if (source !== hits[0].input) { update(box.selectionStart); return; }
      const { from, to, text } = formulaReplacement(every ? hits : [hits[current]], replacement.value, options.regex);
      const focus = doc.activeElement;
      box.focus({ preventScroll: true });
      if (signal.aborted || doc.activeElement !== box || box.value !== source) return;
      editing = true;
      try {
        box.setSelectionRange(from, to);
        if (source.slice(from, to) !== text) {
          // Chromium emits one input per line break for a single insertText.
          // Keep native undo, but never feed partial formulas to the compiler.
          const multiline = text.includes("\n");
          const collect = (e: Event) => {
            if (e.target === box) e.stopImmediatePropagation();
          };
          if (multiline) panel.addEventListener("input", collect, true);
          try { doc.execCommand?.(text ? "insertText" : "delete", false, text); }
          catch { /* Fall back to setRangeText if the command left the source untouched. */ }
          finally { if (multiline) panel.removeEventListener("input", collect, true); }
          const manual = box.value === source;
          if (manual) box.setRangeText(text, from, to, "end");
          if (manual || multiline) box.dispatchEvent(new win.Event("input", { bubbles: true }));
        }
      } finally {
        editing = false;
      }
      if (signal.aborted) return;
      if (focus instanceof win.HTMLElement && root.contains(focus)) focus.focus({ preventScroll: true });
      anchor = from + text.length + (from === to ? 1 : 0);
      update(anchor);
    }
    function close() {
      if (signal.aborted) return;
      dispose(true);
      if (box.isConnected) box.focus({ preventScroll: true });
    }
    function dispose(animate = false) {
      abort.abort();
      watcher?.disconnect();
      resize?.disconnect();
      clear();
      widget = undefined;
      onVisibility?.(false);
      if (!animate || !motion()) {
        entrance?.cancel();
        root.remove();
        return;
      }
      // End interaction immediately. A rapid reopen retires this exact node
      // before mounting the next widget, even if finish events arrive late.
      root.inert = true;
      root.removeAttribute("data-typst-find");
      root.setAttribute("aria-hidden", "true");
      root.style.pointerEvents = "none";
      try {
        const { opacity, transform } = win.getComputedStyle(root);
        entrance?.cancel();
        const exit = animatePanelOut(root, "typst-find-close", { opacity, transform });
        const finish = () => {
          if (finishExit !== finish) return;
          finishExit = undefined;
          win.clearTimeout(timer);
          exit.onfinish = null;
          exit.cancel();
          root.remove();
        };
        const timer = win.setTimeout(finish, 220);
        finishExit = exit.onfinish = finish;
      } catch { root.remove(); }
    }
    const watcher = win.MutationObserver && new win.MutationObserver(position);
    watcher?.observe(panel, { attributes: true, attributeFilter: ["style"] });
    const resize = win.ResizeObserver && new win.ResizeObserver(position);
    resize?.observe(root);
    win.addEventListener("resize", position, { signal });
    root.addEventListener("compositionstart", () => { composing = true; });
    root.addEventListener("compositionend", () => { composing = false; update(anchor); });
    query.oninput = () => { if (!composing) update(anchor); };
    root.onkeydown = e => {
      e.stopPropagation();
      if (e.isComposing || composing) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "F3") { e.preventDefault(); move(e.shiftKey ? -1 : 1); }
      else if (e.key === "Enter" && (e.target === query || e.target === replacement)) {
        e.preventDefault();
        if (!second.hidden && (e.ctrlKey || e.metaKey) && e.altKey) apply(true);
        else if (e.target === replacement) apply(false);
        else move(e.shiftKey ? -1 : 1);
      }
    };
    box.addEventListener("input", e => {
      if (editing || (e as InputEvent).isComposing) return;
      anchor = box.selectionStart;
      update(anchor, false);
    }, { signal });
    panel.append(root);
    if (motion()) {
      try { entrance = animatePanelIn(root, "typst-find-open"); }
      catch { /* Opening still works without Web Animations. */ }
    }
    return {
      show(withReplace: boolean) {
        if (doc.activeElement === box || !query.value) {
          const selected = box.value.slice(box.selectionStart, box.selectionEnd);
          if (selected && !selected.includes("\n")) query.value = selected;
          anchor = box.selectionStart;
        }
        showReplace(withReplace);
        query.focus({ preventScroll: true });
        query.select();
        update(anchor);
      },
      close, dispose,
    };
  }
  return {
    open(replace: boolean) {
      if (disposed || !box.isConnected || !panel.contains(box)) return;
      if (!widget) {
        finishExit?.();
        widget = mount();
        onVisibility?.(true);
      }
      widget.show(replace);
    },
    close() { if (!widget) return false; widget.close(); return true; },
    dispose() { disposed = true; finishExit?.(); widget?.dispose(); },
  };
}
