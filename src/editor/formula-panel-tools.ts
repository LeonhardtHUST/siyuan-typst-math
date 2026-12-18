import { installShortcutFallback } from "./shortcut-fallback.ts";
import { wrapPath } from "../features/settings/toolbar-settings.ts";
import type { EditorSettings } from "../features/settings/editor-settings.ts";
import { matchesShortcut } from "../features/settings/shortcut-settings.ts";
import { t } from "../i18n/index.ts";
import { installFormulaFind } from "./formula-find.ts";
import { installFormulaToolbar } from "./formula-toolbar.ts";
import type { ToolAnchor } from "./tool-popup.ts";

export { formulaToolbarCss } from "./formula-toolbar.ts";

type PanelSettings = {
  read(): EditorSettings;
  setWordWrap(value: boolean): Promise<void>;
  subscribe(refresh: () => void): () => void;
};

export function installFormulaPanelTools(
  panel: Element,
  box: HTMLTextAreaElement | null,
  historyButton: HTMLElement,
  settings: PanelSettings,
  openNumbering: ((onClose: () => void, anchor: ToolAnchor) => ((immediate?: boolean) => void) | undefined) | null,
) {
  const doc = panel.ownerDocument;
  const toolbar = historyButton.parentElement ?? panel;
  const added: HTMLElement[] = [];
  let disposed = false;
  let detachRowControl: (() => void) | undefined;
  let dismissNumbering: ((immediate?: boolean) => void) | undefined;

  function button(id: string, label: string, icon: string, action: () => void) {
    const control = doc.createElement("button");
    control.type = "button";
    control.className = "block__icon block__icon--show b3-tooltips b3-tooltips__n";
    control.setAttribute("data-typst-native-" + id, "1");
    control.setAttribute("aria-label", label);
    control.setAttribute("title", label);
    if (id === "numbering") control.setAttribute("aria-haspopup", "dialog");
    control.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round">' + icon + '</svg>';
    control.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      if (!disposed && control.isConnected) action();
    };
    const space = doc.createElement("span");
    space.setAttribute("class", "fn__space");
    toolbar.insertBefore(control, historyButton);
    toolbar.insertBefore(space, historyButton);
    added.push(control, space);
    return control;
  }

  function openFind(replace: boolean) {
    if (!box || box.disabled || disposed) return;
    dismissNumbering?.();
    find?.open(replace && !box.readOnly);
  }

  const originalWrap = box?.getAttribute("wrap");
  const wrapButton = box && button("wrap", t("settings.editor.toolbar.wrap"), wrapPath, () => {
    const enabled = box.wrap === "off";
    paintWrap(enabled);
    void settings.setWordWrap(enabled).finally(() => {
      if (!disposed) paintWrap(settings.read().wordWrap);
    });
  });
  function paintWrap(enabled: boolean) {
    if (!box || !wrapButton) return;
    const mode = enabled ? "soft" : "off";
    if (box.getAttribute("wrap") !== mode) box.wrap = mode;
    wrapButton.setAttribute("aria-pressed", String(enabled));
    if (enabled) wrapButton.classList.add("block__icon--active");
    else wrapButton.classList.remove("block__icon--active");
  }
  if (wrapButton) wrapButton.onmousedown = event => event.preventDefault();
  const findButton = button("find", t("editor.findReplace"),
    '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>', () => {
      if (!find?.close()) openFind(true);
    });
  const paintFind = (open: boolean) => {
    findButton.setAttribute("aria-pressed", String(open));
    findButton.setAttribute("aria-expanded", String(open));
    if (open) findButton.classList.add("block__icon--active");
    else findButton.classList.remove("block__icon--active");
  };
  paintFind(false);
  const find = box && installFormulaFind(panel, box, paintFind);
  if (openNumbering && box && !box.readOnly && !box.disabled) {
    const toggle = button("numbering", t("equation.menu"), '<path d="M10 3 6 21M18 3l-4 18M4 9h17M3 15h17"/>', () => {
      if (box.readOnly || box.disabled) return;
      if (dismissNumbering) { dismissNumbering(); return; }
      find?.close();
      dismissNumbering = openNumbering(() => { dismissNumbering = undefined; }, { panel, toggle, box });
    });
    const openRow = (event: Event) => {
      const equationRow = (event as CustomEvent<number>).detail;
      if (!Number.isInteger(equationRow) || disposed || box.disabled || box.readOnly) return;
      dismissNumbering?.();
      find?.close();
      dismissNumbering = openNumbering(() => { dismissNumbering = undefined; }, { panel, toggle, box, equationRow });
    };
    box.addEventListener("typst-number-row", openRow);
    detachRowControl = () => box.removeEventListener("typst-number-row", openRow);
    toggle.setAttribute("aria-pressed", "false");
    toggle.setAttribute("aria-expanded", "false");
  }

  const layout = installFormulaToolbar(panel, settings.read().toolbarButtons);
  const detachFallback = installShortcutFallback(panel, box);
  const hint = () => {
    paintWrap(settings.read().wordWrap ?? true);
    const { shortcutFind, shortcutReplace } = settings.read();
    const keys = [shortcutFind, shortcutReplace].filter(Boolean).join(" / ");
    const label = t("editor.findReplace") + (keys ? " (" + keys + ")" : "");
    findButton.setAttribute("title", label);
    findButton.setAttribute("aria-label", label);
  };
  hint();
  const unsubscribe = settings.subscribe(() => {
    hint();
    layout.update(settings.read().toolbarButtons);
  });

  return {
    // The panel capture listener runs before SiYuan's textarea shortcuts.
    // Leave the widget's own navigation and Escape to its input handlers.
    handleKeyDown(event: KeyboardEvent): boolean {
      if (disposed || !box || box.disabled || dismissNumbering) return false;
      const inFind = !!(event.target as Element | null)?.closest?.("[data-typst-find]");
      if ((!inFind && event.target !== box) || doc.activeElement !== event.target) return false;
      if (event.isComposing || event.keyCode === 229) return true;
      const { shortcutFind, shortcutReplace } = settings.read();
      const replace = matchesShortcut(event, shortcutReplace);
      if (replace || matchesShortcut(event, shortcutFind)) openFind(replace);
      else if (inFind) return true;
      else if (event.key !== "Escape" || !find?.close()) return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    },
    dispose() {
      disposed = true;
      detachFallback();
      if (originalWrap == null) box?.removeAttribute("wrap");
      else box?.setAttribute("wrap", originalWrap);
      detachRowControl?.();
      unsubscribe();
      find?.dispose();
      dismissNumbering?.(true);
      layout.dispose();
      for (const element of added) element.remove();
    },
  };
}
