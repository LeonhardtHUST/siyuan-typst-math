import { t } from "../../i18n/index.ts";

export const defaultToolbarButtons = Object.freeze([
  "autosave", "refresh", "before", "after", "format", "fold", "wrap",
  "find", "numbering", "history", "export", "pin",
] as const);
export type ToolbarButtonId = (typeof defaultToolbarButtons)[number];

export function parseToolbarButtons(raw: unknown, invalid?: string[]): readonly ToolbarButtonId[] {
  if (raw === undefined) return defaultToolbarButtons;
  if (!Array.isArray(raw)) {
    invalid?.push("toolbarButtons");
    return defaultToolbarButtons;
  }
  const ids = new Set<ToolbarButtonId>();
  for (const key of raw) {
    // Older toolbars stored the syntax button in the slot now used by wrap.
    const id = key === "issues" ? "wrap" : key;
    if (defaultToolbarButtons.includes(id)) ids.add(id);
  }
  if (ids.size !== raw.length) invalid?.push("toolbarButtons");
  return ids.size === 0 && raw.length > 0 ? defaultToolbarButtons : Object.freeze([...ids]);
}

export const wrapPath = '<path d="M3 5h18M3 12h14a3.5 3.5 0 0 1 0 7h-5m3-3-3 3 3 3M3 19h4"/>';
const wrapIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round">' + wrapPath + '</svg>';

export function toolbarGroup(id: string) {
  switch (id) {
    case "autosave": case "refresh": return "save";
    case "before": case "after": case "format": return "edit";
    case "fold": case "wrap": return "view";
    case "find": case "numbering": case "history": return "navigate";
    default: return "window";
  }
}

export function createToolbarDivider(doc: Pick<Document, "createElement">) {
  const line = doc.createElement("span");
  line.setAttribute("class", "typst-toolbar-divider");
  line.setAttribute("aria-hidden", "true");
  return line;
}

const icons = {
  autosave: "iconSave", refresh: "iconRefresh", before: "iconBefore", after: "iconAfter",
  format: "iconCode", fold: "iconContract", wrap: "", find: "iconSearch",
  numbering: "", history: "iconHistory", export: "iconDownload", pin: "iconPin", close: "iconClose",
};

const buttonLabels = {
  autosave: "editor.autoSave", refresh: "editor.autoRefresh", before: "settings.editor.toolbar.before",
  after: "settings.editor.toolbar.after", format: "settings.editor.toolbar.format",
  fold: "settings.editor.toolbar.fold", wrap: "settings.editor.toolbar.wrap", find: "editor.findReplace",
  numbering: "equation.menu", history: "historyUi.panelTitle", export: "settings.editor.shortcut.exportImage",
  pin: "settings.editor.shortcut.pin", close: "settings.editor.shortcut.close",
};

type Action = "add" | "remove" | "up" | "down";

export function buildToolbarSettings(
  doc: Pick<Document, "createElement">,
  initial: readonly ToolbarButtonId[] = defaultToolbarButtons,
  change: (next: readonly ToolbarButtonId[]) => void,
) {
  const element = doc.createElement("div");
  element.setAttribute("class", "typst-toolbar-settings");
  const preview = doc.createElement("div");
  preview.setAttribute("class", "typst-toolbar-preview");
  preview.setAttribute("role", "group");
  preview.setAttribute("aria-label", t("settings.editor.toolbar.preview"));
  const icon = (id: ToolbarButtonId | "close") => {
    const item = doc.createElement("span");
    item.setAttribute("class", "typst-toolbar-symbol");
    item.setAttribute("title", t(buttonLabels[id]));
    if (id === "numbering") item.textContent = "#";
    else if (id === "wrap") item.innerHTML = wrapIcon;
    else item.innerHTML = `<svg aria-hidden="true"><use href="#${icons[id]}"></use></svg>`;
    return item;
  };
  const previewButtons = doc.createElement("div");
  preview.append(previewButtons, icon("close"));
  const reset = doc.createElement("button");
  reset.setAttribute("class", "b3-button b3-button--text");
  reset.setAttribute("type", "button");
  reset.setAttribute("data-toolbar-action", "reset");
  reset.textContent = t("settings.editor.toolbar.reset");
  const group = (name: "visible" | "available") => {
    const section = doc.createElement("div");
    const heading = doc.createElement("div");
    heading.setAttribute("class", "typst-toolbar-heading");
    const title = doc.createElement("strong");
    heading.append(title);
    if (name === "visible") heading.append(reset);
    const list = doc.createElement("div");
    list.setAttribute("data-toolbar-list", name);
    section.append(heading, list);
    return { section, title, list };
  };
  const visible = group("visible");
  const available = group("available");
  element.append(preview, visible.section, available.section);

  let order = initial;
  let dragging: ToolbarButtonId | null = null;
  const move = (id: ToolbarButtonId, destination: number) => {
    const next = order.filter(key => key !== id);
    next.splice(destination, 0, id);
    commit(next);
  };
  const row = (id: ToolbarButtonId, position: number) => {
    const included = position >= 0;
    const item = doc.createElement("div");
    item.setAttribute("data-toolbar-item", id);
    const label = doc.createElement("span");
    label.setAttribute("class", "typst-toolbar-label");
    label.textContent = t(buttonLabels[id]).replace(/…$/, "");
    const action = (name: Action, glyph: string, run: () => void, disabled = false) => {
      const button = doc.createElement("button");
      button.setAttribute("type", "button");
      button.setAttribute("class", "b3-button b3-button--text");
      button.setAttribute("data-toolbar-action", name);
      const title = t("settings.editor.toolbar." + name, { label: label.textContent });
      button.setAttribute("title", title);
      button.setAttribute("aria-label", title);
      button.textContent = glyph;
      button.disabled = disabled;
      button.addEventListener("click", () => {
        if (button.disabled) return;
        run();
        const nextAction = name === "remove" ? "add" : name === "add" ? "remove" : name;
        const current = element.querySelector?.(`[data-toolbar-item="${id}"]`);
        const next = current?.querySelector<HTMLButtonElement>(`[data-toolbar-action="${nextAction}"]`);
        if (next?.disabled) current?.querySelector<HTMLButtonElement>('[data-toolbar-action="remove"]')?.focus();
        else next?.focus({ preventScroll: true });
      });
      return button;
    };
    item.append(included
      ? action("remove", "−", () => commit(order.filter(key => key !== id)))
      : action("add", "+", () => commit([...order, id])), icon(id), label);
    if (included) {
      const grip = doc.createElement("span");
      grip.setAttribute("class", "typst-toolbar-grip");
      grip.setAttribute("aria-hidden", "true");
      item.append(
        action("up", "↑", () => move(id, position - 1), position === 0),
        action("down", "↓", () => move(id, position + 1), position === order.length - 1),
        grip,
      );
      item.draggable = true;
      item.addEventListener("dragstart", event => {
        dragging = id;
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      });
      item.addEventListener("dragover", event => {
        if (!dragging || dragging === id) return;
        event.preventDefault();
        item.setAttribute("data-drop", order.indexOf(dragging) < position ? "after" : "before");
      });
      item.addEventListener("dragleave", () => item.removeAttribute("data-drop"));
      item.addEventListener("dragend", () => {
        dragging = null;
        for (const node of visible.list.querySelectorAll("[data-drop]")) node.removeAttribute("data-drop");
      });
      item.addEventListener("drop", event => {
        if (!dragging || dragging === id) return;
        event.preventDefault();
        move(dragging, position);
        dragging = null;
      });
    }
    return item;
  };

  function render() {
    const remaining = defaultToolbarButtons.filter(id => !order.includes(id));
    previewButtons.replaceChildren(...order.flatMap((id, i) =>
      i && toolbarGroup(order[i - 1]) !== toolbarGroup(id)
        ? [createToolbarDivider(doc), icon(id)] : [icon(id)]));
    visible.title.textContent = t("settings.editor.toolbar.visible", { count: order.length });
    available.title.textContent = t("settings.editor.toolbar.available", { count: remaining.length });
    visible.list.replaceChildren(...order.map(row));
    available.list.replaceChildren(...remaining.map(id => row(id, -1)));
    for (const [list, key] of [[visible.list, "empty"], [available.list, "allAdded"]] as const) {
      if (!list.children.length) {
        const hint = doc.createElement("p");
        hint.textContent = t("settings.editor.toolbar." + key);
        list.append(hint);
      }
    }
    reset.disabled = order.join() === defaultToolbarButtons.join();
  }
  function commit(next: readonly ToolbarButtonId[]) {
    order = next;
    render();
    change(next);
  }
  reset.addEventListener("click", () => commit(defaultToolbarButtons));
  render();
  return {
    element,
    sync(next: readonly ToolbarButtonId[] = defaultToolbarButtons) {
      if (next.join() === order.join()) return;
      order = next;
      render();
    },
  };
}
