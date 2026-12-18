import { installShortcutFallback } from "./shortcut-fallback.ts";
import { phoneTouchMedia } from "./control-density.ts";
import { panelPopupMotion } from "./panel-motion.ts";
import { anchorToolDialog, trackPanelPopup } from "./panel-viewport.ts";

export { anchorToolDialog } from "./panel-viewport.ts";

/** Release native modality immediately. Only an inert, nonmodal exit remains. */
export function contextualDialogMotion() {
  const motion = panelPopupMotion("typst-context-dialog");
  return {
    reset: motion.reset,
    mount(modal: HTMLDialogElement, origin: HTMLElement) {
      const release = anchorToolDialog(modal, origin);
      motion.open(modal);
      return () => {
        release();
        if (!modal.open || !modal.isConnected || typeof modal.close !== "function") {
          motion.reset();
          modal.remove();
          return;
        }
        modal.close();
        modal.open = true;
        motion.close(modal, () => modal.remove());
      };
    },
  };
}

export type ToolAnchor = { panel: Element; toggle: HTMLElement; box: HTMLTextAreaElement; equationRow?: number };
let popupId = 0;

export function mountToolPopup(root: HTMLElement, header: HTMLElement, kind: "numbering" | "history" | "picker",
  motion: ReturnType<typeof panelPopupMotion>, source: ToolAnchor | HTMLElement | undefined, onClose: () => void,
  onRemove?: () => void) {
  const doc = root.ownerDocument;
  const anchor = source && "panel" in source ? source : undefined;
  const origin = source && !("panel" in source) ? source : undefined;
  const toggle = anchor?.toggle;
  const returnTo = anchor?.box ?? (doc.activeElement as HTMLElement | null);
  root.id = "typst-" + kind + "-" + ++popupId;
  root.setAttribute("data-typst-tool-popup", kind);
  root.setAttribute("role", "dialog");
  root.setAttribute("tabindex", "-1");
  header.setAttribute("data-typst-tool-header", "");
  doc.body.append(root);
  const detachFallback = installShortcutFallback(root);
  const placement = trackPanelPopup(anchor?.panel ?? doc.body, root, kind, toggle ?? origin, header);
  let closed = false;
  function paint(open: boolean) {
    if (!toggle) return;
    toggle.setAttribute("aria-pressed", String(open));
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      toggle.setAttribute("aria-controls", root.id);
      toggle.classList.add("block__icon--active");
    } else {
      toggle.removeAttribute("aria-controls");
      toggle.classList.remove("block__icon--active");
    }
  }
  function outside(event: Event) {
    const target = event.target as Node | null;
    if (!root.contains(target) && !toggle?.contains(target)) close(false, false);
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  }
  function close(immediate = false, restore = true) {
    if (closed) return;
    closed = true;
    detachFallback();
    paint(false);
    doc.removeEventListener("pointerdown", outside, true);
    doc.removeEventListener("keydown", escape, true);
    doc.removeEventListener("scroll", placement.reposition, true);
    placement.dispose();
    onClose();
    if (restore && !immediate && returnTo?.isConnected) returnTo.focus?.({ preventScroll: true });
    if (kind === "history") root.removeAttribute("data-typst-native-history-popup");
    motion.close(root, () => { onRemove?.(); root.remove(); }, immediate);
  }
  doc.addEventListener("pointerdown", outside, true);
  doc.addEventListener("keydown", escape, true);
  doc.addEventListener("scroll", placement.reposition, true);
  paint(true);
  motion.open(root);
  return { close, refresh() { if (!closed) placement.refresh(); } };
}

export const toolPopupCss = `
[data-typst-tool-popup] {
  position:fixed; inset:auto; margin:0; padding:0; box-sizing:border-box; height:auto;
  max-width:calc(100vw - 16px); max-height:calc(100vh - 16px); z-index:2147483000;
  overflow:auto; overscroll-behavior:contain;
  color:var(--b3-theme-on-background); background:var(--b3-menu-background,var(--b3-theme-background,#fff));
  border:1px solid var(--b3-border-color,#ddd); border-radius:9px;
  box-shadow:0 2px 8px rgba(0,0,0,.10),0 14px 32px rgba(0,0,0,.14);
  font:13px/1.4 var(--typst-math-ui-font,var(--b3-font-family,sans-serif));
}
[data-typst-tool-popup] [data-typst-tool-header] {
  position:sticky; top:0; z-index:1; display:flex; align-items:center; justify-content:space-between;
  background:var(--b3-theme-surface,var(--b3-menu-background,#fafafa));
  padding:4px 6px 4px 12px !important; border-bottom:1px solid var(--b3-border-color,#ddd);
}
[data-typst-tool-header] > strong {
  display:flex; align-items:center; gap:3px; margin:0; padding:0; min-height:24px;
  font-size:12px; font-weight:500; line-height:18px; color:var(--b3-theme-on-surface);
}
[data-typst-tool-header] button.b3-button {
  display:grid; place-items:center; font-size:17px; line-height:1; min-width:24px; height:24px;
  padding:0; border-radius:5px; color:var(--b3-theme-on-surface);
}
[data-typst-tool-popup] :focus-visible { outline:2px solid var(--b3-theme-primary); outline-offset:1px; }
[data-typst-tool-popup="draft"] { width:540px; padding:12px; overflow-wrap:anywhere; }
[data-typst-tool-popup="draft"] .typst-formula-editor__panel { display:grid; grid-template-columns:minmax(0,1fr); gap:8px; }
[data-typst-tool-popup="draft"] .typst-formula-editor__footer { display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap; }
[data-typst-tool-popup="draft"] .typst-formula-editor__title { margin-inline-end:auto; font-weight:500; }
[data-typst-tool-popup="draft"] .typst-formula-editor__preview { overflow:auto; }
[data-typst-tool-popup] [data-history-list] { padding:0 10px; }
[data-typst-tool-popup="numbering"] > section {
  display:grid; grid-template-columns:minmax(0,1fr); gap:10px; padding:12px;
  --field-start:min(33%, 84px);
}
[data-typst-tool-popup="numbering"] > section > label {
  display:grid; grid-template-columns:var(--field-start) minmax(0,1fr);
  align-items:center; min-width:0; font-weight:400; overflow-wrap:anywhere;
}
[data-typst-tool-popup="numbering"] > section > label > :is(select,input) {
  box-sizing:border-box; min-width:0; width:100%; height:28px; padding-block:0;
  font-size:13px; line-height:normal; font-weight:400;
}
[data-typst-tool-popup="numbering"] > section > p {
  margin:-6px 0 0; font-size:12px; font-weight:400; line-height:1.45;
  color:var(--b3-theme-on-surface); overflow-wrap:anywhere;
}
[data-typst-tool-popup="numbering"] > section > label + p { padding-inline-start:var(--field-start); }
[data-typst-tool-popup="numbering"] > section > p[data-error] { color:var(--b3-theme-error); }
[data-typst-tool-popup="numbering"] footer { display:flex; justify-content:flex-end; gap:6px; flex-wrap:wrap; }
[data-equation-remove] { margin-inline-end:auto; }
[data-equation-remove][hidden] { display:none!important; }
[data-typst-tool-popup="numbering"] footer button.b3-button { min-height:26px; padding:3px 12px; font-size:12px; font-weight:500; }
[data-typst-reference-editor] .typst-ref-template { gap:6px; }
[data-typst-reference-editor] .typst-ref-template input.b3-text-field { height:28px; padding:3px 7px; }
[data-typst-reference-editor] .typst-ref-template .ref-result { padding:5px 8px; }
@media (max-width:300px) {
  [data-typst-tool-popup="numbering"] > section > label { grid-template-columns:minmax(0,1fr); gap:4px; }
  [data-typst-tool-popup="numbering"] > section > label + p { padding-inline-start:0; }
}
@media ${phoneTouchMedia} {
  [data-typst-tool-popup] :is(button,input,select) { min-height:44px; min-width:44px !important; }
  [data-typst-tool-popup="numbering"] footer button.b3-button { min-height:44px; }
}
`;
