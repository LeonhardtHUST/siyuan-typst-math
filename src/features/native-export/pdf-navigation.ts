import type { NavEntry } from "../structure-tags/navigation.ts";

/**
 * The Electron preview runs in its own document. This function is also emitted
 * there via Function.toString(), so keep it self-contained and DOM-only.
 * Each destination is a member of the exported fragment, never the live note.
 */
export function addPdfNavigation(root: DocumentFragment | Element, entries: readonly NavEntry[], outline: boolean): boolean {
  if (!entries.length || root.querySelector("nav[data-typst-pdf-toc]")) return false;
  const doc = root.ownerDocument;
  const ids = new Map<string, Element | null>();
  for (const node of root.querySelectorAll("[data-node-id], [id]")) {
    const id = node.getAttribute("data-node-id") || node.id;
    if (id) ids.set(id, ids.has(id) ? null : node);
  }
  const toc = doc.createElement("nav");
  toc.setAttribute("data-typst-pdf-toc", "");
  toc.style.cssText = "margin:1em 0 1.5em;line-height:1.65;overflow-wrap:anywhere";
  let index = 0;
  for (const entry of entries) {
    const target = ids.get(entry.blockId);
    if (!target || !target.parentNode) continue;
    const label = doc.createElement("div");
    do { label.id = "typst-pdf-" + ++index; } while (ids.has(label.id));
    label.setAttribute("role", "heading");
    label.setAttribute("aria-level", "6");
    label.textContent = entry.title;
    label.style.cssText = "break-after:avoid;overflow-wrap:anywhere;" + (entry.kind === "tag"
      ? "font-weight:600;margin-top:.8em" : "font-size:.9em;text-align:right");
    // Keep the LI as a direct child of its list.
    if (target.localName === "li") target.prepend(label);
    else target.before(label);
    const link = doc.createElement("a");
    link.setAttribute("href", "#" + label.id);
    link.style.cssText = "display:block;color:inherit";
    link.textContent = entry.title;
    toc.append(link);
  }
  if (!toc.childElementCount) return false;
  root.prepend(toc);
  if (outline) {
    // SiYuan's PDF postprocessor replaces Chromium bookmarks with only the
    // database's real headings when any pdf-outline:// marker remains. Keep the
    // visible titles, exposing their actual levels to Chromium instead.
    for (const heading of root.querySelectorAll('[data-type="NodeHeading"]')) {
      const level = /^h([1-6])$/.exec(heading.getAttribute("data-subtype") ?? "");
      if (!level) continue;
      heading.setAttribute("role", "heading");
      heading.setAttribute("aria-level", level[1]);
      for (const marker of heading.querySelectorAll('a[href^="pdf-outline://"]')) {
        if (!marker.textContent?.trim()) marker.removeAttribute("href");
      }
    }
  }
  return true;
}
