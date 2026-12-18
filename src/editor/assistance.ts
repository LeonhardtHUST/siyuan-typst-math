import { editorCaretRange, revealEditorCaret } from "./editor-caret.ts";
import { installEditorStatus } from "./editor-status.ts";
import { installFoldMotion } from "./fold-motion.ts";
import { foldGroups, installGutter } from "./ide-gutter.ts";
import { installNumberInlays } from "./number-inlays.ts";
import { drawFoldView } from "./fold-view.ts";
import { scrollHover } from "./hover-scroll.ts";
import { docsActionHint, fillHelpCard, matchesDocsTrigger, type HelpRenderer } from "./help-card.ts";
import { currentLocale, t } from "../i18n/index.ts";
import { motionDuration } from "./motion.ts";
import { animatePanelIn, animatePanelOut } from "./panel-motion.ts";
import { editorViewport } from "./panel-viewport.ts";
import { resolveDiagnosticTargets } from "../features/formula-editor/diagnostics.ts";
import { resolveEditorTypstDraft } from "../features/formula-editor/preview-source.ts";
import type { EditorSettings } from "../features/settings/editor-settings.ts";
import type { CompileDiagnostic } from "../renderer/compile-outcome.ts";
import { beautifyMath, checkMath, installCorrection, isMathText, type MathIssue } from "./correction.ts";
import { lookupMathHelp, mathScanBudget, suggestMathSpelling, type MathToken } from "./math-language.ts";

export type AssistanceOptions = {
  read: () => EditorSettings;
  preferred: (word: string) => string;
  renderExample?: HelpRenderer;
  validate?: (element: HTMLElement, body: string, signal: AbortSignal) => Promise<readonly CompileDiagnostic[] | null>;
};

const severityColor = {
  info: "var(--b3-theme-primary, #4285cc)",
  warning: "var(--b3-theme-warning, #d18b16)",
  error: "var(--b3-theme-error, #e25555)",
};
const palette = ["#9b67d6", "#168e91", "#d18722", "#507ddb", "#cb5786"];

const formatRulesCss = `
.typst-format-rules {
  width: min(262px, calc(90vw - 12px));
  max-width: 100%;
  text-align: start;
  font: 13px/1.5 var(--b3-font-family, system-ui);
}
.typst-format-rules > header {
  padding: 4px 8px 7px;
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--b3-theme-on-surface, currentColor);
  border-bottom: 1px solid var(--b3-border-color, #8883);
}
.typst-format-rules > button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 36px;
  padding: 6px 8px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  text-align: inherit;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.typst-format-rules > button:hover { background: var(--b3-list-hover, #8882); }
.typst-format-rules > button:focus-visible { outline: 2px solid var(--b3-theme-primary, #4285cc); outline-offset: -2px; }
.typst-format-rules [role=switch] > span {
  flex: none;
  width: 28px;
  padding: 2px;
  box-sizing: border-box;
  border-radius: 10px;
  background: var(--b3-theme-on-surface-light, #999);
}
.typst-format-rules [role=switch] > span::before {
  content: "";
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px #0002;
}
.typst-format-rules [aria-checked=true] > span { background: var(--b3-theme-primary, #4285cc); }
.typst-format-rules [aria-checked=true] > span::before { transform: translateX(12px); }
@media (prefers-reduced-motion: no-preference) {
  .typst-format-rules [role=switch] > span,
  .typst-format-rules [role=switch] > span::before {
    transition-duration: calc(120ms * var(--typst-motion-factor, 1));
    transition-timing-function: cubic-bezier(.2, 0, 0, 1);
  }
  .typst-format-rules [role=switch] > span { transition-property: background-color; }
  .typst-format-rules [role=switch] > span::before { transition-property: transform; }
}
`;

export function compilerIssues(body: string, offset: number, diagnostics: readonly CompileDiagnostic[]): MathIssue[] {
  return diagnostics.filter(d => d.origin === "user" && d.userRange).slice(0, 100).map(d => {
    const [{ from, to }] = resolveDiagnosticTargets(body, [{ message: d.message, range: d.userRange! }]);
    const next = from + (body.codePointAt(from)! > 0xffff ? 2 : 1);
    const fix = d.severity === "error" && /unknown variable/i.test(d.message) && !isMathText(body, from)
      ? suggestMathSpelling(body.slice(from, to)) : undefined;
    return { fix, start: from + offset, end: Math.min(body.length, Math.max(next, to)) + offset,
      severity: d.severity, message: d.message };
  });
}

export function bracketPairs(tokens: readonly MathToken[]) {
  const pairs = new Map<number, { end: number; depth: number }>();
  const stack: MathToken[] = [];
  for (const token of tokens) {
    if (token.kind !== "bracket") continue;
    if ("([{".includes(token.text)) stack.push(token);
    else {
      const open = stack.pop();
      if (open && "([{".indexOf(open.text) === ")]}".indexOf(token.text)) {
        pairs.set(open.from, { end: token.from, depth: stack.length });
      }
    }
  }
  return pairs;
}

export function installAssistance(
  box: HTMLTextAreaElement, overlay: HTMLElement, panel: Element,
  options: AssistanceOptions, isTypst: () => boolean, closeSuggestions: () => void,
  element: HTMLElement, refresh: () => void,
) {
  const doc = box.ownerDocument;
  const win = doc.defaultView!;
  const controller = new win.AbortController();
  const signal = controller.signal;
  const read = options.read;
  const zh = currentLocale() === "zh_CN";
  const label = (cn: string, en: string) => zh ? cn : en;
  const level = { error: label("错误", "Error"), warning: label("警告", "Warning"), info: label("提示", "Info") };
  const math = () => isTypst() && !box.value.startsWith("\\traw{");
  const stopCorrection = installCorrection(box, () => ({
    autoCorrect: math() && read().autoCorrect, repeatUndo: read().repeatUndo,
  }));
  const anchor = panel.querySelector('[data-type="export"]') ?? panel.querySelector('[data-type="refresh"]');
  const toolbar = anchor?.parentElement ?? panel;
  const controls = doc.createElement("span");
  controls.className = "typst-assist-controls";
  controls.style.cssText = "display:inline-flex;align-items:center;gap:4px;margin-inline-end:6px";
  toolbar.insertBefore(controls, anchor);
  const popup = doc.createElement("div");
  popup.className = "typst-assist-popup";
  popup.tabIndex = -1;
  popup.style.cssText = "position:fixed;z-index:10001;background:var(--b3-theme-background,#fff);color:var(--b3-theme-on-background,#333);box-shadow:var(--b3-dialog-shadow,0 3px 18px #0003);padding:6px;border-radius:7px;box-sizing:border-box;width:max-content;overflow:auto;overscroll-behavior:contain;line-height:1.55;font-size:13px;white-space:normal;overflow-wrap:anywhere";
  popup.hidden = true;
  panel.appendChild(popup);
  let mode = "";
  let timer = 0;
  let hovered: HTMLElement | null = null;
  let modified = false;
  let modifiers = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  let hoverSettings = "";
  let helpRender: AbortController | undefined;
  let entrance: Animation | undefined;
  let departure: Animation | undefined;
  let departing: HTMLElement | undefined;
  let departureTimer = 0;
  const originalCursor = box.style.cursor;
  const wheel = (event: WheelEvent) => scrollHover(event, popup);
  let triggered = false;
  let composing = false;
  let issues: MathIssue[] = [];
  let source = "";
  let pairs = bracketPairs([]);
  let groups = foldGroups(source, pairs);
  const rules = { spaces: true, lines: true };
  const folded = doc.createElement("div");
  folded.className = "typst-assist-folded";
  folded.hidden = true;
  folded.style.cssText = "position:absolute;inset:0;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;z-index:2;background:var(--typst-editor-background,var(--b3-theme-background,#fff));color:var(--typst-editor-foreground,inherit);padding:8px;cursor:text";
  box.parentElement!.appendChild(folded);

  const motionEnabled = () => motionDuration(1, win) > 0
    && typeof popup.animate === "function";
  function clearMotion() {
    win.clearTimeout(departureTimer);
    entrance?.cancel();
    entrance = undefined;
    if (departure) {
      departure.onfinish = null;
      departure.cancel();
      departure = undefined;
    }
    departing?.remove();
    departing = undefined;
  }
  function hide() {
    win.clearTimeout(timer);
    win.removeEventListener("wheel", wheel, true);
    if ((mode === "help" || mode === "rules" || mode === "menu" || mode === "issues") && !popup.hidden && !signal.aborted && motionEnabled()) {
      // Keep only an inert visual copy for the exit. The live card closes and
      // cancels compilation immediately, just like the editor closes its input.
      const style = win.getComputedStyle(popup);
      const start = { opacity: style.opacity, transform: style.transform };
      clearMotion();
      departing = popup.cloneNode(true) as HTMLElement;
      departing.className = "typst-assist-exit";
      departing.setAttribute("aria-hidden", "true");
      departing.inert = true;
      departing.style.pointerEvents = "none";
      departing.style.boxSizing = "border-box";
      departing.style.width = popup.offsetWidth + "px";
      panel.appendChild(departing);
      departing.scrollTop = popup.scrollTop;
      try {
        departure = animatePanelOut(departing, `typst-${mode}-close`, start);
        departure.onfinish = clearMotion;
        departureTimer = win.setTimeout(clearMotion, motionDuration(140, win) + 80);
      } catch { clearMotion(); }
    }
    if (mode === "issues") issueButton.setAttribute("aria-expanded", "false");
    mode = "";
    editMenu.setAttribute("aria-expanded", "false");
    helpRender?.abort();
    helpRender = undefined;
    popup.hidden = true;
    popup.removeAttribute("aria-label");
    popup.replaceChildren();
  }
  function resetHover() {
    box.style.cursor = originalCursor;
    hovered = null;
    win.clearTimeout(timer);
    if (mode === "help") hide();
  }
  function place(x: number, y: number) {
    const view = editorViewport(win);
    popup.style.maxWidth = Math.min(380, view.width) + "px";
    popup.style.maxHeight = Math.min(win.innerHeight * .45, view.height) + "px";
    popup.style.left = Math.max(view.left, Math.min(x, view.right - popup.offsetWidth)) + "px";
    popup.style.top = Math.max(view.top, Math.min(y, view.bottom - popup.offsetHeight)) + "px";
  }
  function adjustPopup() {
    if (!popup.hidden) place(popup.offsetLeft, popup.offsetTop);
  }
  win.visualViewport?.addEventListener("resize", adjustPopup, { signal });
  win.visualViewport?.addEventListener("scroll", adjustPopup, { signal });
  win.addEventListener("resize", adjustPopup, { signal });
  function show(kind: string, x: number, y: number) {
    const opening = mode !== kind || popup.hidden;
    if (opening) clearMotion();
    mode = kind;
    if (kind === "help") win.addEventListener("wheel", wheel, { signal, capture: true, passive: false });
    popup.hidden = false;
    popup.setAttribute("role", kind === "help" ? "tooltip" : kind === "menu" ? "menu" : "group");
    place(x, y);
    if (opening && (kind === "help" || kind === "rules" || kind === "menu" || kind === "issues") && motionEnabled()) {
      try {
        entrance = animatePanelIn(popup, `typst-${kind}-open`);
      } catch { /* Motion is optional; the card remains usable. */ }
    }
  }
  function button(host: HTMLElement, title: string, action: () => void, icon?: string) {
    const b = doc.createElement("button");
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    if (icon) b.className = "block__icon block__icon--show";
    else if (host !== folded) b.className = "b3-menu__item";
    b.style.cssText = icon ? "flex:none;gap:3px;width:auto" : "text-align:start;white-space:normal;height:auto;min-height:28px;width:100%;line-height:1.5";
    if (icon && doc.getElementById(icon)) {
      const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      const use = doc.createElementNS(svg.namespaceURI!, "use");
      use.setAttribute("href", "#" + icon);
      svg.appendChild(use);
      svg.setAttribute("width", "16");
      svg.setAttribute("height", "16");
      b.append(svg);
    } else b.textContent = title;
    b.onmousedown = e => e.preventDefault();
    b.onclick = e => { e.preventDefault(); e.stopPropagation(); action(); };
    host.append(b);
    return b;
  }
  function replace(from: number, to: number, text: string) {
    hide();
    if (signal.aborted || composing || box.disabled || box.readOnly || !box.isConnected || box.value !== source) return;
    box.focus();
    if (source !== box.value || doc.activeElement !== box) return;
    box.setSelectionRange(from, to);
    const before = source;
    if (!doc.execCommand?.(text ? "insertText" : "delete", false, text) && box.value === before) {
      box.setRangeText(text, from, to, "end");
      box.dispatchEvent(new win.Event("input", { bubbles: true }));
    }
    closeSuggestions();
  }
  function format() {
    if (!math()) return;
    const next = beautifyMath(source, rules);
    if (next !== source) replace(0, source.length, next);
    else {
      const fromMenu = mode === "menu";
      hide();
      if (fromMenu) box.focus({ preventScroll: true });
    }
  }
  const formatTitle = t("settings.editor.toolbar.format");
  const rulesTitle = label("代码美化规则", "Code formatting rules");
  const formatButton = button(controls, formatTitle, format, "iconCode");
  formatButton.setAttribute("data-typst-assist-action", "format");
  formatButton.title += label("（右键选择规则）", " (right-click for rules)");
  function formatRules(x: number, y: number) {
    hide();
    const style = doc.createElement("style");
    style.textContent = formatRulesCss;
    const group = doc.createElement("div");
    group.className = "typst-format-rules";
    const heading = doc.createElement("header");
    heading.textContent = rulesTitle;
    group.append(heading);
    popup.append(style, group);
    for (const [key, title] of [
      ["spaces", label("调整运算符和分隔符间距", "Space operators and separators")],
      ["lines", label("显式换行符后另起一行", "Start a new line after explicit breaks")],
    ] as const) {
      const item = doc.createElement("button");
      item.type = "button";
      item.dataset.typstFormatRule = key;
      item.setAttribute("role", "switch");
      item.setAttribute("aria-checked", String(rules[key]));
      item.append(title, doc.createElement("span"));
      item.onclick = e => {
        e.stopPropagation();
        rules[key] = !rules[key];
        item.setAttribute("aria-checked", String(rules[key]));
      };
      group.append(item);
    }
    show("rules", x, y);
    popup.setAttribute("aria-label", rulesTitle);
    group.querySelector("button")?.focus({ preventScroll: true });
  }

  const collapsed = new Set<number>();
  const inlays = installNumberInlays(box, overlay, signal);
  const foldMotion = installFoldMotion(overlay, folded, signal);
  const gutter = installGutter(box, overlay, folded, panel, element, signal, toggleRanges, unfold, zh);
  function refreshGutter() {
    gutter({source, pairs, collapsed, groups, math: math()});
  }
  function unfold() {
    foldMotion.clear();
    folded.hidden = true;
    folded.replaceChildren();
    collapsed.clear();
    syncFoldButton();
    refreshGutter();
  }
  function syncLayout() {
    const style = win.getComputedStyle(box);
    folded.style.whiteSpace = box.wrap === "off" ? "pre" : "pre-wrap";
    folded.style.overflowWrap = box.wrap === "off" ? "normal" : "break-word";
    if (box.wrap !== "off") folded.scrollLeft = 0;
    // The computed font shorthand is empty for e.g. disabled ligatures.
    // Copy longhands so the folded view keeps the editor's code font.
    for (const property of [
      "font-family", "font-size", "font-weight", "font-style", "font-variant-ligatures",
      "line-height", "letter-spacing", "word-spacing", "tab-size", "padding",
    ]) folded.style.setProperty(property, style.getPropertyValue(property));
  }
  function drawFolded() {
    const top = folded.hidden ? box.scrollTop : folded.scrollTop;
    const left = folded.hidden ? box.scrollLeft : folded.scrollLeft;
    syncLayout();
    drawFoldView(folded, overlay, source, pairs, collapsed, zh, start => toggleRanges([start]), (position, scrollDelta, horizontalDelta) => {
      const scrollTop = box.scrollTop + scrollDelta;
      const scrollLeft = box.scrollLeft + horizontalDelta;
      unfold();
      box.focus({ preventScroll: true });
      box.setSelectionRange(position, position);
      box.scrollTop = scrollTop;
      if (box.wrap === "off") box.scrollLeft = scrollLeft;
    });
    folded.hidden = false;
    folded.scrollTop = top;
    if (box.wrap === "off") folded.scrollLeft = left;
    syncFoldButton();
    refreshGutter();
  }
  function toggleRanges(starts: readonly number[]) {
    if (composing || !starts.length || source !== box.value) return;
    resetHover();
    hide();
    closeSuggestions();
    const closed = starts.filter(start => collapsed.has(start));
    const expanding = closed.length > 0;
    const changed = expanding ? closed : starts;
    foldMotion.transition(changed, pairs, () => {
      for (const start of changed) {
        if (expanding) collapsed.delete(start);
        else collapsed.add(start);
      }
      const at = changed[0] + 1;
      box.focus({ preventScroll: true });
      box.setSelectionRange(at, at);
      if (collapsed.size) {
        drawFolded();
        if (expanding) {
          // The native caret is under the read-only projection until the
          // next keystroke. Show its position after the opening delimiter.
          const caret = folded.querySelector('[data-source-start="' + changed[0] + '"]');
          caret?.setAttribute("data-fold-caret", "");
          caret?.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      } else {
        unfold();
        revealEditorCaret(box, overlay);
      }
      status.update();
    });
  }
  function foldTargets() {
    const caret = box.selectionDirection === "backward" ? box.selectionStart : box.selectionEnd;
    const line = caret ? source.lastIndexOf("\n", caret - 1) + 1 : 0;
    return groups.get(line);
  }
  function toggleFold() {
    const starts = foldTargets();
    if (starts) toggleRanges(starts);
  }
  const foldButton = button(controls, label("折叠", "Fold"), toggleFold, "iconContract");
  foldButton.setAttribute("data-typst-assist-action", "fold");
  function syncFoldButton() {
    const starts = foldTargets();
    foldButton.disabled = !starts;
    const expand = starts?.some(start => collapsed.has(start)) ?? false;
    const title = expand ? label("展开", "Expand") : label("折叠", "Fold");
    if (foldButton.getAttribute("aria-pressed") === String(expand)) return;
    foldButton.title = title;
    foldButton.setAttribute("aria-label", title);
    foldButton.setAttribute("aria-pressed", String(expand));
    const path = expand ? "M6 9l6-6 6 6M6 15l6 6 6-6" : "M6 3l6 6 6-6M6 21l6-6 6 6";
    foldButton.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><path d="' + path + '"/></svg>';
  }
  for (const type of ["selectionchange", "select", "keyup", "click"]) box.addEventListener(type, syncFoldButton, {signal});
  const unfoldForInput = () => { if (!folded.hidden) unfold(); };
  box.addEventListener("beforeinput", unfoldForInput, { signal });
  box.addEventListener("input", unfoldForInput, { signal });
  panel.addEventListener("focusin", event => {
    if ((event.target as Element).closest?.("[data-typst-find]")) unfoldForInput();
  }, { signal });
  const issueTitle = label("语法检查", "Syntax Check");
  let issuePoint: { x: number; y: number } | undefined;
  function listIssues(x?: number, y?: number, refresh = false) {
    if (mode === "issues" && !refresh) { hide(); box.focus({ preventScroll: true }); return; }
    const focused = popup.contains(doc.activeElement);
    const index = refresh && focused
      ? Array.from(popup.querySelectorAll("button")).indexOf(doc.activeElement as HTMLButtonElement)
      : 0;
    if (!refresh) issuePoint = x !== undefined && y !== undefined ? { x, y } : undefined;
    if (refresh) popup.replaceChildren();
    else hide();
    closeSuggestions();
    if (!issues.length) popup.textContent = label("暂未发现问题", "No problems found");
    for (const item of issues) {
      const line = source.slice(0, item.start).split("\n").length;
      const row = doc.createElement("div");
      row.style.borderInlineStart = "3px solid " + severityColor[item.severity];
      popup.append(row);
      button(row, level[item.severity] + "（" + line + "） " + item.message, () => {
        hide();
        unfold();
        box.focus();
        box.setSelectionRange(item.start, item.end);
        const mark = overlay.querySelector<HTMLElement>('[data-issue="' + issues.indexOf(item) + '"]');
        if (mark) box.scrollTop = Math.max(0, mark.offsetTop - box.clientHeight / 2);
      });
      const fix = item.fix;
      if (fix !== undefined) {
        const title = fix && fix.length <= 24 ? label("替换为 ", "Replace with ") + fix : label("应用修复", "Apply fix");
        const apply = button(row, title, () => replace(item.start, item.end, fix));
        apply.style.color = "var(--b3-theme-primary)";
      }
    }
    const r = issueButton.getBoundingClientRect();
    show("issues", issuePoint?.x ?? r.left, issuePoint?.y ?? r.bottom + 4);
    issueButton.setAttribute("aria-expanded", "true");
    popup.setAttribute("aria-label", issueTitle);
    if (!issuePoint && popup.offsetTop < r.bottom && r.top - popup.offsetHeight - 4 >= editorViewport(win).top) {
      place(r.left, r.top - popup.offsetHeight - 4);
    }
    if (!refresh || focused) {
      const buttons = popup.querySelectorAll("button");
      if (buttons.length) buttons[Math.min(Math.max(0, index), buttons.length - 1)].focus();
      else popup.focus({ preventScroll: true });
    }
  }
  const status = installEditorStatus(box, toolbar === panel ? panel : toolbar.parentElement ?? panel, zh, signal);
  const issueButton = button(status.bar, issueTitle, listIssues, "iconInfo");
  issueButton.setAttribute("data-typst-assist-action", "issues");
  issueButton.setAttribute("aria-expanded", "false");
  const count = doc.createElement("span");
  issueButton.append(count);
  status.bar.prepend(issueButton);
  // The toolbar strip keeps this touch-only entry independent of which
  // individual commands the user chose to show.
  const editTitle = label("更多编辑操作", "More editing actions");
  const editMenu = button(controls, editTitle, () => {
    if (composing) return;
    if (mode === "menu") { hide(); box.focus({ preventScroll: true }); return; }
    const rect = editMenu.getBoundingClientRect();
    openMenu(rect.left, rect.bottom + 4, true);
    editMenu.setAttribute("aria-expanded", "true");
  }, "iconMore");
  if (!editMenu.querySelector("svg")) editMenu.textContent = "…";
  editMenu.setAttribute("data-typst-edit-menu", "");
  editMenu.setAttribute("aria-haspopup", "menu");
  editMenu.setAttribute("aria-expanded", "false");
  popup.addEventListener("focusout", e => {
    // Replacing diagnostics can briefly clear focus before restoring it.
    if (mode === "issues" && !e.relatedTarget) return;
    if ((mode === "menu" || mode === "rules" || mode === "issues") && !popup.contains(e.relatedTarget as Node | null)) hide();
  }, { signal });
  popup.addEventListener("keydown", e => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const actions = Array.from(popup.querySelectorAll("button:enabled")) as HTMLButtonElement[];
    if (!actions.length) return;
    e.preventDefault();
    e.stopPropagation();
    const index = actions.indexOf(doc.activeElement as HTMLButtonElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? actions.length - 1
      : (index + (e.key === "ArrowUp" ? -1 : 1) + actions.length) % actions.length;
    if (mode === "menu") actions.forEach((item, i) => item.tabIndex = i === next ? 0 : -1);
    actions[next].focus();
  }, { signal });
  function menu(e: MouseEvent) {
    if (composing) return;
    e.preventDefault();
    e.stopPropagation();
    let { clientX: x, clientY: y } = e;
    // Keyboard context menus may have no pointer coordinates.
    if (!x && !y && e.target instanceof win.Element) {
      const caret = e.target === box ? editorCaretRange(box, overlay)?.getBoundingClientRect() : undefined;
      const anchor = caret?.height ? caret : e.target.getBoundingClientRect();
      x = anchor.left;
      y = anchor.bottom + 4;
    }
    openMenu(x, y, e.target === box || folded.contains(e.target as Node),
      formatButton.contains(e.target as Node));
  }
  function openMenu(x: number, y: number, editing: boolean, onlyRules = false) {
    resetHover();
    closeSuggestions();
    hide();
    if (onlyRules) {
      const rect = formatButton.getBoundingClientRect();
      formatRules(rect.left, rect.bottom + 4);
      return;
    }
    if (math()) {
      button(popup, formatTitle, format);
      button(popup, rulesTitle, () => formatRules(x, y));
      if (read().checkSyntax) button(popup, issueTitle, () => listIssues(x, y));
    }
    if (!foldButton.disabled) button(popup, foldButton.title, toggleFold);
    if (editing) {
      for (const [command, title] of [
        ["undo", label("撤销", "Undo")], ["redo", label("重做", "Redo")],
        ["cut", label("剪切", "Cut")], ["copy", label("复制", "Copy")],
        ["paste", label("粘贴", "Paste")], ["selectAll", label("全选", "Select all")],
      ]) {
        button(popup, title, async () => {
          hide();
          unfold();
          box.focus();
          if (command === "undo" || command === "redo") {
            const intent = new win.InputEvent("beforeinput", { bubbles: true, cancelable: true,
              inputType: command === "undo" ? "historyUndo" : "historyRedo" });
            if (!box.dispatchEvent(intent)) return;
          }
          if (command === "selectAll") { box.select(); return; }
          if (command !== "paste") { doc.execCommand(command); return; }
          const before = source, from = box.selectionStart, to = box.selectionEnd;
          try {
            const text = await win.navigator.clipboard.readText();
            if (text && source === before && box.selectionStart === from && box.selectionEnd === to && doc.activeElement === box) replace(from, to, text);
          } catch {
            popup.textContent = label("无法读取剪贴板，请用 Ctrl + V 粘贴。", "Use Ctrl + V to paste.");
            show("notice", x, y);
          }
        });
      }
    }
    if (!popup.childElementCount) button(popup, label("全选", "Select all"), () => { hide(); box.select(); });
    const items = popup.querySelectorAll("button");
    items.forEach((item, i) => {
      item.setAttribute("role", "menuitem");
      item.tabIndex = i ? -1 : 0;
    });
    popup.setAttribute("aria-label", editTitle);
    show("menu", x, y);
    popup.scrollTop = 0;
    items[0].focus({ preventScroll: true });
  }

  function hit(e: MouseEvent): HTMLElement | null {
    // Only hit-test the mirror during the query. Selection and IME stay on the textarea.
    overlay.style.pointerEvents = "auto";
    try {
      const node = doc.elementFromPoint(e.clientX, e.clientY);
      return node?.parentNode === overlay && node.hasAttribute("data-typst-token") ? node as HTMLElement : null;
    } finally { overlay.style.pointerEvents = "none"; }
  }
  function helpFor(node: HTMLElement) {
    if (!node.dataset.word || box.value !== source || box.value.startsWith("\\traw{")) return null;
    if (isTypst() && isMathText(source, Number(node.dataset.start))) return null;
    return lookupMathHelp(node.dataset.word, currentLocale(), isTypst() ? "typst" : "katex");
  }
  function updateHover(node: HTMLElement | null, ctrl: boolean, force = false) {
    if (mode && mode !== "help") return;
    const settings = read();
    const signature = JSON.stringify([settings.hoverTips, settings.ctrlHover, settings.releaseHide,
      settings.ctrlDocs, settings.docsTrigger, modifiers]);
    if (!force && node === hovered && ctrl === modified && signature === hoverSettings) return;
    const retain = !force && node === hovered && mode === "help" && !ctrl && triggered && !settings.releaseHide
      && settings.hoverTips;
    modified = ctrl;
    hoverSettings = signature;
    const help = node && helpFor(node);
    const tips = help && settings.hoverTips && (!settings.ctrlHover || ctrl);
    const clickable = help && settings.ctrlDocs && matchesDocsTrigger(modifiers, settings.docsTrigger);
    if (retain) {
      box.style.cursor = clickable ? "pointer" : originalCursor;
      return;
    }
    resetHover();
    hovered = node;
    box.style.cursor = tips || clickable ? "pointer" : originalCursor;
    if (!node) return;
    if (ctrl && node.hasAttribute("data-typst-tracked")) { box.style.cursor = "pointer"; return; }
    const issue = issues[Number(node.dataset.issue)];
    if (!issue && !tips) return;
    timer = win.setTimeout(() => {
      timer = 0;
      if (composing || !node.isConnected || node !== hovered || box.value !== source || mode) return;
      triggered = ctrl;
      if (issue) {
        const description = doc.createElement("div");
        description.textContent = level[issue.severity] + "：" + issue.message;
        description.style.color = severityColor[issue.severity];
        popup.append(description);
      }
      const position = () => {
        if (mode && mode !== "help") return;
        const rect = node.getBoundingClientRect();
        show("help", rect.left, rect.bottom);
      };
      if (help && tips) {
        helpRender = new win.AbortController();
        fillHelpCard(popup, help, docsActionHint(read(), zh), zh, element,
          options.renderExample, helpRender.signal, position);
      }
      position();
    }, ctrl ? 120 : 420);
  }
  function key(e: KeyboardEvent) {
    if (!panel.contains(e.target as Node) && !hovered) return;
    if (e.key === "Escape" && (e.target as Element)?.matches?.('[data-typst-math-type][aria-expanded=true]')) return;
    if ((mode === "rules" || mode === "menu" || mode === "issues") && popup.contains(e.target as Node) && e.key !== "Escape") return;
    if (e.key === "Escape" && e.type === "keydown" && (mode || !folded.hidden)) {
      e.preventDefault();
      e.stopPropagation();
      const closeFold = !mode;
      resetHover();
      hide();
      if (closeFold) unfold();
      box.focus();
    } else if (["Control", "Meta", "Alt", "Shift"].includes(e.key)) {
      modifiers = { ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey };
      updateHover(hovered, e.ctrlKey || e.metaKey);
    } else if (e.type === "keydown") {
      if (["Enter", " ", "Tab"].includes(e.key) && (folded.contains(e.target as Node) ||
          issueButton.contains(e.target as Node) || foldButton.contains(e.target as Node) || (e.target as Element).closest?.(".typst-ide-gutter"))) return;
      resetHover();
      hide();
      if (!folded.hidden) unfold();
    }
  }
  doc.addEventListener("keydown", key, { signal, capture: true });
  doc.addEventListener("keyup", key, { signal, capture: true });
  doc.addEventListener("pointerdown", e => {
    if (!popup.contains(e.target as Node) && !controls.contains(e.target as Node) && !status.bar.contains(e.target as Node)) { resetHover(); hide(); }
    if (!panel.contains(e.target as Node) && !folded.hidden) unfold();
  }, { signal, capture: true });
  box.addEventListener("mousemove", e => {
    if (!composing && !e.buttons) {
      modifiers = { ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey };
      updateHover(hit(e), e.ctrlKey || e.metaKey);
    } else resetHover();
  }, { signal });
  box.addEventListener("mouseleave", e => {
    if (!(e.relatedTarget instanceof win.Node && popup.contains(e.relatedTarget))) resetHover();
  }, { signal });
  popup.onmouseleave = () => { if (mode === "help") resetHover(); };
  box.addEventListener("click", e => {
    if (composing || !read().ctrlDocs || !matchesDocsTrigger(e, read().docsTrigger)) return;
    const node = hit(e);
    const help = node && helpFor(node);
    if (help) { e.preventDefault(); e.stopPropagation(); win.open(help.url, "_blank", "noopener,noreferrer"); }
  }, { signal });
  panel.addEventListener("contextmenu", e => {
    const node = e.target as Node;
    if (node === box || folded.contains(node) || toolbar.contains(node)) menu(e as MouseEvent);
  }, { signal, capture: true });
  box.addEventListener("scroll", resetHover, { signal });
  win.addEventListener("blur", resetHover, { signal });
  win.addEventListener("resize", resetHover, { signal });
  win.addEventListener("scroll", e => {
    if (!(e.target instanceof win.Node && popup.contains(e.target))) resetHover();
  }, { signal, capture: true });
  box.addEventListener("compositionstart", () => {
    composing = true;
    resetHover();
    hide();
    unfold();
    overlay.style.visibility = "hidden";
    box.style.webkitTextFillColor = "currentColor";
  }, { signal });
  box.addEventListener("compositionend", () => {
    composing = false;
    overlay.style.visibility = "";
    box.style.webkitTextFillColor = "transparent";
  }, { signal });
  let compiled: MathIssue[] = [];
  let checkedSource: string | null = null;
  let validation: AbortController | null = null;
  let debounce = 0;
  function cancelCheck() {
    win.clearTimeout(debounce);
    validation?.abort();
    validation = null;
  }
  // A host render for this revision can satisfy the check before the timer fires.
  function scheduleCheck() {
    cancelCheck();
    const draft = resolveEditorTypstDraft(source, "typst");
    const validate = options.validate;
    if (!validate || !draft || draft.raw || !draft.content.trim() || source.length > mathScanBudget) return;
    const pending = new win.AbortController();
    validation = pending;
    debounce = win.setTimeout(async () => {
      try {
        if (composing || !box.isConnected || !box.getClientRects().length) return;
        const items = await validate(element, draft.content, pending.signal);
        if (items && !pending.signal.aborted && diagnostics(draft.content, items)) refresh();
      } catch {
        // Keep local diagnostics when the compiler is busy or unavailable.
      } finally {
        if (validation === pending) validation = null;
      }
    }, 400);
  }
  function diagnostics(body: string, items: readonly CompileDiagnostic[]) {
    const draft = resolveEditorTypstDraft(box.value, "typst");
    if (composing || !math() || !draft || draft.content !== body || box.value !== source || !read().checkSyntax) return false;
    cancelCheck();
    checkedSource = source;
    const next = compilerIssues(body, draft.offset, items);
    if (next.length === compiled.length && next.every((item, i) =>
      item.start === compiled[i].start && item.end === compiled[i].end &&
      item.message === compiled[i].message && item.severity === compiled[i].severity)) return false;
    compiled = next;
    return true;
  }
  function render(tokens: readonly MathToken[]) {
    const reopen = mode === "issues";
    const hoverStart = source === box.value ? hovered?.dataset.start : undefined;
    resetHover();
    if (!reopen && source !== box.value) hide();
    if (source !== box.value) {
      unfold();
      compiled = [];
      checkedSource = null;
      cancelCheck();
    }
    source = box.value;
    const settings = read();
    const enabled = math();
    formatButton.hidden = !enabled;
    issueButton.hidden = !enabled || !settings.checkSyntax;
    if (!issueButton.hidden && checkedSource !== source) scheduleCheck();
    issues = issueButton.hidden ? [] : [...checkMath(source), ...compiled];
    const priority = { error: 0, warning: 1, info: 2 };
    issues.sort((a,b) => priority[a.severity] - priority[b.severity] || a.start - b.start);
    count.textContent = " " + issues.length;
    const errors = issues.filter(i => i.severity === "error").length;
    const warnings = issues.filter(i => i.severity === "warning").length;
    const summary = label(
      `${errors} 错误，${warnings} 警告`,
      `${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`,
    );
    issueButton.title = issueTitle + " / " + summary;
    issueButton.setAttribute("aria-label", issueButton.title);
    issueButton.style.color = errors ? severityColor.error : warnings ? severityColor.warning : "";
    pairs = bracketPairs(tokens);
    // The SiYuan engine selector is not an expression to fold.
    const wrapper = /^\s*\\t\{/.exec(source);
    if (wrapper && pairs.get(wrapper[0].length - 1)?.end === source.trimEnd().length - 1) {
      pairs.delete(wrapper[0].length - 1);
    }
    groups = foldGroups(source, pairs);
    syncFoldButton();
    status.update();
    const colors = new Map<number,string>();
    if (settings.rainbow && enabled) {
      for (const [start, { end, depth }] of pairs) {
        colors.set(start, palette[depth % palette.length]);
        colors.set(end, palette[depth % palette.length]);
      }
    }
    // Split at diagnostic boundaries so a single bad character can be marked
    // even when the tokenizer combined it with neighbouring punctuation.
    const spans = overlay.querySelectorAll<HTMLElement>("[data-typst-token]");
    spans.forEach((span, index) => {
      const token = tokens[index];
      if (!token) return;
      const color = colors.get(token.from);
      if (color) span.style.color = color;
      if ((enabled || !isTypst()) && /^(function|identifier|symbol|keyword|command)$/.test(token.kind)) {
        span.dataset.word = token.text;
        span.dataset.start = String(token.from);
      }
      const matches = issues.filter(i => i.end > token.from && i.start < token.to);
      if (!matches.length) return;
      const cuts = new Set([token.from, token.to]);
      for (const i of matches) {
        cuts.add(Math.max(token.from, i.start));
        cuts.add(Math.min(token.to, i.end));
      }
      const points = [...cuts].sort((a,b) => a-b);
      for (let n = 1; n < points.length; n++) {
        const part = span.cloneNode(false) as HTMLElement;
        const start = points[n-1];
        part.textContent = source.slice(start, points[n]);
        const issue = matches.find(i => i.start <= start && start < i.end);
        if (issue) {
          part.dataset.issue = String(issues.indexOf(issue));
          part.style.textDecoration = "underline wavy " + severityColor[issue.severity];
          part.style.textUnderlineOffset = "3px";
        }
        span.before(part);
      }
      span.remove();
    });
    inlays.render(enabled && element.getAttribute("data-type") === "NodeMathBlock");
    if (!folded.hidden) drawFolded();
    else refreshGutter();
    if (reopen) {
      if (issueButton.hidden) hide();
      else listIssues(undefined, undefined, true);
    }
    else if (hoverStart !== undefined) {
      updateHover(overlay.querySelector<HTMLElement>('[data-start="' + hoverStart + '"]'), modified);
    }
  }
  return {
    render,
    syncLayout() {
      syncLayout();
      refreshGutter();
      if (hovered) updateHover(hovered, modified, true);
    },
    diagnostics,
    dispose() {
      cancelCheck();
      controller.abort();
      clearMotion();
      stopCorrection();
      resetHover();
      hide();
      if (composing) box.style.webkitTextFillColor = "transparent";
      folded.remove();
      popup.remove();
      controls.remove();
    },
  };
}
